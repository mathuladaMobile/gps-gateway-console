import { createRouter, createWebHistory } from 'vue-router'
import { menu } from '@/config/menu'
import type { Role } from '@/config/roles'
import { useAuthStore } from '@/stores/auth'
import { useMenuStore } from '@/stores/menu'
import { useTabsStore } from '@/stores/tabs'
import DefaultLayout from '@/layouts/DefaultLayout.vue'

const router = createRouter({
  history: createWebHistory(),
  routes: [
    {
      path: '/login',
      name: 'login',
      component: () => import('@/views/auth/LoginView.vue'),
      meta: { public: true, title: 'login.title' },
    },
    {
      path: '/',
      component: DefaultLayout,
      redirect: '/dashboard',
      children: [
        ...menu.flatMap((group) =>
          group.items.map((item) => ({
            path: item.path,
            name: item.name,
            component: item.component,
            // title and group are i18n keys
            meta: { title: `menu.${item.name}`, group: `group.${group.id}`, roles: item.roles, menu: item },
          })),
        ),
        {
          path: '/forbidden',
          name: 'forbidden',
          component: () => import('@/views/ForbiddenView.vue'),
          meta: { title: 'forbidden.pageTitle' },
        },
        // Menus from GET /menus with no page here yet; any other unknown path goes to /dashboard
        {
          path: '/:pathMatch(.*)*',
          name: 'not-available',
          component: () => import('@/views/NotAvailableView.vue'),
          meta: { title: 'notAvailable.pageTitle' },
        },
      ],
    },
  ],
})

router.beforeEach(async (to) => {
  const auth = useAuthStore()
  if (to.meta.public) return auth.isAuthenticated && to.name === 'login' ? '/dashboard' : true
  if (!auth.isAuthenticated) return { name: 'login', query: { redirect: to.fullPath } }
  const menus = useMenuStore()
  if (to.name === 'not-available') {
    await menus.load()
    return menus.loaded && menus.allows(to.path) ? true : '/dashboard'
  }
  if (!to.meta.menu) return true

  // Pages the menu API returned; without it (not loaded / failed) fall back to role config
  await menus.load()
  const allowed = menus.loaded
    ? menus.allows(to.path)
    : !(to.meta.roles as Role[] | undefined) || auth.hasRole(to.meta.roles as Role[])
  if (allowed) return true
  // The default landing page may not be granted: go to the first page that is
  const first = menus.loaded ? menus.firstPage : undefined
  return to.path === '/dashboard' && first ? first : { name: 'forbidden' }
})

router.afterEach((to, _from, failure) => {
  if (!failure) useTabsStore().open(to)
})

export default router
