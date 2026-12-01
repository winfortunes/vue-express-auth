import assert from 'node:assert/strict'
import { once } from 'node:events'
import { mkdir, mkdtemp, readFile, rm } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { test } from 'node:test'
import type { TestContext } from 'node:test'
import { createApp } from './app.ts'
import { loadConfig } from './config.ts'
import type { AuthLimits } from './config.ts'

async function testDatabase(t: TestContext) {
  const temp = resolve('.local', 'tmp')
  await mkdir(temp, { recursive: true })
  const directory = await mkdtemp(join(temp, 'auth-'))
  t.after(() => rm(directory, { recursive: true, force: true }))
  return join(directory, 'users.json')
}

async function boot(t: TestContext, usersFile: string, limits?: AuthLimits) {
  const mail = new Map<string, string>()
  const app = await createApp({
    usersFile,
    limits,
    sendCode: async (email, code, purpose) => { mail.set(purpose + ':' + email, code) },
  })
  const server = app.listen(0, '127.0.0.1')
  t.after(() => new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve())))
  await once(server, 'listening')
  const address = server.address()
  assert.ok(address && typeof address !== 'string')

  const request = (route: string, body?: object, cookie?: string) =>
    fetch('http://127.0.0.1:' + address.port + '/api/auth/' + route, {
      method: body ? 'POST' : 'GET',
      headers: {
        ...(body && { 'Content-Type': 'application/json' }),
        ...(cookie && { Cookie: cookie }),
      },
      body: body && JSON.stringify(body),
    })

  async function challenge<T extends { email: string }>(purpose: 'register' | 'recover', payload: T) {
    const started = await request(purpose, payload)
    assert.equal(started.status, 202)
    const result = await started.json()
    assert.deepEqual(Object.keys(result), ['challengeId'])
    const code = mail.get(purpose + ':' + payload.email.toLowerCase())
    assert.match(code ?? '', /^\d{6}$/)
    return { challengeId: result.challengeId, code: code! }
  }

  return { request, challenge, mail }
}

function sessionCookie(response: Response) {
  const header = response.headers.get('set-cookie')
  assert.ok(header)
  assert.match(header, /; HttpOnly/)
  assert.match(header, /; SameSite=Strict/)
  return header.split(';')[0]
}

const password = 'some test password'
const credentials = { login: 'tester_01', email: 'tester@example.com', password, confirmation: password }

test('registration validates fields, waits for email, and persists only a hash', async (t) => {
  const usersFile = await testDatabase(t)
  const { request, challenge } = await boot(t, usersFile)

  assert.equal((await request('me')).status, 401)
  for (const patch of [
    { login: '__' }, { login: 'a'.repeat(25) }, { email: 'a..b@example.com' },
    { password: 'short' }, { password: 'p'.repeat(129) }, { confirmation: 'different' },
  ]) {
    assert.equal((await request('register', { ...credentials, ...patch })).status, 400)
  }

  const verification = await challenge('register', credentials)
  assert.equal((await request('login', { login: credentials.login, password })).status, 401)
  await assert.rejects(readFile(usersFile, 'utf8'), { code: 'ENOENT' })

  const registration = await request('register/verify', verification)
  assert.equal(registration.status, 201)
  const { account } = await registration.json()
  assert.deepEqual(Object.keys(account).sort(), ['createdAt', 'login'])
  assert.equal(account.login, credentials.login)

  const cookie = sessionCookie(registration)
  const profile = await request('me', undefined, cookie)
  assert.equal(profile.headers.get('cache-control'), 'no-store')
  assert.deepEqual(await profile.json(), { account })
  assert.equal((await request('register/verify', verification)).status, 400)
  assert.equal((await request('register', { ...credentials, login: 'Tester_01', email: 'different@example.com' })).status, 409)
  const occupied = await request('register', { ...credentials, login: 'different', email: 'TESTER@example.com' })
  assert.equal(occupied.status, 409)
  assert.equal((await occupied.json()).field, 'email')

  assert.equal((await request('logout', {}, cookie)).status, 204)
  assert.equal((await request('me', undefined, cookie)).status, 401)
  const saved = await readFile(usersFile, 'utf8')
  assert.ok(!saved.includes(credentials.password))
  assert.match(JSON.parse(saved)[0].passwordHash, /^[a-f0-9]{32}:[a-f0-9]{128}$/)

  const { request: reopened } = await boot(t, usersFile)
  const login = await reopened('login', { login: 'TESTER@example.com', password })
  assert.equal(login.status, 200)
  assert.deepEqual(await login.json(), { account })
})

