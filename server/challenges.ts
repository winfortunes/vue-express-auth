import { createHmac, randomBytes, randomInt, timingSafeEqual } from 'node:crypto'
import { millisecondsPerMinute } from './config.ts'
import type { AuthLimits } from './config.ts'
import type { StoredUser } from './user-store.ts'

export type Purpose = 'register' | 'recover'
type Pending =
  | { purpose: 'register'; email: string; user: Omit<StoredUser, 'createdAt'> }
  | { purpose: 'recover'; email: string; user: StoredUser | undefined }

const maxPending = 1_000
const codeSpace = 1_000_000

// Код хранится как HMAC. После проверки, истечения срока или исчерпания попыток запись удаляется.
export function createChallenges({ codeLifetimeMinutes, codeAttempts }: AuthLimits) {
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
    if (pending.size >= maxPending) return
    const id = randomBytes(24).toString('base64url')
    const code = randomInt(codeSpace).toString().padStart(6, '0')
    pending.set(id, {
      ...data,
      expires: now + codeLifetimeMinutes * millisecondsPerMinute,
      remaining: codeAttempts,
      hash: digest(id, code),
    })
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
