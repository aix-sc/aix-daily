import { initializeApp } from 'firebase/app'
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
}

export const app = initializeApp(firebaseConfig)
export const auth = getAuth(app)
export const db = getFirestore(app)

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
