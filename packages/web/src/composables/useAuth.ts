import { ref, onMounted, onUnmounted, computed } from 'vue'
import { doc, getDoc } from 'firebase/firestore'
import type { User } from 'firebase/auth'
import { watchAuth, db } from '@/firebase'

const ADMIN_EMAIL = 'y@aix.sc'

const user = ref<User | null>(null)
const isPrivileged = ref(false)
const loading = ref(true)

let unsubscribe: (() => void) | null = null
let listenerCount = 0

async function refreshPrivilegeStatus() {
  const email = user.value?.email
  if (!email) {
    isPrivileged.value = false
    return
  }
  if (email === ADMIN_EMAIL) {
    isPrivileged.value = true
    return
  }
  try {
    const snap = await getDoc(doc(db, 'config', 'allowlist', 'emails', email))
    isPrivileged.value = snap.exists()
  } catch {
    isPrivileged.value = false
  }
}

export function useAuth() {
  onMounted(() => {
    listenerCount += 1
    if (listenerCount === 1) {
      unsubscribe = watchAuth(async (u) => {
        user.value = u
        await refreshPrivilegeStatus()
        loading.value = false
      })
    }
  })

  onUnmounted(() => {
    listenerCount -= 1
    if (listenerCount === 0 && unsubscribe) {
      unsubscribe()
      unsubscribe = null
    }
  })

  const isAdmin = computed(() => user.value?.email === ADMIN_EMAIL)

  return { user, isPrivileged, isAdmin, loading }
}
