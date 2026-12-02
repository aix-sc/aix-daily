// One-time diagnostic: check whether the 'home' (synthesized) digest exists
// and has keywords for the last 30 days. Run from aix-daily/functions:
//   node scripts/check-home-digests.mjs
import admin from 'firebase-admin';

admin.initializeApp({
  credential: admin.credential.applicationDefault(),
  projectId: 'aix-daily-prod',
});
const db = admin.firestore();

function shiftDate(date, days) {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}
function todayJst() {
  const now = new Date();
  const jst = new Date(now.getTime() + 9 * 60 * 60 * 1000);
  return jst.toISOString().slice(0, 10);
}

async function main() {
  const today = todayJst();
  console.log(`todayJst() = ${today}`);
  let found = 0;
  let withKeywords = 0;
  for (let i = 0; i < 30; i++) {
    const d = shiftDate(today, -i);
    const snap = await db.collection('digests').doc(`home_${d}`).get();
    if (!snap.exists) {
      console.log(`${d}: (no home digest doc)`);
      continue;
    }
    found++;
    const data = snap.data();
    const kw = data.keywords || [];
    const kwEn = data.keywords_en || [];
    if (kw.length || kwEn.length) withKeywords++;
    console.log(`${d}: exists, keywords=${kw.length}, keywords_en=${kwEn.length}, updatedAt=${data.updatedAt || '?'}`);
  }
  console.log(`\nSummary: ${found}/30 days have a home digest doc, ${withKeywords}/${found} of those have non-empty keywords.`);

  // Cross-check: is this specific to the 'home' synthesis, or do the
  // upstream per-source digests also come back with empty keywords?
  console.log('\n--- cross-check: last 3 days, all sources ---');
  const sources = ['home', 'hn', 'hf', 'lit', 'people', 'startup'];
  for (let i = 0; i < 3; i++) {
    const d = shiftDate(today, -i);
    for (const s of sources) {
      const snap = await db.collection('digests').doc(`${s}_${d}`).get();
      if (!snap.exists) {
        console.log(`${d} ${s}: (missing)`);
        continue;
      }
      const data = snap.data();
      const kw = data.keywords || [];
      const kwEn = data.keywords_en || [];
      const items = data.items || [];
      console.log(
        `${d} ${s}: keywords=${kw.length} keywords_en=${kwEn.length} items=${items.length}` +
          (kw.length === 0 && items.length > 0 ? '  <-- has items but zero keywords' : ''),
      );
    }
  }

  // Full dump of the most recent home doc, so we can see exactly what
  // Gemini actually returned (empty arrays vs. field missing vs. something
  // under a different key).
  const latestHomeDate = shiftDate(today, -2);
  const latestHomeSnap = await db.collection('digests').doc(`home_${latestHomeDate}`).get();
  if (latestHomeSnap.exists) {
    console.log(`\n--- full dump of home_${latestHomeDate} ---`);
    console.log(JSON.stringify(latestHomeSnap.data(), null, 2).slice(0, 4000));
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
