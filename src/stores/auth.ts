import { defineStore } from 'pinia'
import { computed, ref } from 'vue'
import { authApi } from '@/api'
import { tokenStorage } from '@/api/token'
import { ROLES, type Role } from '@/config/roles'
import { useMenuStore } from './menu'

interface User {
  userId: number
  username: string
  fullName: string
  roles: Role[]
}

const STORAGE_KEY = 'gps-console-user'

function loadUser(): User | null {
  try {
    return tokenStorage.access ? JSON.parse(localStorage.getItem(STORAGE_KEY) ?? 'null') : null
  } catch {
    return null
  }
}

export const useAuthStore = defineStore('auth', () => {
  const user = ref<User | null>(loadUser())
  const isAuthenticated = computed(() => !!user.value)
  const roles = computed(() => user.value?.roles ?? [])
  /** Highest role, for display. */
  const role = computed(() => ROLES.find((r) => roles.value.includes(r)))
  /** The API answered PASSWORD_CHANGE_REQUIRED: only the change-password page is usable until it is changed */
  const mustChangePassword = ref(false)

  async function login(username: string, password: string) {
    const { data } = await authApi.login(username, password)
    tokenStorage.set(data.access_token, data.refresh_token)
    mustChangePassword.value = false
    // Menus belong to the user: load the new user's on the next navigation
    useMenuStore().clear()
    user.value = {
      userId: data.user_id,
      username: data.username,
      fullName: data.full_name,
      roles: data.roles.map((r) => r.toUpperCase()) as Role[],
    }
    localStorage.setItem(STORAGE_KEY, JSON.stringify(user.value))
  }

  /** Clear local session; pass `remote` to also revoke the refresh token on the server. */
  async function logout(remote = false) {
    const refresh = tokenStorage.refresh
    if (remote && refresh) await authApi.logout(refresh).catch(() => {})
    tokenStorage.clear()
    user.value = null
    mustChangePassword.value = false
    localStorage.removeItem(STORAGE_KEY)
  }

  /** Change the signed-in user's password; afterwards the menus are loaded again. */
  async function changePassword(currentPassword: string, newPassword: string) {
    const res = await authApi.changePassword(currentPassword, newPassword)
    mustChangePassword.value = false
    useMenuStore().clear()
    return res
  }

  function hasRole(allowed: Role[]) {
    return roles.value.some((r) => allowed.includes(r))
  }

  return { user, roles, role, isAuthenticated, mustChangePassword, login, logout, changePassword, hasRole }
})
