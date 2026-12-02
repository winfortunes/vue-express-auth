<script setup lang="ts">
import { storeToRefs } from 'pinia'
import { computed, nextTick, onMounted, ref } from 'vue'
import {
  emailCodePattern, loginHint, loginPattern, maxEmailLength, maxLoginLength,
  passwordHint, validEmail, validPassword,
} from '../shared/auth.ts'
// Тоже поправь импорты
import { authErrors } from '../shared/auth-errors.ts'
import { HttpStatus } from '../shared/http.ts'
import { useAuthStore } from './auth-store.ts'
import { AuthMode } from './auth-types.ts'
import type { AuthEndpoint, AuthField } from './auth-types.ts'
import { formCopy, labels } from './copy.ts'
import { formatDate } from './format-date.ts'
import PasswordField from './PasswordField.vue'

// Разбей app.vue на компоненты.
// Еще надо определиться с наименованием файлов, а то у нас app.vue (dash-case) и PasswordField.vue (CamelCase)
const auth = useAuthStore()
const { account } = storeToRefs(auth)
const mode = ref(AuthMode.Login)
const login = ref('')
const email = ref('')
const password = ref('')
const confirmation = ref('')
const code = ref('')
const challengeId = ref('')
const busy = ref(false)
const loading = ref(true)
const problem = ref<{ message: string; field?: AuthField }>()
const form = ref<HTMLFormElement>()
const heading = ref<HTMLElement>()

const verifying = computed(() => Boolean(challengeId.value))
const registration = computed(() => mode.value === AuthMode.Register)
const recovery = computed(() => mode.value === AuthMode.Recover)
const showPassword = computed(() => recovery.value ? verifying.value : !verifying.value)
const showConfirmation = computed(() => showPassword.value && (registration.value || recovery.value))
const field = computed(() => problem.value?.field)
const copy = computed(() => {
  const current = formCopy[mode.value]
  return verifying.value && current.verify ? current.verify : current.start
})

async function focusField(name: AuthField) {
  await nextTick()
  const control = form.value?.elements.namedItem(name)
  if (control instanceof HTMLElement) control.focus()
}

function showError(message: string, field?: AuthField): undefined {
  problem.value = { message, field }
  if (field) void focusField(field)
}

function clearSecrets() {
  password.value = ''
  confirmation.value = ''
  code.value = ''
}

function chooseMode(next: AuthMode) {
  mode.value = next
  challengeId.value = ''
  problem.value = undefined
  clearSecrets()
  void focusField(next === AuthMode.Recover ? 'email' : 'login')
}

function submission(): { endpoint: AuthEndpoint; body: object } | undefined {
  const name = login.value.trim()
  const address = email.value.trim()
  // Оформи валидацию нормально.
  if (!verifying.value) {
    if (!recovery.value && !loginPattern.test(name) && (registration.value || !validEmail(name))) {
      return showError(registration.value ? loginHint : authErrors.loginFormat, 'login')
    }
    if ((registration.value || recovery.value) && !validEmail(address)) return showError(authErrors.emailFormat, 'email')
  } else if (!emailCodePattern.test(code.value)) {
    return showError(authErrors.codeFormat, 'code')
  }
  if (showPassword.value && !validPassword(password.value)) return showError(authErrors.passwordLength, 'password')
  if (showConfirmation.value && password.value !== confirmation.value) return showError(authErrors.passwordMismatch, 'confirmation')

  const credentials = { password: password.value, confirmation: confirmation.value }
  if (verifying.value) {
    return {
      endpoint: recovery.value ? 'recover/verify' : 'register/verify',
      body: { challengeId: challengeId.value, code: code.value, ...(recovery.value && credentials) },
    }
  }
  if (registration.value) return { endpoint: mode.value, body: { login: name, email: address, ...credentials } }
  if (recovery.value) return { endpoint: mode.value, body: { email: address } }
  return { endpoint: mode.value, body: { login: name, password: password.value } }
}

async function submit() {
  if (busy.value) return
  problem.value = undefined
  const request = submission()
  if (!request) return

  busy.value = true
  try {
    const { response, result } = await auth.request(request.endpoint, request.body)
    if (!response.ok) {
      if (verifying.value && response.status === HttpStatus.Conflict) chooseMode(AuthMode.Register)
      showError(result.message ?? authErrors.continueFailed, result.field)
    } else if (result.challengeId) {
      clearSecrets()
      challengeId.value = result.challengeId
      void focusField('code')
    } else if (result.account) {
      login.value = ''
      email.value = ''
      challengeId.value = ''
      clearSecrets()
      await nextTick()
      heading.value?.focus()
    }
  } catch {
    showError(authErrors.unavailable)
  } finally {
    busy.value = false
  }
}

async function logout() {
  busy.value = true
  problem.value = undefined
  try {
    const { response, result } = await auth.request('logout', {})
    if (response.ok) chooseMode(AuthMode.Login)
    else showError(result.message ?? authErrors.logoutFailed)
  } catch {
    showError(authErrors.unavailable)
  } finally {
    busy.value = false
  }
}

