import { resolve } from 'node:path'

export const millisecondsPerMinute = 60_000
export const defaultAuthLimits = {
  windowMinutes: 15,
  loginAttempts: 5,
  registrationAttempts: 10,
  recoveryAttempts: 5,
  verificationAttempts: 30,
  codeAttempts: 5,
  codeLifetimeMinutes: 10,
}

export type AuthLimits = typeof defaultAuthLimits

function readInteger(env: NodeJS.ProcessEnv, key: string, fallback: number, max = Number.MAX_SAFE_INTEGER) {
  const value = Number(env[key] ?? fallback)
  if (!Number.isSafeInteger(value) || value < 1 || value > max) {
    throw new Error(key + ' must be an integer between 1 and ' + max)
  }
  return value
}

export function readApiPort(env: NodeJS.ProcessEnv = process.env) {
  return readInteger(env, 'PORT', 3000, 65535)
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env) {
  const integer = (key: string, fallback: number, max?: number) => readInteger(env, key, fallback, max)

  const smtpHost = env.SMTP_HOST ?? '127.0.0.1'
  const smtpPort = integer('SMTP_PORT', env.SMTP_HOST ? 587 : 1025, 65535)
  const smtpSecure = env.SMTP_SECURE === 'true' || (env.SMTP_SECURE === undefined && smtpPort === 465)
  const smtpLocal = !env.SMTP_HOST || env.SMTP_LOCAL === 'true'
  if (Boolean(env.SMTP_USER) !== Boolean(env.SMTP_PASSWORD)) throw new Error('Incomplete SMTP credentials')
  const from = env.SMTP_FROM ?? (smtpLocal ? 'Kontur <noreply@kontur.test>' : undefined)
  if (!from) throw new Error('SMTP_FROM is required')

  return {
    port: readApiPort(env),
    host: env.HOST ?? '127.0.0.1',
    usersFile: resolve(env.USERS_FILE ?? 'data/users.json'),
    staticDir: resolve('.output/public'),
    secureCookie: env.SECURE_COOKIE === 'true',
    limits: {
      windowMinutes: integer('AUTH_WINDOW_MINUTES', defaultAuthLimits.windowMinutes, 1440),
      loginAttempts: integer('AUTH_LOGIN_ATTEMPTS', defaultAuthLimits.loginAttempts),
      registrationAttempts: integer('AUTH_REGISTRATION_ATTEMPTS', defaultAuthLimits.registrationAttempts),
      recoveryAttempts: integer('AUTH_RECOVERY_ATTEMPTS', defaultAuthLimits.recoveryAttempts),
      verificationAttempts: integer('AUTH_VERIFICATION_ATTEMPTS', defaultAuthLimits.verificationAttempts),
      codeAttempts: integer('AUTH_CODE_ATTEMPTS', defaultAuthLimits.codeAttempts),
      codeLifetimeMinutes: integer('AUTH_CODE_TTL_MINUTES', defaultAuthLimits.codeLifetimeMinutes, 1440),
    },
    smtp: {
      from,
      host: smtpHost,
      port: smtpPort,
      secure: smtpSecure,
      requireTLS: !smtpLocal && !smtpSecure,
      auth: env.SMTP_USER && env.SMTP_PASSWORD ? { user: env.SMTP_USER, pass: env.SMTP_PASSWORD } : undefined,
    },
  }
}

export type SmtpConfig = ReturnType<typeof loadConfig>['smtp']
