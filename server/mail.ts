import nodemailer from 'nodemailer'
import { codeLifetimeMinutes } from './challenges.ts'
import type { Purpose } from './challenges.ts'

// TODO Удаляем логику с отправкой письма
export type SendCode = (address: string, code: string, purpose: Purpose) => Promise<void>

export function createMailer(env = process.env): SendCode {
  const host = env.SMTP_HOST ?? '127.0.0.1'
  const port = Number(env.SMTP_PORT ?? (env.SMTP_HOST ? '587' : '1025'))
  const secure = env.SMTP_SECURE === 'true' || (env.SMTP_SECURE === undefined && port === 465)
  const local = !env.SMTP_HOST || env.SMTP_LOCAL === 'true'
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('Invalid SMTP_PORT')
  if (Boolean(env.SMTP_USER) !== Boolean(env.SMTP_PASSWORD)) throw new Error('Incomplete SMTP credentials')
  const from = env.SMTP_FROM ?? (local ? 'Kontur <noreply@kontur.test>' : undefined)
  if (!from) throw new Error('SMTP_FROM is required')

  const transport = nodemailer.createTransport({
    host, port, secure, requireTLS: !local && !secure,
    auth: env.SMTP_USER && env.SMTP_PASSWORD ? { user: env.SMTP_USER, pass: env.SMTP_PASSWORD } : undefined,
    connectionTimeout: 5_000, greetingTimeout: 5_000, socketTimeout: 10_000,
    disableFileAccess: true, disableUrlAccess: true,
  })

  return async (address, code, purpose) => {
    const action = purpose === 'register' ? 'подтверждения регистрации' : 'восстановления пароля'
    await transport.sendMail({
      from,
      to: address,
      subject: 'Контур · Код ' + action,
      text: 'Код ' + action + ': ' + code + '\n\nКод действует ' + codeLifetimeMinutes +
        ' минут. Если вы не запрашивали код, просто проигнорируйте письмо.',
    })
  }
}
