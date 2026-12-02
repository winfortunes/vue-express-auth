import nodemailer from 'nodemailer'
import type { Purpose } from './challenges.ts'
import type { SmtpConfig } from './config.ts'

// Выпиливаем работу с mail
export type SendCode = (address: string, code: string, purpose: Purpose) => Promise<void>

export function createMailer({ from, ...smtp }: SmtpConfig, lifetimeMinutes: number): SendCode {
  const transport = nodemailer.createTransport({
    ...smtp,
    connectionTimeout: 5_000, greetingTimeout: 5_000, socketTimeout: 10_000,
    disableFileAccess: true, disableUrlAccess: true,
  })

  return async (address, code, purpose) => {
    const action = purpose === 'register' ? 'подтверждения регистрации' : 'восстановления пароля'
    await transport.sendMail({
      from,
      to: address,
      subject: 'Контур · Код ' + action,
      text: 'Код ' + action + ': ' + code + '\n\nСрок действия кода (мин): ' + lifetimeMinutes +
        '. Если вы не запрашивали код, просто проигнорируйте письмо.',
    })
  }
}
