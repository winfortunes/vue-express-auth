import { randomUUID } from 'node:crypto'
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises'
import { dirname } from 'node:path'
import type { Account } from '../shared/auth.ts'

export interface StoredUser extends Account {
  passwordHash: string
  email?: string
}

class UserStoreError extends Error {
  constructor(name: string) {
    super(name);
  }
}

export async function openUserStore(file: string) {
  await mkdir(dirname(file), { recursive: true })
  let users: StoredUser[] = []
  try {
    const parsed: unknown = JSON.parse(await readFile(file, 'utf8'))
    if (!Array.isArray(parsed) || parsed.some((user) =>
      !user || typeof user.login !== 'string' ||
      typeof user.createdAt !== 'string' || typeof user.passwordHash !== 'string' ||
      (user.email !== undefined && typeof user.email !== 'string')
    )) {
      // TODO Сделать типы ошибок.
      throw new UserStoreError("Invalid user store");
    }
    users = parsed
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
  }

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

  // TODO Удалить логику с отправкой письма
  const find = (login: string) => users.find((user) => user.login.toLowerCase() === login.toLowerCase())
  const findEmail = (email: string) => users.find((user) => user.email?.toLowerCase() === email.toLowerCase())

  function insert(user: StoredUser) {
    return serialize(async () => {
      if (find(user.login)) return 'login' as const
      if (user.email && findEmail(user.email)) return 'email' as const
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
