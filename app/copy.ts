import { AuthMode } from './auth-types.ts'

interface FormCopy {
  title: string
  description: string
  action: string
}

export const formCopy: Record<AuthMode, { start: FormCopy; verify?: FormCopy }> = {
  [AuthMode.Login]: {
    start: { title: 'Вход в аккаунт', description: 'Войдите по нику или электронной почте.', action: 'Войти' },
  },
  [AuthMode.Register]: {
    start: { title: 'Создать аккаунт', description: 'Укажите ник, почту и пароль.', action: 'Отправить код' },
    verify: {
      title: 'Подтвердите почту',
      description: 'Введите код из письма, чтобы завершить регистрацию.',
      action: 'Подтвердить почту',
    },
  },
  [AuthMode.Recover]: {
    start: { title: 'Восстановление', description: 'Укажите почту, которую использовали при регистрации.', action: 'Отправить код' },
    verify: {
      title: 'Новый пароль',
      description: 'Если этот адрес зарегистрирован, на него придёт код. Введите код и новый пароль.',
      action: 'Сменить пароль',
    },
  },
}

export const labels = {
  brand: 'Контур',
  checking: 'Проверяем сессию…',
  account: 'Личный кабинет',
  signedIn: 'Вы вошли в аккаунт.',
  login: 'Ник',
  loginOrEmail: 'Ник или почта',
  loginPlaceholder: 'Ваш ник',
  loginOrEmailPlaceholder: 'Ваш ник или почта',
  registeredOn: 'Дата регистрации',
  logout: 'Выйти',
  loggingOut: 'Выходим…',
  email: 'Электронная почта',
  code: 'Код из письма',
  password: 'Пароль',
  newPassword: 'Новый пароль',
  confirmation: 'Повторите пароль',
  wait: 'Подождите…',
  newCode: 'Запросить новый код',
  createAccount: 'Создать аккаунт',
  forgotPassword: 'Забыли пароль?',
  backToLogin: 'Вернуться ко входу',
  showPassword: 'Показать',
  hidePassword: 'Скрыть',
}
