import { defineStore } from 'pinia'
import { computed, ref } from 'vue'
import { menuApi, type MenuResponse } from '@/api'
import { groupIcons, pages, type MenuItem } from '@/config/menu'

/** "/Monitoring/Proxy-History/" and "monitoring/proxy-history" compare equal */
export const normalizeRoute = (r?: string | null) =>
  r ? `/${r.trim().replace(/^\/+|\/+$/g, '')}`.toLowerCase() : ''

/**
 * A page from GET /menus. `available` is false when config/menu.ts has no page with its menu_code yet;
 * `permissions` are its granted permission codes, upper-cased ("VIEW", "CREATE", ...).
 */
export type NavItem = MenuItem & { available: boolean; permissions: string[] }
/** A root menu of GET /menus; its title is the i18n text under `group.<code>` (else the code) */
export interface NavGroup {
  /** Root `menu_code`, e.g. "MONITORING" */
  code: string
  icon: string
  items: NavItem[]
  /** Shown as one direct link instead of a dropdown */
  single: boolean
}

const notAvailable = () => import('@/views/NotAvailableView.vue')
const localPages = new Map(pages.map((p) => [p.code.toUpperCase(), p]))
const upper = (s?: string | null) => String(s ?? '').trim().toUpperCase()
/** Pages the API sends without permissions are visible; otherwise VIEW is required */
const canView = (n: MenuResponse) => !n.permissions || n.permissions.some((p) => upper(p.permission_code) === 'VIEW')
/** Root menus shown as one direct link when they hold a single page */
const SINGLE_LINK_GROUPS = new Set(['DASHBOARD'])

/**
 * Menus the signed-in user may see, from `GET /menus`.
 * The API decides the groups, which pages are shown, their order and which actions each allows;
 * pages (component, i18n title) come from config/menu.ts, matched by `menu_code`.
 * Until it loads (or if it fails) `loaded` is false and nothing is granted.
 */
export const useMenuStore = defineStore('menu', () => {
  const tree = ref<MenuResponse[] | null>(null)
  const loaded = computed(() => tree.value !== null)
  let pending: Promise<void> | null = null

  /**
   * Every menu the API returned (with VIEW), in its sort_order. Pages are matched to
   * config/menu.ts by menu_code; unknown codes get a stub item (title = menu_code) at
   * /menu/<code> that opens the "not available yet" page.
   * A root without children is shown as a single link (`single`).
   */
  const groups = computed<NavGroup[]>(() => {
    const bySort = (a: MenuResponse, b: MenuResponse) => (a.sort_order ?? 0) - (b.sort_order ?? 0)
    const toItem = (n: MenuResponse): NavItem => {
      const code = upper(n.menu_code)
      const permissions = (n.permissions ?? []).map((p) => upper(p.permission_code))
      const local = localPages.get(code)
      return local
        ? { ...local, available: true, permissions }
        : {
            title: n.menu_code,
            path: `/menu/${code.toLowerCase().replace(/_/g, '-')}`,
            name: n.menu_code,
            code,
            component: notAvailable,
            available: false,
            permissions,
          }
    }

    return [...(tree.value ?? [])]
      .sort(bySort)
      .map((root): NavGroup | null => {
        const children = [...(root.children ?? [])].sort(bySort)
        // A root without children is itself the page
        const nodes = (children.length ? children : [root]).filter(canView)
        if (!nodes.length) return null
        const items = nodes.map(toItem)
        const code = upper(root.menu_code)
        return {
          code,
          icon: root.icon?.startsWith('mdi-') ? root.icon : (groupIcons[code] ?? 'mdi-folder'),
          items,
          single: !children.length || (SINGLE_LINK_GROUPS.has(code) && items.length === 1),
        }
      })
      .filter((g): g is NavGroup => g !== null)
  })

  /** Granted page for every path */
  const byPath = computed(() => {
    const map = new Map<string, { group: NavGroup; item: NavItem }>()
    for (const group of groups.value)
      for (const item of group.items) map.set(normalizeRoute(item.path), { group, item })
    return map
  })

  /** The page at `path` is in the user's menus (with VIEW) */
  function allows(path: string) {
    return byPath.value.has(normalizeRoute(path))
  }

  /** Permission codes the API granted on the page at `path` (upper-cased) */
  function permissionsOf(path: string) {
    return byPath.value.get(normalizeRoute(path))?.item.permissions ?? []
  }

  /** The root menu holding the page at `path` (for breadcrumbs) */
  function groupOf(path: string) {
    return byPath.value.get(normalizeRoute(path))?.group
  }

  /** First menu page that exists in the app (landing page when /dashboard is not granted) */
  const firstPage = computed(() => groups.value.flatMap((g) => g.items).find((i) => i.available)?.path)

  let tried = false
  /** Loads once per session; concurrent callers share the request. Failure leaves `loaded` false and allows a retry. */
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
        tried = false // try again on the next navigation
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

  return { tree, loaded, groups, groupOf, firstPage, allows, permissionsOf, load, clear }
})
