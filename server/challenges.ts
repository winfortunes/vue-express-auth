import { createHmac, randomBytes, randomInt, timingSafeEqual } from 'node:crypto'
import type { StoredUser } from './user-store.ts'

export type Purpose = 'register' | 'recover'
type Pending =
  | { purpose: 'register'; email: string; user: StoredUser }
  | { purpose: 'recover'; email: string; user: StoredUser | undefined }

export const codeLifetimeMinutes = 10

// Это что и зачем?
export function createChallenges() {
  const key = randomBytes(32)
  const pending = new Map<string, Pending & { expires: number; remaining: number; hash: Buffer }>()
  const digest = (id: string, code: string) => createHmac('sha256', key).update(id + ':' + code).digest()

  function issue(data: Pending) {
    const now = Date.now()
    for (const [id, current] of pending) {
      if (current.expires <= now || (current.email === data.email && current.purpose === data.purpose)) {
        pending.delete(id)
      }
    }
    if (pending.size >= 1000) return
    const id = randomBytes(24).toString('base64url')
    const code = randomInt(1_000_000).toString().padStart(6, '0')
    pending.set(id, { ...data, expires: now + codeLifetimeMinutes * 60_000, remaining: 5, hash: digest(id, code) })
    return { id, code }
  }

  function take(id: string, code: string, purpose: Purpose) {
    const current = pending.get(id)
    if (!current || current.purpose !== purpose) return
    if (current.expires <= Date.now()) {
      pending.delete(id)
      return
    }
    if (!timingSafeEqual(current.hash, digest(id, code))) {
      if (--current.remaining === 0) pending.delete(id)
      return
    }
    pending.delete(id)
    return current
  }

  return { issue, take, discard: (id: string) => pending.delete(id) }
}
