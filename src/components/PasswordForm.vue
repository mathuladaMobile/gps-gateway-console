<script setup lang="ts">
import { computed, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { PASSWORD_MIN, passwordChecks } from '@/utils/password'

const props = defineProps<{
  /** Ask for the current password (self-service) instead of a username (admin). */
  requireCurrent?: boolean
  loading?: boolean
  /** Policy rejection from the API (e.g. "password does not meet policy requirements"), shown as a warning */
  policyError?: string
}>()

const emit = defineEmits<{
  submit: [payload: { username: string; currentPassword: string; newPassword: string }, reset: () => void]
}>()

const { t } = useI18n()
const form = ref<{ reset: () => void }>()
const username = ref('')
const currentPassword = ref('')
const newPassword = ref('')
const confirmPassword = ref('')
// Show / hide each password field (eye icon)
const show = ref({ current: false, new: false, confirm: false })

// Same policy as the API (utils/password.ts), listed live under the new password
const checks = computed(() =>
  passwordChecks(newPassword.value).map((c) => ({ ok: c.ok, text: t(`register.rule.${c.key}`, { n: PASSWORD_MIN }) })),
)

const required = (v: string) => !!v || t('common.required')
const policy = (v: string) => passwordChecks(v ?? '').every((c) => c.ok) || t('password.policyFailed')
const matches = (v: string) => v === newPassword.value || t('password.mismatch')

async function submit(e: Promise<{ valid: boolean }>) {
  if (!(await e).valid) return
  emit(
    'submit',
    { username: username.value, currentPassword: props.requireCurrent ? currentPassword.value : '', newPassword: newPassword.value },
    () => form.value?.reset(),
  )
}
</script>

<template>
  <v-card max-width="560">
    <v-card-text>
      <v-alert v-if="policyError" type="warning" variant="tonal" density="compact" class="mb-4">
        <div class="font-weight-bold">{{ t('password.policyFailed') }}</div>
        <div class="text-body-2">{{ policyError }}</div>
      </v-alert>

      <v-form ref="form" @submit.prevent="submit">
        <v-text-field v-if="!requireCurrent" v-model="username" :label="t('password.username')" :rules="[required]" />
        <v-text-field
          v-if="requireCurrent"
          v-model="currentPassword"
          :type="show.current ? 'text' : 'password'"
          :append-inner-icon="show.current ? 'mdi-eye-off' : 'mdi-eye'"
          :label="t('password.current')"
          :rules="[required]"
          @click:append-inner="show.current = !show.current"
        />
        <v-text-field
          v-model="newPassword"
          :type="show.new ? 'text' : 'password'"
          :append-inner-icon="show.new ? 'mdi-eye-off' : 'mdi-eye'"
          :label="t('password.new')"
          autocomplete="new-password"
          :rules="[required, policy]"
          @click:append-inner="show.new = !show.new"
        />

        <!-- FYI: password policy, ticked as the new password meets each rule -->
        <v-alert type="info" variant="tonal" density="compact" class="mb-4">
          <div class="text-body-2 font-weight-bold mb-1">{{ t('password.policyTitle') }}</div>
          <ul class="rules">
            <li v-for="c in checks" :key="c.text" :class="c.ok ? 'text-success' : ''">
              <v-icon :icon="c.ok ? 'mdi-check-circle' : 'mdi-circle-small'" size="small" class="mr-1" />{{ c.text }}
            </li>
          </ul>
        </v-alert>

        <v-text-field
          v-model="confirmPassword"
          :type="show.confirm ? 'text' : 'password'"
          :append-inner-icon="show.confirm ? 'mdi-eye-off' : 'mdi-eye'"
          :label="t('password.confirm')"
          autocomplete="new-password"
          :rules="[required, matches]"
          @click:append-inner="show.confirm = !show.confirm"
        />
        <v-btn type="submit" color="primary" :loading="loading">{{ t('common.save') }}</v-btn>
      </v-form>
    </v-card-text>
  </v-card>
</template>

<style scoped>
.rules {
  list-style: none;
  padding: 0;
  margin: 0;
  font-size: 0.875rem;
}
</style>
