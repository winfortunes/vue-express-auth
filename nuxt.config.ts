import { defineNuxtConfig } from 'nuxt/config'
import { readApiPort } from './server/config.ts'

export default defineNuxtConfig({
  ssr: false,
  telemetry: false,
  devtools: { enabled: false },
  app: {
    head: {
      htmlAttrs: { lang: 'ru' },
      title: 'Контур — личный кабинет',
      meta: [{ name: 'theme-color', content: '#100f15' }],
    },
  },
  nitro: {
    devProxy: {
      '/api': { target: 'http://127.0.0.1:' + readApiPort() + '/api', changeOrigin: true },
    },
  },
})
