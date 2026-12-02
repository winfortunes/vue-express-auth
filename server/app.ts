import { randomBytes } from 'node:crypto'
import express from 'express'
import type { CookieOptions, ErrorRequestHandler, Request, Response } from 'express'
import { rateLimit } from 'express-rate-limit'
// Настрой импорты, чтоб не было ошибок
import { emailCodePattern, loginHint, loginPattern, validEmail, validPassword } from '../shared/auth.ts'
import type { Account } from '../shared/auth.ts'
import { authErrors } from '../shared/auth-errors.ts'
import { HttpStatus } from '../shared/http.ts'
import { createChallenges } from './challenges.ts'
import { defaultAuthLimits, millisecondsPerMinute } from './config.ts'
import type { AuthLimits } from './config.ts'
import type { SendCode } from './mail.ts'
import { hashPassword, verifyPassword } from './password.ts'
import { contentSecurityPolicy } from './security.ts'
import { openUserStore } from './user-store.ts'
import type { StoredUser, UniqueField } from './user-store.ts'

const cookieName = 'kontur_session'
const sessionLifetime = 8 * 60 * millisecondsPerMinute
const cookiePattern = new RegExp('(?:^|;\\s*)' + cookieName + '=([a-f0-9]{64})(?:;|$)')

interface AppOptions {
  usersFile: string
  staticDir?: string
  secureCookie?: boolean
  sendCode: SendCode
  limits?: AuthLimits
}

function sessionToken(req: Request) {
  return req.headers.cookie?.match(cookiePattern)?.[1]
}

function sendError(res: Response, status: HttpStatus, message: string, field?: string) {
  res.status(status).json({ message, field })
}

function validateNewPassword(password: unknown, confirmation: unknown, res: Response): password is string {
  if (!validPassword(password)) {
    sendError(res, HttpStatus.BadRequest, authErrors.passwordLength, 'password')
    return false
  }
  if (confirmation !== password) {
    sendError(res, HttpStatus.BadRequest, authErrors.passwordMismatch, 'confirmation')
    return false
  }
  return true
}

function sendConflict(res: Response, field: UniqueField) {
  sendError(res, HttpStatus.Conflict, field === 'login' ? authErrors.loginTaken : authErrors.emailTaken, field)
}

