<script setup lang="ts">
import { ref } from 'vue'
import { maxPasswordLength } from '../shared/auth.ts'
import { labels } from './copy.ts'

defineProps<{
  id: string
  label: string
  autocomplete: 'current-password' | 'new-password'
  readonly: boolean
  invalid: boolean
  hint?: string
}>()
const password = defineModel<string>({ required: true })
const visible = ref(false)
</script>

<template>
  <div class="field">
    <label :for="id">{{ label }}</label>
    <div class="password">
      <input :id="id" :name="id" v-model="password" :type="visible ? 'text' : 'password'"
        :autocomplete="autocomplete" :placeholder="label" :readonly="readonly" :maxlength="maxPasswordLength"
        :aria-invalid="invalid" :aria-describedby="invalid ? 'form-error' : hint ? id + '-hint' : undefined" required />
      <button type="button" class="toggle" :aria-controls="id"
        @click="visible = !visible">{{ visible ? labels.hidePassword : labels.showPassword }}</button>
    </div>
    <p v-if="hint" :id="id + '-hint'" class="hint">{{ hint }}</p>
  </div>
</template>

<style scoped>
.password { position: relative; }
input { padding-right: 6rem; }
.toggle {
  position: absolute;
  right: .45rem;
  top: 50%;
  transform: translateY(-50%);
  padding: .55rem .45rem;
}
</style>
