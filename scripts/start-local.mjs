import { spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import { resolve } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'

let mailbox
let server

function stop() {
  server?.kill()
  mailbox?.kill()
}

process.once('SIGINT', stop)
process.once('SIGTERM', stop)

try {
  if (!process.env.SMTP_HOST) {
    const bundled = resolve('.local/mailpit/mailpit.exe')
    mailbox = spawn(existsSync(bundled) ? bundled : 'mailpit', [
      '--listen', '127.0.0.1:8025',
      '--smtp', '127.0.0.1:1025',
      '--disable-version-check',
      '--max', '100',
    ], { stdio: 'inherit', windowsHide: true })
    let failure
    mailbox.once('error', (error) => { failure = error })
    let ready = false
    for (let attempt = 0; attempt < 40; attempt++) {
      if (failure || mailbox.exitCode !== null) break
      try {
        const result = await fetch('http://127.0.0.1:8025/readyz', { signal: AbortSignal.timeout(500) })
        if (result.ok) { ready = true; break }
      } catch {
        // Mailpit may still be starting.
      }
      await sleep(200)
    }
    if (!ready) throw new Error('Mailpit could not start. Install Mailpit or configure SMTP in .env.')
    console.log('Test inbox: http://127.0.0.1:8025')
  }

  server = spawn(process.execPath, ['server/index.ts'], { stdio: 'inherit', windowsHide: true })
  server.once('error', (error) => {
    console.error(error.message)
    process.exitCode = 1
    stop()
  })
  server.once('exit', (code) => {
    process.exitCode = code ?? 0
    mailbox?.kill()
  })
} catch (error) {
  console.error(error.message)
  process.exitCode = 1
  stop()
}
