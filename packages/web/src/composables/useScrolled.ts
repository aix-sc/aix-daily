import { ref } from 'vue'

// Shared scroll state so the global masthead (App.vue) and the always-visible
// tabs bar (Home.vue) shrink together, in sync, as the page scrolls.
export const scrolled = ref(false)

if (typeof window !== 'undefined') {
  window.addEventListener(
    'scroll',
    () => {
      scrolled.value = window.scrollY > 8
    },
    { passive: true },
  )
}
