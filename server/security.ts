import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'

const basePolicy = "default-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'"

export async function contentSecurityPolicy(staticDir?: string) {
  if (!staticDir) return basePolicy

  let html: string
  try {
    html = await readFile(join(staticDir, 'index.html'), 'utf8')
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return basePolicy
    throw error
  }

  // Nuxt встраивает import map и конфигурацию. Разрешаем только хеши из готовой сборки.
  const hashes = new Set<string>()
  for (const match of html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)) {
    const attributes = match[1] ?? ''
    const script = match[2]
    if (script && !/\btype=["']application\/json["']/i.test(attributes)) {
      hashes.add("'sha256-" + createHash('sha256').update(script).digest('base64') + "'")
    }
  }

  return [basePolicy + "; script-src 'self'", ...hashes].join(' ')
}
