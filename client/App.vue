<script setup lang="ts">
import { computed, nextTick, onMounted, ref } from 'vue'
import {
  emailCodePattern, loginHint, loginPattern, maxEmailLength, maxLoginLength,
  passwordHint, validEmail, validPassword,
} from '../shared/auth.ts'
import type { Account } from '../shared/auth.ts'
import PasswordField from './PasswordField.vue'

// Типы вынеси, мб тебе понравятся enum
type Mode = 'login' | 'register' | 'recover'
type Field = 'login' | 'email' | 'password' | 'confirmation' | 'code'
type ApiResult = { account?: Account; message?: string; field?: Field; challengeId?: string }

// Попробуй использовать pinia, попрактикуйся
const mode = ref<Mode>('login')
const login = ref('')
const email = ref('')
const password = ref('')
const confirmation = ref('')
const code = ref('')
const challengeId = ref('')
const busy = ref(false)
const loading = ref(true)
const error = ref('')
const field = ref<Field>()
const account = ref<Account>()
const heading = ref<HTMLElement>()
const loginInput = ref<HTMLInputElement>()
const emailInput = ref<HTMLInputElement>()
const codeInput = ref<HTMLInputElement>()
const passwordInput = ref<{ focus: () => void }>()
const confirmationInput = ref<{ focus: () => void }>()

const verifying = computed(() => Boolean(challengeId.value))
const registration = computed(() => mode.value === 'register')
const recovery = computed(() => mode.value === 'recover')
const showPassword = computed(() => recovery.value ? verifying.value : !verifying.value)
const showConfirmation = computed(() => showPassword.value && (registration.value || recovery.value))

// Текста вынеси в константы
const title = computed(() => {
  if (verifying.value) return registration.value ? 'Подтвердите почту' : 'Новый пароль'
  if (registration.value) return 'Создать аккаунт'
  if (recovery.value) return 'Восстановление'
  return 'Вход в аккаунт'
})
const description = computed(() => {
  if (verifying.value) return registration.value
    ? 'Введите код из письма, чтобы завершить регистрацию.'
    : 'Если этот адрес зарегистрирован, на него придёт код. Введите код и новый пароль.'
  if (registration.value) return 'Укажите ник, почту и пароль.'
  if (recovery.value) return 'Укажите почту, которую использовали при регистрации.'
  return 'Войдите по нику или электронной почте.'
})
const action = computed(() => {
  if (verifying.value) return registration.value ? 'Подтвердить почту' : 'Сменить пароль'
  if (registration.value || recovery.value) return 'Отправить код'
  return 'Войти'
})

// Вынеси в утилиту для работы с датой
const formatDate = new Intl.DateTimeFormat('ru-RU', { dateStyle: 'medium' })

function clearError() {
  error.value = ''
  field.value = undefined
}

async function showError(message: string, invalid?: Field) {
  error.value = message
  field.value = invalid
  await nextTick()
  if (invalid === 'login') loginInput.value?.focus()
  if (invalid === 'email') emailInput.value?.focus()
  if (invalid === 'password') passwordInput.value?.focus()
  if (invalid === 'confirmation') confirmationInput.value?.focus()
  if (invalid === 'code') codeInput.value?.focus()
}

