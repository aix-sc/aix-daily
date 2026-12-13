import { createRouter, createWebHistory } from 'vue-router'
import { logPageView, watchAuth } from '@/firebase'

const routes = [
  // '/top' is the signed-out top page (Home.vue renders its public
  // landing there regardless of auth state — see forcePublic in
  // Home.vue); the signed-in dashboard lives at '/home'. Bare '/' is
  // never shown itself — the beforeEach guard below sends it to
  // whichever of the two fits the visitor, so the brand/logo click and
  // a plain https://daily.aix.sc/ both land in the right place without
  // waiting on a client-side auth check to repaint the page.
  { path: '/', name: 'root', component: () => import('@/pages/Home.vue') },
  { path: '/top', name: 'top', component: () => import('@/pages/Home.vue') },
  { path: '/home', name: 'home', component: () => import('@/pages/Home.vue') },
  // One shareable/deep-linkable URL per tab (all render the same Home.vue;
  // it reads the path to pick the tab — see TAB_PATH/PATH_TAB there).
  { path: '/hn', name: 'tab-hn', component: () => import('@/pages/Home.vue') },
  { path: '/hf', name: 'tab-hf', component: () => import('@/pages/Home.vue') },
  { path: '/people', name: 'tab-people', component: () => import('@/pages/Home.vue') },
  { path: '/startup', name: 'tab-startup', component: () => import('@/pages/Home.vue') },
  { path: '/lit', name: 'tab-lit', component: () => import('@/pages/Home.vue') },
  { path: '/venue', name: 'tab-venue', component: () => import('@/pages/Home.vue') },
  { path: '/grant', name: 'tab-grant', component: () => import('@/pages/Home.vue') },
  { path: '/map', name: 'tab-map', component: () => import('@/pages/Home.vue') },
  { path: '/analysis', name: 'tab-analysis', component: () => import('@/pages/Home.vue') },
  { path: '/signup', name: 'signup', component: () => import('@/pages/SignIn.vue'), meta: { mode: 'signup' } },
  { path: '/signin', name: 'signin', component: () => import('@/pages/SignIn.vue'), meta: { mode: 'signin' } },
  { path: '/onboarding', name: 'onboarding', component: () => import('@/pages/Onboarding.vue') },
  { path: '/terms', name: 'terms', component: () => import('@/pages/Terms.vue') },
  { path: '/privacy', name: 'privacy', component: () => import('@/pages/Privacy.vue') },
  { path: '/tokushoho', name: 'tokushoho', component: () => import('@/pages/Tokushoho.vue') },
  { path: '/settings', name: 'settings', component: () => import('@/pages/Settings.vue') },
  { path: '/admin', name: 'admin', component: () => import('@/pages/Admin.vue') },
  { path: '/admin/usage', name: 'admin-usage', component: () => import('@/pages/AdminUsage.vue') },
  // Catch-all: an unknown path (typo, stale bookmark, a tab route we forget
  // to register) used to render a blank page with no way back — send it
  // home instead of leaving router-view with nothing to match.
  { path: '/:pathMatch(.*)*', redirect: '/' },
]

export const router = createRouter({
  history: createWebHistory(),
  routes,
})

// One-shot wait for Firebase's first auth-state callback (fires once,
// whether or not a session is restored) — decoupled from useAuth()'s
// component-lifecycle-driven listener so this works even on the very
// first navigation, before any component has mounted.
function firstAuthUser() {
  return new Promise((resolve) => {
    const unsub = watchAuth((u) => {
      unsub()
      resolve(u)
    })
  })
}

router.beforeEach(async (to) => {
  if (to.path !== '/') return true
  const user = await firstAuthUser()
  return user ? '/home' : '/top'
})

// GA4 page_view on every client-side navigation (Firebase Analytics doesn't
// auto-track SPA route changes, only the initial full page load).
router.afterEach((to) => {
  void logPageView(to.fullPath, typeof to.name === 'string' ? to.name : undefined)
})
