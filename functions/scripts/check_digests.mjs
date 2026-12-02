import admin from 'firebase-admin'

admin.initializeApp({
  credential: admin.credential.applicationDefault(),
  projectId: 'aix-daily-prod',
})
const db = admin.firestore()

async function main() {
  const snap = await db.collection('digests').orderBy('date', 'desc').limit(40).get()
  const rows = snap.docs.map((d) => {
    const data = d.data()
    return { id: d.id, source: data.source, date: data.date, updatedAt: data.updatedAt, fetchedAt: data.fetchedAt }
  })
  console.log(JSON.stringify(rows, null, 2))
}

main().catch((e) => {
  console.error('ERROR:', e.message)
  process.exit(1)
})
