import { createRouter, createWebHistory } from 'vue-router'

const routes = [
  { path: '/', name: 'home', component: () => import('@/pages/Home.vue') },
  { path: '/terms', name: 'terms', component: () => import('@/pages/Terms.vue') },
  { path: '/privacy', name: 'privacy', component: () => import('@/pages/Privacy.vue') },
  { path: '/tokushoho', name: 'tokushoho', component: () => import('@/pages/Tokushoho.vue') },
  { path: '/admin', name: 'admin', component: () => import('@/pages/Admin.vue') },
]

export const router = createRouter({
  history: createWebHistory(),
  routes,
})
