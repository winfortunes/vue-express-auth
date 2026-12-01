import { randomBytes } from 'node:crypto'
import express from 'express'
import type { CookieOptions, ErrorRequestHandler, Request, Response } from 'express'
import { rateLimit } from 'express-rate-limit'
import helmet from 'helmet'
import { loginHint, loginPattern, emailCodePattern, validEmail, validPassword } from '../shared/auth.ts'
import type { Account } from '../shared/auth.ts'
import { createChallenges } from './challenges.ts'
import type { SendCode } from './mail.ts'
import { hashPassword, verifyPassword } from './password.ts'
import { openUserStore } from './user-store.ts'
import type { StoredUser } from './user-store.ts'

const cookieName = 'kontur_session'
const maxAge = 8 * 60 * 60 * 1000
// TODO вынести в константы
const invalidLogin = { message: 'Неверный логин или пароль.' }
const invalidCode = { message: 'Код неверен, использован или просрочен.' }

function sessionToken(req: Request) {
  return (req.headers.cookie ?? '').match(/(?:^|;\s*)kontur_session=([a-f0-9]{64})(?:;|$)/)?.[1]
}


function validateNewPassword(password: unknown, confirmation: unknown, res: Response): password is string {
  if (!validPassword(password)) {
    // В константы
    res.status(400).json({ message: 'Пароль должен содержать от 8 до 128 символов.', field: 'password' })
    return false
  }
  if (confirmation !== password) {
    res.status(400).json({ message: 'Пароли не совпадают.', field: 'confirmation' })
    return false
  }
  return true
}

type Field = 'login' | 'email';

// TODO а лучше перепиши на enum

function sendConflict(res: Response, field: Field) {
  const message = field === 'login' ? 'Этот ник уже занят.' : 'Эта почта уже зарегистрирована.'
  res.status(409).json({ message, field })
}

function attempts(limit: number, skipSuccessfulRequests = false) {
  // что за magic numbers?
  return rateLimit({
    windowMs: 15 * 60 * 1000, limit, skipSuccessfulRequests,
    standardHeaders: 'draft-8', legacyHeaders: false,
    message: { message: 'Слишком много попыток. Повторите через 15 минут.' },
  })
}

