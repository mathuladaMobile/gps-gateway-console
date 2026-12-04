import { defineStore } from 'pinia'
import { computed, ref } from 'vue'
import { menuApi, type MenuResponse } from '@/api'
import { menu as localMenu, type MenuGroup, type MenuItem } from '@/config/menu'

/** "/Monitoring/Proxy-History/" and "monitoring/proxy-history" compare equal */
export const normalizeRoute = (r?: string | null) =>
  r ? `/${r.trim().replace(/^\/+|\/+$/g, '')}`.toLowerCase() : ''

/** `available` is false when the API menu has no page in config/menu.ts yet */
export type NavItem = MenuItem & { available: boolean }
export type NavGroup = Omit<MenuGroup, 'items'> & { items: NavItem[]; single: boolean }

const notAvailable = () => import('@/views/NotAvailableView.vue')
const localItems = new Map(localMenu.flatMap((g) => g.items.map((i) => [normalizeRoute(i.path), i] as const)))
const localGroupOf = new Map(localMenu.flatMap((g) => g.items.map((i) => [normalizeRoute(i.path), g] as const)))

/**
 * Menus the signed-in user may see, from `GET /menus`.
 * The API decides which menus are shown and in what order; pages (component, i18n title,
 * action permissions) come from config/menu.ts, matched by `route`.
 * Until it loads (or if it fails) `loaded` is false and callers fall back to role checks.
 */
export const useMenuStore = defineStore('menu', () => {
  const tree = ref<MenuResponse[] | null>(null)
  const loaded = computed(() => tree.value !== null)
  let pending: Promise<void> | null = null

  /** API node for every route, at any depth */
  const byRoute = computed(() => {
    const map = new Map<string, MenuResponse>()
    const walk = (nodes: MenuResponse[] = []) =>
      nodes.forEach((n) => {
        if (n.route) map.set(normalizeRoute(n.route), n)
        walk(n.children)
      })
    walk(tree.value ?? [])
    return map
  })

  function allows(path: string) {
    return byRoute.value.has(normalizeRoute(path))
  }

  /**
   * Every menu the API returned, in its sort_order. Items with a page in config/menu.ts use it;
   * the rest get a stub item (title = menu_code) that opens the "not available yet" page.
   * A root without children is shown as a single link (`single`).
   */
  const groups = computed<NavGroup[]>(() => {
    const bySort = (a: MenuResponse, b: MenuResponse) => (a.sort_order ?? 0) - (b.sort_order ?? 0)
    const toItem = (n: MenuResponse): NavItem => {
      const path = normalizeRoute(n.route)
      const local = localItems.get(path)
      return local
        ? { ...local, available: true }
        : { title: n.menu_code, path, name: n.menu_code, roles: [], component: notAvailable, available: false }
    }

    return [...(tree.value ?? [])]
      .sort(bySort)
      .map((root): NavGroup | null => {
        const children = [...(root.children ?? [])].filter((c) => c.route).sort(bySort)
        const nodes = children.length ? children : root.route ? [root] : []
        if (!nodes.length) return null
        const items = nodes.map(toItem)
        const local = items.map((i) => localGroupOf.get(i.path)).find(Boolean)
        return {
          id: local?.id ?? root.menu_code,
          title: local?.title ?? root.menu_code,
          icon: root.icon?.startsWith('mdi-') ? root.icon : (local?.icon ?? 'mdi-folder'),
          items,
          single: !children.length,
        }
      })
      .filter((g): g is NavGroup => g !== null)
  })

  /** First menu page that exists in the app (landing page when /dashboard is not granted) */
  const firstPage = computed(() => groups.value.flatMap((g) => g.items).find((i) => i.available)?.path)

  let tried = false
  /** Loads once per session; concurrent callers share the request. Failure leaves `loaded` false. */
  function load(force = false) {
    if (tried && !force) return pending ?? Promise.resolve()
    tried = true
    pending ??= menuApi
      .list()
      .then((r) => {
        tree.value = r ?? []
      })
      .catch(() => {
        tree.value = null
      })
      .finally(() => {
        pending = null
      })
    return pending
  }

  function clear() {
    tree.value = null
    tried = false
  }

  return { tree, loaded, groups, firstPage, allows, load, clear }
})
