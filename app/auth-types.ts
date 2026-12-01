import type { Account } from '../shared/auth.ts'

export enum AuthMode {
  Login = 'login',
  Register = 'register',
  Recover = 'recover',
}

export type AuthField = 'login' | 'email' | 'password' | 'confirmation' | 'code'
export type AuthEndpoint = AuthMode | 'register/verify' | 'recover/verify' | 'me' | 'logout'

export interface AuthResult {
  account?: Account
  message?: string
  field?: AuthField
  challengeId?: string
}
