<script setup lang="ts">
import { ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { useRouter } from 'vue-router'
import { ApiError } from '@/api'
import PasswordForm from '@/components/PasswordForm.vue'
import { useLoader } from '@/composables/useLoader'
import { useNotify } from '@/composables/useNotify'
import { useAuthStore } from '@/stores/auth'

const { loading, run } = useLoader()
const notify = useNotify()
const { t } = useI18n()
const auth = useAuthStore()
const router = useRouter()
/** API rejected the new password for the policy (shown as a warning above the form) */
const policyError = ref('')

const isPolicyError = (e: unknown) =>
  e instanceof ApiError && (/POLICY/i.test(e.code ?? '') || /policy/i.test(e.message))

async function onSubmit(p: { currentPassword: string; newPassword: string }, reset: () => void) {
  policyError.value = ''
  await run(async () => {
    try {
      // Forced change (first login): once done, the menus load and the console opens
      const forced = auth.mustChangePassword
      const res = await auth.changePassword(p.currentPassword, p.newPassword)
      notify.success(res.message || t('password.changed'))
      reset()
      if (forced) router.push('/dashboard')
    } catch (e) {
      if (isPolicyError(e)) policyError.value = (e as ApiError).message
      else notify.error(e)
    }
  })
}
</script>

<template>
  <v-alert v-if="auth.mustChangePassword" type="warning" variant="tonal" class="mb-4">
    {{ t('password.mustChangeFirst') }}
  </v-alert>
  <PasswordForm require-current :loading="loading" :policy-error="policyError" @submit="onSubmit" />
</template>