export async function createApp({ usersFile, staticDir, secureCookie, sendCode, limits = defaultAuthLimits }: AppOptions) {
  const users = await openUserStore(usersFile)
  const csp = await contentSecurityPolicy(staticDir)
  const app = express()
  const api = express.Router()
  const challenges = createChallenges(limits)
  // В cookie находится случайный ключ. Запись на сервере позволяет отозвать сессию при выходе или сбросе пароля.
  const sessions = new Map<string, { account: Account; expires: number }>()
  const cookie: CookieOptions = { httpOnly: true, sameSite: 'strict', secure: secureCookie, path: '/' }
  let lastSweep = Date.now()

  const attempts = (limit: number, skipSuccessfulRequests = false) => rateLimit({
    windowMs: limits.windowMinutes * millisecondsPerMinute,
    limit,
    skipSuccessfulRequests,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    message: { message: authErrors.rateLimited },
  })
  const verificationAttempts = attempts(limits.verificationAttempts)

  function beginSession(req: Request, res: Response, user: StoredUser) {
    const previous = sessionToken(req)
    if (previous) sessions.delete(previous)
    const token = randomBytes(32).toString('hex')
    const account = { login: user.login, createdAt: user.createdAt }
    sessions.set(token, { account, expires: Date.now() + sessionLifetime })
    res.cookie(cookieName, token, { ...cookie, maxAge: sessionLifetime })
    return account
  }

  app.disable('x-powered-by')
  app.use((_req, res, next) => {
    res.set({
      'X-Content-Type-Options': 'nosniff',
      'Content-Security-Policy': csp,
    })
    next()
  })
  api.use((req, res, next) => {
    res.set('Cache-Control', 'no-store')
    const now = Date.now()
    if (now - lastSweep >= millisecondsPerMinute) {
      for (const [token, session] of sessions) {
        if (session.expires <= now) sessions.delete(token)
      }
      lastSweep = now
    }
    if (req.method === 'POST') {
      if (req.get('Sec-Fetch-Site') === 'cross-site') {
        return sendError(res, HttpStatus.Forbidden, authErrors.requestRejected)
      }
      if (!req.is('application/json')) {
        return sendError(res, HttpStatus.UnsupportedMediaType, authErrors.jsonRequired)
      }
    }
    next()
  })
  api.use(express.json({ limit: '4kb' }))

  api.post('/register', attempts(limits.registrationAttempts), async (req, res) => {
    const { login, email, password, confirmation } = req.body ?? {}
    if (typeof login !== 'string' || !loginPattern.test(login)) {
      return sendError(res, HttpStatus.BadRequest, loginHint, 'login')
    }
    if (typeof email !== 'string' || !validEmail(email)) {
      return sendError(res, HttpStatus.BadRequest, authErrors.emailFormat, 'email')
    }
    if (!validateNewPassword(password, confirmation, res)) return

    const normalizedEmail = email.toLowerCase()
    const duplicate = users.find(login) ? 'login' : users.findEmail(normalizedEmail) ? 'email' : null
    if (duplicate) return sendConflict(res, duplicate)

    const user = { login, email: normalizedEmail, passwordHash: await hashPassword(password) }
    const challenge = challenges.issue({ purpose: 'register', email: normalizedEmail, user })
    if (!challenge) return sendError(res, HttpStatus.ServiceUnavailable, authErrors.tryLater)
    try {
      await sendCode(normalizedEmail, challenge.code, 'register')
    } catch {
      challenges.discard(challenge.id)
      console.error('Registration email delivery failed')
      return sendError(res, HttpStatus.ServiceUnavailable, authErrors.deliveryFailed)
    }
    res.status(HttpStatus.Accepted).json({ challengeId: challenge.id })
  })

  api.post('/register/verify', verificationAttempts, async (req, res) => {
    const { challengeId, code } = req.body ?? {}
    const pending = typeof challengeId === 'string' && typeof code === 'string' &&
      emailCodePattern.test(code) && challenges.take(challengeId, code, 'register')
    if (!pending || pending.purpose !== 'register') {
      return sendError(res, HttpStatus.BadRequest, authErrors.invalidCode, 'code')
    }
    const user = { ...pending.user, createdAt: new Date().toISOString() }
    const conflict = await users.insert(user)
    if (conflict) return sendConflict(res, conflict)
    res.status(HttpStatus.Created).json({ account: beginSession(req, res, user) })
  })

  api.post('/login', attempts(limits.loginAttempts, true), async (req, res) => {
    const { login, password } = req.body ?? {}
    if (typeof login !== 'string' || !validPassword(password)) {
      return sendError(res, HttpStatus.Unauthorized, authErrors.invalidLogin)
    }
    const user = loginPattern.test(login) ? users.find(login) : validEmail(login) ? users.findEmail(login) : undefined
    const matches = await verifyPassword(password, user?.passwordHash)
    if (!user || !matches || users.find(user.login)?.passwordHash !== user.passwordHash) {
      return sendError(res, HttpStatus.Unauthorized, authErrors.invalidLogin)
    }
    res.json({ account: beginSession(req, res, user) })
  })

  api.post('/recover', attempts(limits.recoveryAttempts), (req, res) => {
    const { email } = req.body ?? {}
    if (typeof email !== 'string' || !validEmail(email)) {
      return sendError(res, HttpStatus.BadRequest, authErrors.emailFormat, 'email')
    }
    const normalizedEmail = email.toLowerCase()
    const user = users.findEmail(normalizedEmail)
    const challenge = challenges.issue({ purpose: 'recover', email: normalizedEmail, user })
    if (!challenge) return sendError(res, HttpStatus.ServiceUnavailable, authErrors.tryLater)

    // Ответ одинаков для всех адресов, чтобы запрос восстановления не раскрывал наличие учётки.
    if (user) {
      void sendCode(normalizedEmail, challenge.code, 'recover').catch(() => {
        challenges.discard(challenge.id)
        console.error('Recovery email delivery failed')
      })
    }
    res.status(HttpStatus.Accepted).json({ challengeId: challenge.id })
  })

  api.post('/recover/verify', verificationAttempts, async (req, res) => {
    const { challengeId, code, password, confirmation } = req.body ?? {}
    if (!validateNewPassword(password, confirmation, res)) return
    const pending = typeof challengeId === 'string' && typeof code === 'string' &&
      emailCodePattern.test(code) && challenges.take(challengeId, code, 'recover')
    if (!pending || pending.purpose !== 'recover' || !pending.user) {
      return sendError(res, HttpStatus.BadRequest, authErrors.invalidCode, 'code')
    }

    const user = pending.user
    const passwordHash = await hashPassword(password)
    const updated = await users.update(user.login, (current) =>
      current.passwordHash === user.passwordHash ? { ...current, passwordHash } : undefined,
    )
    if (!updated) return sendError(res, HttpStatus.BadRequest, authErrors.invalidCode, 'code')
    for (const [token, session] of sessions) {
      if (session.account.login === user.login) sessions.delete(token)
    }
    res.json({ account: beginSession(req, res, user) })
  })

  api.get('/me', (req, res) => {
    const token = sessionToken(req)
    const session = token ? sessions.get(token) : undefined
    if (session && session.expires > Date.now()) return res.json({ account: session.account })
    if (token) sessions.delete(token)
    sendError(res, HttpStatus.Unauthorized, authErrors.unauthorized)
  })

  api.post('/logout', (req, res) => {
    const token = sessionToken(req)
    if (token) sessions.delete(token)
    res.clearCookie(cookieName, cookie).status(HttpStatus.NoContent).end()
  })

  app.use('/api/auth', api)
  app.use('/api', (_req, res) => sendError(res, HttpStatus.NotFound, authErrors.routeNotFound))
  if (staticDir) app.use(express.static(staticDir))

  const onError: ErrorRequestHandler = (error, _req, res, next) => {
    if (res.headersSent) return next(error)
    if (error.type === 'entity.parse.failed') return sendError(res, HttpStatus.BadRequest, authErrors.invalidJson)
    if (error.status === HttpStatus.PayloadTooLarge || error.status === HttpStatus.UnsupportedMediaType) {
      return sendError(res, error.status, authErrors.invalidRequest)
    }
    console.error(error)
    sendError(res, HttpStatus.InternalServerError, authErrors.internal)
  }
  app.use(onError)
  return app
}