onMounted(async () => {
  try {
    const { response } = await auth.request('me')
    if (!response.ok && response.status !== HttpStatus.Unauthorized) showError(authErrors.sessionFailed)
  } catch {
    showError(authErrors.unavailable)
  } finally {
    loading.value = false
  }
})
</script>

<template>
  <main class="frame">
    <div class="art" aria-hidden="true">
      <div class="orbit orbit--outer"></div>
      <div class="orbit orbit--inner"></div>
      <div class="sphere"></div>
      <i class="spark spark--top"></i>
      <i class="spark spark--bottom"></i>
    </div>

    <section class="panel" :aria-label="labels.account">
      <div class="brand"><span class="brand-mark" aria-hidden="true"></span> {{ labels.brand }}</div>
      <div v-if="loading" class="content loading" role="status">{{ labels.checking }}</div>

      <div v-else-if="account" class="content">
        <h1 ref="heading" tabindex="-1">{{ labels.account }}</h1>
        <p class="intro">{{ labels.signedIn }}</p>
        <dl class="details">
          <div><dt>{{ labels.login }}</dt><dd>{{ account.login }}</dd></div>
          <div><dt>{{ labels.registeredOn }}</dt><dd>{{ formatDate(account.createdAt) }}</dd></div>
        </dl>
        <p v-if="problem" class="notice" role="alert">{{ problem.message }}</p>
        <button type="button" class="primary" :disabled="busy" @click="logout">{{ busy ? labels.loggingOut : labels.logout }}</button>
      </div>

      <div v-else class="content">
        <h1>{{ copy.title }}</h1>
        <p class="intro">{{ copy.description }}</p>

        <form ref="form" novalidate :aria-busy="busy" @submit.prevent="submit">
          <div v-if="!verifying && !recovery" class="field">
            <label for="login">{{ registration ? labels.login : labels.loginOrEmail }}</label>
            <input id="login" name="login" v-model="login" type="text" autocomplete="username"
              autocapitalize="none" spellcheck="false"
              :placeholder="registration ? labels.loginPlaceholder : labels.loginOrEmailPlaceholder"
              :maxlength="registration ? maxLoginLength : maxEmailLength" :readonly="busy" required
              :aria-invalid="field === 'login'" :aria-describedby="field === 'login' ? 'form-error' : registration ? 'login-hint' : undefined" />
            <p v-if="registration" id="login-hint" class="hint">{{ loginHint }}</p>
          </div>
          <div v-if="!verifying && (registration || recovery)" class="field">
            <label for="email">{{ labels.email }}</label>
            <input id="email" name="email" v-model="email" type="email" autocomplete="email" autocapitalize="none"
              spellcheck="false" placeholder="you@example.com" :maxlength="maxEmailLength" :readonly="busy"
              :aria-invalid="field === 'email'" :aria-describedby="field === 'email' ? 'form-error' : undefined" required />
          </div>
          <div v-if="verifying" class="field">
            <label for="code">{{ labels.code }}</label>
            <input id="code" name="code" v-model="code" type="text" inputmode="numeric" autocomplete="one-time-code"
              maxlength="6" placeholder="000000" :readonly="busy" :aria-invalid="field === 'code'"
              :aria-describedby="field === 'code' ? 'form-error' : undefined" required />
          </div>
          <PasswordField v-if="showPassword" :key="mode" id="password" v-model="password"
            :label="recovery ? labels.newPassword : labels.password"
            :autocomplete="showConfirmation ? 'new-password' : 'current-password'" :readonly="busy"
            :invalid="field === 'password'" :hint="showConfirmation ? passwordHint : undefined" />
          <PasswordField v-if="showConfirmation" id="confirmation" v-model="confirmation"
            :label="labels.confirmation" autocomplete="new-password" :readonly="busy" :invalid="field === 'confirmation'" />
          <p v-if="problem" id="form-error" class="notice" role="alert">{{ problem.message }}</p>
          <button class="primary" :disabled="busy">{{ busy ? labels.wait : copy.action }}</button>
        </form>

        <p class="switch">
          <button v-if="verifying" type="button" :disabled="busy" @click="chooseMode(mode)">{{ labels.newCode }}</button>
          <template v-else-if="mode === AuthMode.Login">
            <button type="button" :disabled="busy" @click="chooseMode(AuthMode.Register)">{{ labels.createAccount }}</button>
            <button type="button" :disabled="busy" @click="chooseMode(AuthMode.Recover)">{{ labels.forgotPassword }}</button>
          </template>
          <button v-else type="button" :disabled="busy" @click="chooseMode(AuthMode.Login)">{{ labels.backToLogin }}</button>
        </p>
      </div>
    </section>
  </main>
</template>

<style src="./style.css"></style>
