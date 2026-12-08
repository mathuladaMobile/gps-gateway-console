import { computed } from 'vue'
import { useRoute } from 'vue-router'
import { actionPermission, type Action, type MenuItem } from '@/config/menu'
import { useMenuStore } from '@/stores/menu'

/**
 * Check action permissions for the current page from the menu's `permissions` in GET /menus
 * (VIEW / CREATE / UPDATE / DELETE / EXPORT; see `actionPermission`).
 * Without the menu API nothing is allowed.
 */
export function usePermission() {
  const route = useRoute()
  const menus = useMenuStore()
  const item = computed(() => route.meta.menu as MenuItem | undefined)

  function can(action: Action) {
    if (!item.value || !menus.allows(route.path)) return false
    return menus.permissionsOf(route.path).includes(actionPermission[action])
  }

  return { can, item }
}
