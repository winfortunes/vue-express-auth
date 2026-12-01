import { defineStore } from 'pinia'
import { ref } from 'vue'
import type { Account } from '../shared/auth.ts'
import { HttpStatus } from '../shared/http.ts'
import type { AuthEndpoint, AuthResult } from './auth-types.ts'

export const useAuthStore = defineStore('auth', () => {
  const account = ref<Account>()

  async function request(endpoint: AuthEndpoint, body?: object) {
    const response = await fetch('/api/auth/' + endpoint, body === undefined ? undefined : {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    })
    const result: AuthResult = response.status === HttpStatus.NoContent ? {} : await response.json()

    if (response.ok) {
      if (result.account) account.value = result.account
      if (endpoint === 'logout') account.value = undefined
    }
    return { response, result }
  }

  return { account, request }
})
