// One-time import: writes the AIx Daily Grant reference data into
// Firestore (config/grants, public; config/grants_internal, AIx-only).
//
// Run from the repo root:
//   node scripts/import-grants.mjs
//
// Needs Application Default Credentials for the aix-daily-prod project
// (config/grants lives there — see packages/web/src/firebase.ts). If you
// haven't set that up on this machine yet:
//   gcloud auth application-default login
//   gcloud auth application-default set-quota-project aix-daily-prod
//
// Unlike Venue (which came from a spreadsheet export), these 4 entries
// come from this project's own memory of grants Takahashi is actually
// pursuing (SMBC RISE PROJECT, JICA AITF/JDS, Sumitomo Foundation JARE via
// UniKL/Dr. Khairul, Kimi for Science) — not a static dataset baked into
// the original claude.ai artifact (it had none; its Grant tab was driven
// entirely by a live Firestore doc). Add new grants by editing
// grants_public.json / grants_internal.json directly, or re-run this
// script after regenerating them.
//
// Re-running this is a straight overwrite of both docs — if you've
// already hand-edited any `target`/status fields via the Admin/Home UI
// since the last import, re-running this will discard those edits. Check
// with the person before re-running once the app has been used a while.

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
  const publicDoc = JSON.parse(await readFile(join(__dirname, 'grants_public.json'), 'utf8'))
  const internalDoc = JSON.parse(await readFile(join(__dirname, 'grants_internal.json'), 'utf8'))

  await db.collection('config').doc('grants').set(publicDoc)
  console.log(`config/grants: wrote ${publicDoc.grants.length} grants.`)

  await db.collection('config').doc('grants_internal').set(internalDoc)
  console.log(`config/grants_internal: wrote notes for ${Object.keys(internalDoc).length} grants.`)

  console.log('Done.')
}

main().catch((e) => {
  console.error(e)
  process.exit(1)
})