export async function createApp(options: {
  usersFile: string
  staticDir?: string
  secureCookie?: boolean
  sendCode: SendCode
}) {
  const users = await openUserStore(options.usersFile)
  const app = express()
  const challenges = createChallenges()
  const verificationAttempts = attempts(30)
  const api = express.Router()
  const sessions = new Map<string, { account: Account; expires: number }>()
  const cookie: CookieOptions = { httpOnly: true, sameSite: 'strict', secure: options.secureCookie, path: '/' }
  let lastSweep = Date.now()

  // А зачем нам хранить токены сессии?
  function beginSession(req: Request, res: Response, user: StoredUser) {
    const oldToken = sessionToken(req)
    if (oldToken) sessions.delete(oldToken)
    const token = randomBytes(32).toString('hex')
    const account: Account = { login: user.login, createdAt: user.createdAt }
    sessions.set(token, { account, expires: Date.now() + maxAge })
    res.cookie(cookieName, token, { ...cookie, maxAge })
    return account
  }

  function findSession(req: Request) {
    const token = sessionToken(req)
    const session = token ? sessions.get(token) : undefined
    if (session && session.expires > Date.now()) return session
    if (token) sessions.delete(token)
  }

  function findMember(identifier: string) {
    if (loginPattern.test(identifier)) return users.find(identifier)
    if (validEmail(identifier)) return users.findEmail(identifier)
  }

  // А ХЕЛМЕТ НАМ ЗАЧЕМ? У НАС ПРОСТАЯ ФОРМА ВХОДА
  app.use(helmet({ contentSecurityPolicy: { directives: { upgradeInsecureRequests: null } } }))
  api.use((_req, res, next) => {
    res.set('Cache-Control', 'no-store')
    const now = Date.now()
    if (now - lastSweep >= 60_000) {
      for (const [token, session] of sessions) {
        if (session.expires <= now) sessions.delete(token)
      }
      lastSweep = now
    }
    next()
  })
  api.use((req, res, next) => {
    if (req.method === 'POST' && req.get('Sec-Fetch-Site') === 'cross-site') {
      res.status(403).json({ message: 'Запрос отклонён.' })
      return
    }
    if (req.method === 'POST' && !req.is('application/json')) {
      res.status(415).json({ message: 'Ожидается запрос в формате JSON.' })
      return
    }
    next()
  })
  api.use(express.json({ limit: '4kb' }))

  api.post('/register', attempts(10), async (req, res) => {
    const { login, email, password, confirmation } = req.body ?? {}
    if (typeof login !== 'string' || !loginPattern.test(login)) {
      res.status(400).json({ message: loginHint, field: 'login' })
      return
    }

    if (typeof email !== 'string' || !validEmail(email)) {
      res.status(400).json({ message: 'Проверьте адрес электронной почты.', field: 'email' })
      return
    }
    if (!validateNewPassword(password, confirmation, res)) return

    const normalizedEmail = email.toLowerCase()
    const duplicate = users.find(login) ? 'login' : users.findEmail(normalizedEmail) ? 'email' : null
    if (duplicate) {
      sendConflict(res, duplicate)
      return
    }

    const user: StoredUser = {
      login, email: normalizedEmail, createdAt: new Date().toISOString(),
      passwordHash: await hashPassword(password),
    }
    const challenge = challenges.issue({ purpose: 'register', email: normalizedEmail, user })
    if (!challenge) {
      res.status(503).json({ message: 'Попробуйте отправить код чуть позже.' })
      return
    }
    try {
      await options.sendCode(normalizedEmail, challenge.code, 'register')
    } catch {
      challenges.discard(challenge.id)
      console.error('Registration email delivery failed')
      res.status(503).json({ message: 'Не удалось отправить письмо. Попробуйте позже.' })
      return
    }
    res.status(202).json({ challengeId: challenge.id })
  })

  api.post('/register/verify', verificationAttempts, async (req, res) => {
    const { challengeId, code } = req.body ?? {}
    const pending = typeof challengeId === 'string' && typeof code === 'string' &&
      emailCodePattern.test(code) && challenges.take(challengeId, code, 'register')
    if (!pending || pending.purpose !== 'register') {
      res.status(400).json(invalidCode)
      return
    }
    const now = new Date().toISOString()
    const user = { ...pending.user, createdAt: now }
    const conflict = await users.insert(user)
    if (conflict) {
      sendConflict(res, conflict)
      return
    }
    res.status(201).json({ account: beginSession(req, res, user) })
  })

  // TODO лимиты вынеси в .env
  const loginAttempts = attempts(5, true)
  api.post('/login', loginAttempts, async (req, res) => {
    const { login, password } = req.body ?? {}
    if (typeof login !== 'string' || !validPassword(password)) {
      // TODO коды статусов тоже типизируй.
      res.status(401).json(invalidLogin)
      return
    }
    const user = findMember(login)
    const matches = await verifyPassword(password, user?.passwordHash)
    if (!user || !matches || users.find(user.login)?.passwordHash !== user.passwordHash) {
      res.status(401).json(invalidLogin)
      return
    }
    res.json({ account: beginSession(req, res, user) })
  })


  api.post('/recover', attempts(5), (req, res) => {
    const { email } = req.body ?? {}
    if (typeof email !== 'string' || !validEmail(email)) {
      res.status(400).json({ message: 'Проверьте адрес электронной почты.', field: 'email' })
      return
    }
    const normalizedEmail = email.toLowerCase()
    const user = users.findEmail(normalizedEmail)
    const challenge = challenges.issue({ purpose: 'recover', email: normalizedEmail, user })
    if (!challenge) {
      res.status(503).json({ message: 'Попробуйте отправить код чуть позже.' })
      return
    }
    if (user) {
      void options.sendCode(normalizedEmail, challenge.code, 'recover').catch(() => {
        challenges.discard(challenge.id)
        console.error('Recovery email delivery failed')
      })
    }
    res.status(202).json({ challengeId: challenge.id })
  })

  api.post('/recover/verify', verificationAttempts, async (req, res) => {
    const { challengeId, code, password, confirmation } = req.body ?? {}
    if (!validateNewPassword(password, confirmation, res)) return
    const pending = typeof challengeId === 'string' && typeof code === 'string' &&
      emailCodePattern.test(code) && challenges.take(challengeId, code, 'recover')
    if (!pending || pending.purpose !== 'recover' || !pending.user) {
      res.status(400).json(invalidCode)
      return
    }

    const user = pending.user
    const passwordHash = await hashPassword(password)
    const updated = await users.update(user.login, (current) => {
      if (current.passwordHash !== user.passwordHash) return
      return { ...current, passwordHash }
    })
    if (!updated) {
      res.status(400).json(invalidCode)
      return
    }
    for (const [token, session] of sessions) {
      if (session.account.login === user.login) sessions.delete(token)
    }
    res.json({ account: beginSession(req, res, user) })
  })


  api.get('/me', (req, res) => {
    const session = findSession(req)
    if (!session) {
      res.status(401).json({ message: 'Войдите в аккаунт.' })
      return
    }

    res.json({ account: session.account })
  })


  api.post('/logout', (req, res) => {
    const token = sessionToken(req)
    if (token) sessions.delete(token)
    res.clearCookie(cookieName, cookie).status(204).end()
  })

  app.use('/api/auth', api)
  app.use('/api', (_req, res) => res.status(404).json({ message: 'Маршрут не найден.' }))
  if (options.staticDir) app.use(express.static(options.staticDir))

  const onError: ErrorRequestHandler = (error, _req, res, next) => {
    if (res.headersSent) {
      next(error)
      return
    }
    if (error.type === 'entity.parse.failed') {
      res.status(400).json({ message: 'Неверный формат JSON.' })
      return
    }
    if (error.status === 413 || error.status === 415) {
      res.status(error.status).json({ message: 'Размер или формат запроса не поддерживается.' })
      return
    }
    console.error(error)
    res.status(500).json({ message: 'Ошибка сервера. Попробуйте ещё раз.' })
  }
  app.use(onError)

  return app
}