test('concurrent verification rejects a duplicate nick and preserves distinct users', async (t) => {
  const usersFile = await testDatabase(t)
  const { request, challenge } = await boot(t, usersFile)
  const codes = await Promise.all(['alpha', 'ALPHA', 'bravo'].map((login, index) =>
    challenge('register', { ...credentials, login, email: index + '@example.com' }),
  ))
  const responses = await Promise.all(codes.map((verification) => request('register/verify', verification)))
  assert.deepEqual(responses.map(({ status }) => status).sort(), [201, 201, 409])
  const stored: Array<{ login: string }> = JSON.parse(await readFile(usersFile, 'utf8'))
  assert.deepEqual(stored.map(({ login }) => login.toLowerCase()).sort(), ['alpha', 'bravo'])
})

test('recovery confirms email, rotates the password and terminates old sessions', async (t) => {
  const { request, challenge, mail } = await boot(t, await testDatabase(t))
  const registration = await request('register/verify', await challenge('register', credentials))
  const oldSession = sessionCookie(registration)
  assert.equal((await request('recover', { email: 'unknown@example.com' })).status, 202)
  assert.equal(mail.has('recover:unknown@example.com'), false)

  const verification = await challenge('recover', { email: 'TESTER@example.com' })
  const replacement = 'a new test password'
  const newPassword = { password: replacement, confirmation: replacement }
  assert.equal((await request('recover/verify', { ...verification, ...newPassword, confirmation: 'no' })).status, 400)
  const reset = await request('recover/verify', { ...verification, ...newPassword })
  assert.equal(reset.status, 200)
  assert.equal((await request('me', undefined, oldSession)).status, 401)
  assert.equal((await request('me', undefined, sessionCookie(reset))).status, 200)
  assert.equal((await request('recover/verify', { ...verification, ...newPassword })).status, 400)
  assert.equal((await request('login', { login: credentials.login, password })).status, 401)
  assert.equal((await request('login', { login: 'TESTER_01', password: replacement })).status, 200)
})

test('five incorrect codes invalidate the challenge and five failed logins block further attempts', async (t) => {
  const { request, challenge } = await boot(t, await testDatabase(t))
  const verification = await challenge('register', credentials)
  const wrong = verification.code === '000000' ? '000001' : '000000'
  for (let attempt = 0; attempt < 5; attempt++) {
    assert.equal((await request('register/verify', { ...verification, code: wrong })).status, 400)
  }
  assert.equal((await request('register/verify', verification)).status, 400)
  const replacement = await challenge('register', credentials)
  assert.equal((await request('register/verify', replacement)).status, 201)

  for (let attempt = 0; attempt < 5; attempt++) {
    assert.equal((await request('login', { login: credentials.login, password: 'wrong password' })).status, 401)
  }
  const limited = await request('login', { login: credentials.login, password })
  assert.equal(limited.status, 429)
  assert.ok(limited.headers.has('retry-after'))
})

test('environment limits control the number of sign-in attempts', async (t) => {
  const { limits } = loadConfig({ AUTH_LOGIN_ATTEMPTS: '2', AUTH_WINDOW_MINUTES: '3' })
  const { request } = await boot(t, await testDatabase(t), limits)
  for (let attempt = 0; attempt < 2; attempt++) {
    assert.equal((await request('login', { login: 'unknown', password })).status, 401)
  }
  const blocked = await request('login', { login: 'unknown', password })
  assert.equal(blocked.status, 429)
  const seconds = Number(blocked.headers.get('retry-after'))
  assert.ok(seconds > 0 && seconds <= 180)
})
