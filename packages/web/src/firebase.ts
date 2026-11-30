import { initializeApp } from 'firebase/app'
import { getAnalytics, isSupported as analyticsIsSupported, logEvent } from 'firebase/analytics'
import {
  getAuth,
  GoogleAuthProvider,
  signInWithPopup,
  signOut as firebaseSignOut,
  onAuthStateChanged,
  type User,
} from 'firebase/auth'
import { getFirestore } from 'firebase/firestore'

// "Own" project: Auth + user-scoped data (allowlist, saved articles, admin
// config). This is dev or prod depending on which environment is running
// (see .env.example / .env.development / .env.production).
const firebaseConfig = {
  apiKey: import.meta.env.VITE_FIREBASE_API_KEY,
  authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN,
  projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID,
  storageBucket: import.meta.env.VITE_FIREBASE_STORAGE_BUCKET,
  messagingSenderId: import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID,
  appId: import.meta.env.VITE_FIREBASE_APP_ID,
  // Optional: only set once Analytics is linked (see analyticsReady below).
  measurementId: import.meta.env.VITE_FIREBASE_MEASUREMENT_ID || undefined,
}

export const app = initializeApp(firebaseConfig)
export const auth = getAuth(app)
export const db = getFirestore(app)

// Google Analytics (GA4, via Firebase Analytics). Guarded because:
// - VITE_FIREBASE_MEASUREMENT_ID is empty until Analytics is linked to the
//   Firebase project and a web stream's Measurement ID ("G-XXXXXXXXXX") is
//   added to the env files (Firebase Console > Project settings > Your apps
//   > (select the web app) > scroll to "Measurement ID", or Console >
//   Analytics > link a Google Analytics account first if none is linked yet).
// - analyticsIsSupported() is false in some environments (very old browsers,
//   privacy-restrictive ones, or when third-party cookies/storage are
//   blocked) — Firebase's own check, not something to work around.
// Analytics only runs for the "own" dev/prod app, never for the shared
// read-only contentApp below.
export const analyticsReady: Promise<ReturnType<typeof getAnalytics> | null> = (async () => {
  if (!import.meta.env.VITE_FIREBASE_MEASUREMENT_ID) return null
  if (!(await analyticsIsSupported())) return null
  return getAnalytics(app)
})()

/** Fire-and-forget page_view log for client-side route changes (the
 *  router calls this on every navigation — see router/index.ts). A no-op
 *  until analyticsReady resolves to a real Analytics instance. */
export async function logPageView(path: string, title?: string) {
  const analytics = await analyticsReady
  if (!analytics) return
  logEvent(analytics, 'page_view', {
    page_path: path,
    page_title: title,
    page_location: window.location.href,
  })
}

// "Content" project: the single shared database of crawled/aggregated
// research data (digests, trend cache, geo tags, etc.) — always
// aix-daily-prod, regardless of which environment (dev/prod) the app is
// running in. There is intentionally only one of these: scheduled crawling
// runs once, in prod, and both dev and prod frontends read the same cache.
// Its Firestore rules allow public, unauthenticated read for these
// collections (see firestore.rules), so no sign-in is required here.
const contentFirebaseConfig = {
  apiKey: import.meta.env.VITE_FIREBASE_CONTENT_API_KEY,
  authDomain: import.meta.env.VITE_FIREBASE_CONTENT_AUTH_DOMAIN,
  projectId: import.meta.env.VITE_FIREBASE_CONTENT_PROJECT_ID,
  storageBucket: import.meta.env.VITE_FIREBASE_CONTENT_STORAGE_BUCKET,
  messagingSenderId: import.meta.env.VITE_FIREBASE_CONTENT_MESSAGING_SENDER_ID,
  appId: import.meta.env.VITE_FIREBASE_CONTENT_APP_ID,
}

export const contentApp = initializeApp(contentFirebaseConfig, 'content')
export const contentDb = getFirestore(contentApp)

const googleProvider = new GoogleAuthProvider()

export function signInWithGoogle() {
  return signInWithPopup(auth, googleProvider)
}

export function signOut() {
  return firebaseSignOut(auth)
}

export function watchAuth(cb: (user: User | null) => void) {
  return onAuthStateChanged(auth, cb)
}
