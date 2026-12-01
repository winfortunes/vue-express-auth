import { randomBytes, scrypt, timingSafeEqual } from 'node:crypto'

function derive(password: string, salt: Buffer): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    scrypt(password, salt, 64, { N: 32768, r: 8, p: 3, maxmem: 64 * 1024 * 1024 }, (error, key) => {
      if (error) reject(error)
      else resolve(key)
    })
  })
}

export async function hashPassword(password: string) {
  const salt = randomBytes(16)
  const key = await derive(password, salt)
  return salt.toString('hex') + ':' + key.toString('hex')
}

const dummyHash = '0'.repeat(32) + ':' + '0'.repeat(128)

export async function verifyPassword(password: string, hash = dummyHash) {
  if (!/^[a-f0-9]{32}:[a-f0-9]{128}$/.test(hash)) return false
  const separator = hash.indexOf(':')
  const salt = hash.slice(0, separator)
  const savedKey = hash.slice(separator + 1)
  const key = await derive(password, Buffer.from(salt, 'hex'))
  return timingSafeEqual(key, Buffer.from(savedKey, 'hex'))
}
