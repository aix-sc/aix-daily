import { initializeApp } from 'firebase/app'
import { initializeFirestore, collection, query, orderBy, limit, getDocs } from 'firebase/firestore'

// Reads the same public, unauthenticated "content" Firestore project the
// live site reads from (see packages/web/src/firebase.ts contentDb) —
// digests/** is public-read per firestore.rules, so no credentials needed.
const contentFirebaseConfig = {
  apiKey: 'AIzaSyB3BijRdbG1joMVNttFTz06ZvQJT1OuVhk',
  authDomain: 'aix-daily-prod.firebaseapp.com',
  projectId: 'aix-daily-prod',
  storageBucket: 'aix-daily-prod.firebasestorage.app',
  messagingSenderId: '919101508736',
  appId: '1:919101508736:web:b2b739fde92195e8b42a65',
}

const app = initializeApp(contentFirebaseConfig)
// Force the REST-based long-polling transport (not gRPC) — this script
// runs through a corporate/dev-bridge HTTP proxy that blocks the gRPC
// connection Firestore's default SDK transport wants.
const db = initializeFirestore(app, { experimentalForceLongPolling: true, useFetchStreams: false })

async function main() {
  const q = query(collection(db, 'digests'), orderBy('date', 'desc'), limit(60))
  const snap = await getDocs(q)
  const rows = snap.docs.map((d) => {
    const data = d.data()
    return { id: d.id, source: data.source, date: data.date, updatedAt: data.updatedAt, fetchedAt: data.fetchedAt }
  })
  console.log(JSON.stringify(rows, null, 2))
}

main().catch((e) => {
  console.error('ERROR:', e)
  process.exit(1)
})
