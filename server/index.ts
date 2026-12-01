import { resolve } from 'node:path'
import { createApp } from './app.ts'
import { createMailer } from './mail.ts'

// TODO всю работу с env тоже вынести в отдельный файл.
const port = Number(process.env.PORT ?? '3000')
const host = process.env.HOST ?? '127.0.0.1'
if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('Invalid PORT')

const app = await createApp({
  usersFile: resolve(process.env.USERS_FILE ?? 'data/users.json'),
  staticDir: resolve('dist'),
  secureCookie: process.env.SECURE_COOKIE === 'true',
  sendCode: createMailer(),
})

app.listen(port, host, (error?: Error) => {
  if (error) throw error
  console.log('Контур · http://' + host + ':' + port)
})
