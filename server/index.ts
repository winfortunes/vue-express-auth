import { createApp } from './app.ts'
import { loadConfig } from './config.ts'
import { createMailer } from './mail.ts'

const { host, port, smtp, ...appConfig } = loadConfig()
const app = await createApp({
  ...appConfig,
  sendCode: createMailer(smtp, appConfig.limits.codeLifetimeMinutes),
})

app.listen(port, host, (error?: Error) => {
  if (error) throw error
  console.log('Контур · http://' + host + ':' + port)
})