async function request(endpoint: string, body?: object) {
  const response = await fetch('/api/auth/' + endpoint, body === undefined ? undefined : {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
  const result: ApiResult = response.status === 204 ? {} : await response.json()
  return { response, result }
}

async function chooseMode(next: Mode) {
  mode.value = next
  challengeId.value = ''
  password.value = ''
  confirmation.value = ''
  code.value = ''
  clearError()
  await nextTick()
  if (next === 'recover') emailInput.value?.focus()
  else loginInput.value?.focus()
}


async function submit() {
  if (busy.value) return
  clearError()
  const name = login.value.trim()
  const address = email.value.trim()

  if (!verifying.value && !recovery.value && !loginPattern.test(name) && (registration.value || !validEmail(name))) {
    return showError(registration.value ? loginHint : 'Введите корректный ник или почту.', 'login')
  }
  if (!verifying.value && (registration.value || recovery.value) && !validEmail(address)) {
    return showError('Проверьте адрес электронной почты.', 'email')
  }
  if (verifying.value && !emailCodePattern.test(code.value)) return showError('Введите шестизначный код.', 'code')
  if (showPassword.value && !validPassword(password.value)) return showError('Пароль должен содержать от 8 до 128 символов.', 'password')
  if (showConfirmation.value && password.value !== confirmation.value) return showError('Пароли не совпадают.', 'confirmation')

  const credentials = { password: password.value, confirmation: confirmation.value }
  let endpoint: string
  let payload: object
  if (verifying.value) {
    endpoint = mode.value + '/verify'
    payload = { challengeId: challengeId.value, code: code.value, ...(recovery.value && credentials) }
  } else if (registration.value) {
    endpoint = 'register'
    payload = { login: name, email: address, ...credentials }
  } else if (recovery.value) {
    endpoint = 'recover'
    payload = { email: address }
  } else {
    endpoint = 'login'
    payload = { login: name, password: password.value }
  }

  busy.value = true
  try {
    const { response, result } = await request(endpoint, payload)
    if (!response.ok) {
      if (verifying.value && response.status === 409) await chooseMode('register')
      busy.value = false
      await showError(result.message ?? 'Не удалось продолжить.', result.field ?? (verifying.value && response.status === 400 ? 'code' : undefined))
      return
    }
    if (result.challengeId) {
      password.value = ''
      confirmation.value = ''
      challengeId.value = result.challengeId
      busy.value = false
      await nextTick()
      codeInput.value?.focus()
    } else if (result.account) {
      account.value = result.account
      login.value = ''
      email.value = ''
      code.value = ''
      password.value = ''
      confirmation.value = ''
      challengeId.value = ''
      await nextTick()
      heading.value?.focus()
    }
  } catch {
    // Так же повыноси ошибки в отдельный файл
    await showError('Сервер недоступен. Попробуйте ещё раз.')
  } finally {
    busy.value = false
  }
}

async function logout() {
  busy.value = true
  clearError()
  try {
    const { response, result } = await request('logout', {})
    if (!response.ok) {
      await showError(result.message ?? 'Не удалось выйти.')
      return
    }
    account.value = undefined
    await chooseMode('login')
  } catch {
    await showError('Сервер недоступен. Попробуйте ещё раз.')
  } finally {
    busy.value = false
  }
}


onMounted(async () => {
  try {
    const { response, result } = await request('me')
    if (response.ok) {
      account.value = result.account
    } else if (response.status !== 401) {
      await showError('Не удалось проверить сессию.')
    }
  } catch {
    await showError('Сервер недоступен. Попробуйте ещё раз.')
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

    <section class="panel" aria-label="Личный кабинет">
      <div class="brand"><span class="brand-mark" aria-hidden="true"></span> Контур</div>


      <div v-if="loading" class="content loading" role="status">Проверяем сессию…</div>


      <div v-else-if="account" class="content">
        <h1 ref="heading" tabindex="-1">Личный кабинет</h1>
        <p class="intro">Вы вошли в аккаунт.</p>
        <dl class="details">
          <div><dt>Ник</dt><dd>{{ account.login }}</dd></div>
          <div><dt>Дата регистрации</dt><dd>{{ formatDate.format(new Date(account.createdAt)) }}</dd></div>
        </dl>
        <p v-if="error" class="notice" role="alert">{{ error }}</p>
        <button type="button" class="primary" :disabled="busy" @click="logout">{{ busy ? 'Выходим…' : 'Выйти' }}</button>
      </div>

      <div v-else class="content">
        <h1>{{ title }}</h1>
        <p class="intro">{{ description }}</p>
        <form novalidate :aria-busy="busy" @submit.prevent="submit">
          <div v-if="!verifying && !recovery" class="field">
            <label for="login">{{ registration ? 'Ник' : 'Ник или почта' }}</label>
            <input id="login" ref="loginInput" v-model="login" type="text" autocomplete="username"
              autocapitalize="none" spellcheck="false" :placeholder="registration ? 'Ваш ник' : 'Ваш ник или почта'"
              :maxlength="registration ? maxLoginLength : maxEmailLength" :readonly="busy" required
              :aria-invalid="field === 'login'" :aria-describedby="field === 'login' ? 'form-error' : registration ? 'login-hint' : undefined" />
            <p v-if="registration" id="login-hint" class="hint">{{ loginHint }}</p>
          </div>
          <div v-if="!verifying && (registration || recovery)" class="field">
            <label for="email">Электронная почта</label>
            <input id="email" ref="emailInput" v-model="email" type="email" autocomplete="email" autocapitalize="none"
              spellcheck="false" placeholder="you@example.com" :maxlength="maxEmailLength" :readonly="busy"
              :aria-invalid="field === 'email'" :aria-describedby="field === 'email' ? 'form-error' : undefined" required />
          </div>
          <div v-if="verifying" class="field">
            <label for="code">Код из письма</label>
            <input id="code" ref="codeInput" v-model="code" type="text" inputmode="numeric" autocomplete="one-time-code"
              maxlength="6" placeholder="000000" :readonly="busy" :aria-invalid="field === 'code'"
              :aria-describedby="field === 'code' ? 'form-error' : undefined" required />
          </div>
          <PasswordField v-if="showPassword" :key="mode" id="password" ref="passwordInput" v-model="password"
            :label="recovery ? 'Новый пароль' : 'Пароль'"
            :autocomplete="showConfirmation ? 'new-password' : 'current-password'" :readonly="busy"
            :invalid="field === 'password'" :hint="showConfirmation ? passwordHint : undefined" />
          <PasswordField v-if="showConfirmation" id="confirmation" ref="confirmationInput" v-model="confirmation"
            label="Повторите пароль" autocomplete="new-password" :readonly="busy" :invalid="field === 'confirmation'" />
          <p v-if="error" id="form-error" class="notice" role="alert">{{ error }}</p>
          <button class="primary" :disabled="busy">{{ busy ? 'Подождите…' : action }}</button>
        </form>
        <p class="switch">
          <template v-if="verifying">
            <button type="button" :disabled="busy" @click="chooseMode(mode)">Запросить новый код</button>
          </template>
          <template v-else-if="mode === 'login'">
            <button type="button" :disabled="busy" @click="chooseMode('register')">Создать аккаунт</button>
            <button type="button" :disabled="busy" @click="chooseMode('recover')">Забыли пароль?</button>
          </template>
          <button v-else type="button" :disabled="busy" @click="chooseMode('login')">Вернуться ко входу</button>
        </p>
      </div>
    </section>
  </main>
</template>
