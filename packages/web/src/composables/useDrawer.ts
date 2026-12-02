import { ref } from 'vue'

// Shared with the global masthead (App.vue), which owns the hamburger
// button: `drawerOpen` is the toggle state, `hasDrawer` tells the masthead
// whether the current page even has a drawer to toggle (only Home.vue's
// daily feed does — Home.vue sets this on mount/unmount).
export const drawerOpen = ref(true)
export const hasDrawer = ref(false)
