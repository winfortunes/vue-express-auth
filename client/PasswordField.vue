<script setup lang="ts">
import { ref } from 'vue'
import { maxPasswordLength } from '../shared/auth.ts'

const props = defineProps<{
  id: string
  label: string
  autocomplete: 'current-password' | 'new-password'
  readonly: boolean
  invalid: boolean
  hint?: string
}>()
const password = defineModel<string>({ required: true })
const visible = ref(false)
const input = ref<HTMLInputElement>()
defineExpose({ focus: () => input.value?.focus() })
</script>

<template>
  <div class="field">
    <label :for="props.id">{{ label }}</label>
    <div class="password">
      <input :id="props.id" ref="input" v-model="password" :type="visible ? 'text' : 'password'"
        :autocomplete="autocomplete" :placeholder="label" :readonly="readonly" :maxlength="maxPasswordLength"
        :aria-invalid="invalid" :aria-describedby="invalid ? 'form-error' : hint ? props.id + '-hint' : undefined" required />
      <button type="button" class="toggle" :aria-controls="props.id"
        @click="visible = !visible">{{ visible ? 'Скрыть' : 'Показать' }}</button>
    </div>
    <p v-if="hint" :id="props.id + '-hint'" class="hint">{{ hint }}</p>
  </div>
</template>
