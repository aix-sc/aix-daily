import { ref } from 'vue'

// Shared ja/en toggle for the global masthead (App.vue) and the daily feed
// (Home.vue) — one singleton so both read/write the same value.
export const lang = ref<'ja' | 'en'>('ja')
