export interface Account {
  login: string
  createdAt: string
}


export const loginPattern = /^[a-zA-Z0-9_]{3,24}$/
export const maxLoginLength = 24
export const maxEmailLength = 254
export const minPasswordLength = 8
export const maxPasswordLength = 128
export const loginHint = '3–24 символа: латинские буквы, цифры и подчёркивание.'
export const passwordHint = 'От 8 до 128 символов.'
export const emailCodePattern = /^[0-9]{6}$/

export function validEmail(email: string) {
  const [local = ''] = email.split('@')
  return email.length <= maxEmailLength && local.length <= 64 &&
    /^[a-z0-9_+%'-]+(?:\.[a-z0-9_+%'-]+)*@[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/i.test(email)
}

export function validPassword(password: unknown): password is string {
  return typeof password === 'string' && password.length >= minPasswordLength &&
    password.length <= maxPasswordLength
}
