import { createRouter, createWebHistory } from 'vue-router'
import { logPageView } from '@/firebase'

const routes = [
  { path: '/', name: 'home', component: () => import('@/pages/Home.vue') },
  { path: '/terms', name: 'terms', component: () => import('@/pages/Terms.vue') },
  { path: '/privacy', name: 'privacy', component: () => import('@/pages/Privacy.vue') },
  { path: '/tokushoho', name: 'tokushoho', component: () => import('@/pages/Tokushoho.vue') },
  { path: '/admin', name: 'admin', component: () => import('@/pages/Admin.vue') },
  { path: '/admin/usage', name: 'admin-usage', component: () => import('@/pages/AdminUsage.vue') },
]

export const router = createRouter({
  history: createWebHistory(),
  routes,
})

// GA4 page_view on every client-side navigation (Firebase Analytics doesn't
// auto-track SPA route changes, only the initial full page load).
router.afterEach((to) => {
  void logPageView(to.fullPath, typeof to.name === 'string' ? to.name : undefined)
})
