// One-time import: writes the AIx Daily Venue reference data into
// Firestore (config/venues, public; config/venues_internal, AIx-only).
//
// Run from the repo root:
//   node scripts/import-venues.mjs
//
// Needs Application Default Credentials for the aix-daily-prod project
// (config/venues lives there — see packages/web/src/firebase.ts). If you
// haven't set that up on this machine yet:
//   gcloud auth application-default login
//   gcloud auth application-default set-quota-project aix-daily-prod
//
// Re-running this is safe for config/venues (it's a straight overwrite of
// the whole doc from venues_public.json). For config/venues_internal it's
// also a straight overwrite — if you've already hand-edited any `target`
// flags via the Admin/Home UI since the last import, re-running this will
// discard those edits. Check with the person before re-running once the
// app has been used for a while.

import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'
import admin from 'firebase-admin'

const __dirname = dirname(fileURLToPath(import.meta.url))

admin.initializeApp({
  credential: admin.credential.applicationDefault(),
  projectId: 'aix-daily-prod',
})
const db = admin.firestore()

async function main() {
  const publicDoc = JSON.parse(await readFile(join(__dirname, 'venues_public.json'), 'utf8'))
  const internalDoc = JSON.parse(await readFile(join(__dirname, 'venues_internal.json'), 'utf8'))

  await db.collection('config').doc('venues').set(publicDoc)
  console.log(`config/venues: wrote ${publicDoc.venues.length} venues.`)

  await db.collection('config').doc('venues_internal').set(internalDoc)
  console.log(`config/venues_internal: wrote notes for ${Object.keys(internalDoc).length} venues.`)

  console.log('Done.')
}

main().catch((e) => {
  console.error(e)
  process.exit(1)
})
