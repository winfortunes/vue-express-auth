import { randomUUID } from 'node:crypto'
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises'
import { dirname } from 'node:path'
import type { Account } from '../shared/auth.ts'

export interface StoredUser extends Account {
  passwordHash: string
  email?: string
}

export type UniqueField = 'login' | 'email'

export class InvalidUserStoreError extends Error {
  override name = 'InvalidUserStoreError'
}

function parseUsers(contents: string): StoredUser[] {
  let parsed: unknown
  try {
    parsed = JSON.parse(contents)
  } catch (cause) {
    throw new InvalidUserStoreError('Malformed users JSON', { cause })
  }
  if (!Array.isArray(parsed) || parsed.some((user) =>
    !user || typeof user.login !== 'string' ||
    typeof user.createdAt !== 'string' || !Number.isFinite(Date.parse(user.createdAt)) ||
    typeof user.passwordHash !== 'string' ||
    (user.email !== undefined && typeof user.email !== 'string')
  )) {
    throw new InvalidUserStoreError('Invalid user records')
  }
  return parsed
}

export async function openUserStore(file: string) {
  await mkdir(dirname(file), { recursive: true })
  let users: StoredUser[] = []
  try {
    users = parseUsers(await readFile(file, 'utf8'))

  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
  }

  // Очередь включает проверку уникальности и запись, чтобы конкурентные запросы не теряли данные.
  let pending: Promise<unknown> = Promise.resolve()

  function serialize<T>(task: () => Promise<T>) {
    const operation = pending.then(task)
    pending = operation.catch(() => undefined)
    return operation
  }

  async function persist(next: StoredUser[]) {
    const temporary = file + '.' + randomUUID() + '.tmp'
    try {
      await writeFile(temporary, JSON.stringify(next, null, 2) + '\n', {
        encoding: 'utf8', mode: 0o600, flag: 'wx', flush: true,
      })
      await rename(temporary, file)
      users = next
    } catch (error) {
      await rm(temporary, { force: true }).catch(() => undefined)
      throw error
    }
  }

  const find = (login: string) => users.find((user) => user.login.toLowerCase() === login.toLowerCase())
  const findEmail = (email: string) => users.find((user) => user.email?.toLowerCase() === email.toLowerCase())

  function insert(user: StoredUser) {
    return serialize<UniqueField | null>(async () => {
      if (find(user.login)) return 'login'
      if (user.email && findEmail(user.email)) return 'email'
      await persist([...users, user])
      return null
    })
  }

  function update(login: string, change: (current: StoredUser) => StoredUser | undefined) {
    return serialize(async () => {
      const current = find(login)
      if (!current) return false
      const next = change(current)
      if (!next) return false
      await persist(users.map((user) => user === current ? next : user))
      return true
    })
  }

  return { find, findEmail, insert, update }
}
