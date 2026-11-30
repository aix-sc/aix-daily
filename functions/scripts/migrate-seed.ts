/**
 * One-off migration script: seed aix-daily-prod's default Firestore
 * (`digests` + `config` collections) from the JSON files already backed up
 * to Google Drive by the old claude.ai "AIx Daily" artifact.
 *
 * WHY THIS SHAPE: pulling ~190 historical documents through an LLM tool
 * call (read) and another LLM tool call (write) turned out to cost on the
 * order of 100K+ tokens PER DOCUMENT when tried via Claude — the content
 * has to pass through generated text on both the read and the write side,
 * with no direct pipe to disk. The old pipeline already saves every digest
 * doc as a JSON file to a Google Drive folder, so this script reads those
 * files directly from local disk (zero LLM relay) and writes them straight
 * to Firestore with the Admin SDK.
 *
 * WHAT'S IN THE DRIVE FOLDER (confirmed by inspection, 275 files):
 *   - `{source}_{date}.json` for source in hf/hn/lit/people/startup/home,
 *     one per day — these are genuine per-day digest documents -> `digests`
 *     collection, doc id = filename minus ".json".
 *   - `geo_{date}.json`, `grants_{date}.json`, `venues_{date}.json` — these
 *     are DATED BACKUP SNAPSHOTS of three config docs that are NOT
 *     themselves dated in Firestore (config/geo, config/grants,
 *     config/venues are each a single evolving doc). Only the
 *     newest-dated snapshot of each is used here; older ones are skipped.
 *   - Google Drive's own de-dup suffix "(1)", "(2)", etc. on re-synced
 *     files (e.g. "venues_2026-11-04(5).json") — stripped when figuring out
 *     a file's logical doc id / date; if the same doc id has both a plain
 *     and a "(n)" suffixed copy, the plain one wins (arbitrary but
 *     deterministic tie-break — they should be near-identical copies of the
 *     same day's save).
 *   - `config/aix` (research-theme relevance guide) and `config/people`
 *     (the people-to-watch list) are NOT in this Drive folder at all (the
 *     backup mechanism only saves digests + geo/grants/venues) — if you
 *     have `aix.json` / `people.json` files from elsewhere, drop them into
 *     the same folder before running this and they'll be picked up as
 *     config docs (any undated, non-digest-prefixed .json file in the
 *     folder is treated as `config/<filename-without-.json>`).
 *
 * HOW TO GET THE FILES LOCALLY:
 *   1. Open Google Drive, find the folder "AIx Daily Radar データ".
 *   2. Right-click the folder -> Download. Drive zips it and downloads
 *      <folder-name>.zip.
 *   3. Unzip it somewhere, e.g. ~/Downloads/aix-daily-radar-backup/
 *
 * USAGE: lives under functions/scripts/ (not top-level scripts/ or a repo
 * workspace) specifically so Node module resolution finds firebase-admin in
 * functions/node_modules — run it from inside functions/ with `npx tsx`
 * (zero-install TS runner):
 *
 *   cd functions
 *   gcloud auth application-default login   # once, if you haven't already
 *   npx tsx scripts/migrate-seed.ts ~/Downloads/aix-daily-radar-backup
 *
 * (projectId is hardcoded to "aix-daily-prod" below, so this is safe to run
 * regardless of whatever project your local `gcloud`/`firebase` CLI is
 * currently pointed at — it will never touch aix-daily-dev.)
 *
 * It's safe to re-run: every write is a `set()` keyed by a deterministic doc
 * id, so re-running overwrites with the same content rather than
 * duplicating anything.
 */
import * as fs from "fs";
import * as path from "path";
import { initializeApp, applicationDefault, getApps } from "firebase-admin/app";
import { getFirestore } from "firebase-admin/firestore";

// aix-daily-prod's default Firestore database — same one
// functions/src/lib/contentDb.ts and packages/web/src/firebase.ts's
// `contentDb` read/write. No separate database id (see contentDb.ts).
// IMPORTANT: run this with credentials for the aix-daily-prod PROJECT,
// e.g. `gcloud config set project aix-daily-prod` before
// GOOGLE_APPLICATION_CREDENTIALS, or applicationDefault() will target
// whatever project your local gcloud/firebase CLI is currently pointed at.

const KNOWN_DIGEST_SOURCES = ["hf", "hn", "lit", "people", "startup", "home"];
const DATED_CONFIG_KEYS = ["geo", "grants", "venues"];
const DATE_RE = /^(\d{4}-\d{2}-\d{2})$/;

interface ParsedName {
  /** everything before the trailing _YYYY-MM-DD, or the whole stem if undated */
  key: string;
  date: string | null;
  /** true if the original filename had Google Drive's "(n)" dedup suffix */
  hadDupSuffix: boolean;
}

function parseFilename(file: string): ParsedName {
  const stem = file.replace(/\.json$/, "");
  const dupMatch = /^(.*)\((\d+)\)$/.exec(stem);
  const withoutDup = dupMatch ? dupMatch[1] : stem;
  const parts = withoutDup.split("_");
  const last = parts[parts.length - 1];
  if (parts.length > 1 && DATE_RE.test(last)) {
    return { key: parts.slice(0, -1).join("_"), date: last, hadDupSuffix: !!dupMatch };
  }
  return { key: withoutDup, date: null, hadDupSuffix: !!dupMatch };
}

async function main() {
  const folder = process.argv[2];
  if (!folder) {
    console.error("Usage: ts-node scripts/migrate-seed.ts <folder-of-json-files>");
    process.exit(1);
  }
  const resolved = path.resolve(folder);
  if (!fs.existsSync(resolved)) {
    console.error(`Folder not found: ${resolved}`);
    process.exit(1);
  }

  if (getApps().length === 0) {
    // projectId is explicit (not inferred from `gcloud config`/ADC) so this
    // never accidentally targets aix-daily-dev.
    initializeApp({ credential: applicationDefault(), projectId: "aix-daily-prod" });
  }
  const db = getFirestore();

  const files = fs.readdirSync(resolved).filter((f) => f.endsWith(".json"));
  if (files.length === 0) {
    console.error(`No .json files found in ${resolved}`);
    process.exit(1);
  }
  console.log(`Found ${files.length} JSON files in ${resolved}.`);

  // Pass 1: classify every file, and for dated config keys (geo/grants/
  // venues) find only the newest date's file (preferring the non-"(n)"
  // copy on a tie).
  const digestFiles: { file: string; docId: string }[] = [];
  const latestConfigSnapshot: Record<string, { file: string; date: string; hadDupSuffix: boolean }> = {};
  const plainConfigFiles: { file: string; docId: string }[] = [];
  const skipped: string[] = [];

  for (const file of files) {
    const { key, date, hadDupSuffix } = parseFilename(file);

    if (date && KNOWN_DIGEST_SOURCES.includes(key)) {
      // hf_2026-10-28.json, hn_2026-11-28(1).json, etc. -> digests/{key}_{date}
      // On a dup-suffix collision, the non-suffixed file (processed in the
      // same pass, same docId) simply overwrites via the same docId below,
      // so last-one-wins is fine — they're the same logical document.
      digestFiles.push({ file, docId: `${key}_${date}` });
    } else if (date && DATED_CONFIG_KEYS.includes(key)) {
      const current = latestConfigSnapshot[key];
      const better =
        !current ||
        date > current.date ||
        (date === current.date && current.hadDupSuffix && !hadDupSuffix);
      if (better) latestConfigSnapshot[key] = { file, date, hadDupSuffix };
    } else if (!date) {
      // Undated file -> config/{key} directly (e.g. aix.json, people.json,
      // backup.json if present).
      plainConfigFiles.push({ file, docId: key });
    } else {
      skipped.push(`${file} (unrecognized dated key "${key}")`);
    }
  }

  for (const key of DATED_CONFIG_KEYS) {
    const chosen = latestConfigSnapshot[key];
    if (chosen) {
      plainConfigFiles.push({ file: chosen.file, docId: key });
      console.log(`config/${key}: using newest snapshot ${chosen.file} (${chosen.date})`);
    } else {
      console.log(`config/${key}: no snapshot found in this folder — skipping`);
    }
  }

  console.log(
    `Classified: ${digestFiles.length} digest docs, ${plainConfigFiles.length} config docs, ${skipped.length} skipped.`
  );

  let digestsWritten = 0;
  let configWritten = 0;
  const failures: string[] = [];

  for (const { file, docId } of digestFiles) {
    try {
      const data = JSON.parse(fs.readFileSync(path.join(resolved, file), "utf-8"));
      // Preserve the old rich shape verbatim; tag provenance so readers can
      // tell a migrated doc from a new Gemini-generated one (see
      // functions/src/digests/types.ts DigestDoc.generator).
      await db
        .collection("digests")
        .doc(docId)
        .set({ ...data, migratedFrom: "claude-artifact", migratedAt: new Date().toISOString() }, { merge: false });
      digestsWritten++;
      process.stdout.write(".");
    } catch (err) {
      failures.push(`${file} -> digests/${docId}: ${(err as Error).message}`);
      process.stdout.write("x");
    }
  }

  for (const { file, docId } of plainConfigFiles) {
    try {
      const data = JSON.parse(fs.readFileSync(path.join(resolved, file), "utf-8"));
      await db.collection("config").doc(docId).set(data, { merge: false });
      configWritten++;
      process.stdout.write(".");
    } catch (err) {
      failures.push(`${file} -> config/${docId}: ${(err as Error).message}`);
      process.stdout.write("x");
    }
  }

  console.log("\n\nDone.");
  console.log(`  digests written: ${digestsWritten} / ${digestFiles.length}`);
  console.log(`  config written:  ${configWritten} / ${plainConfigFiles.length}`);
  if (skipped.length > 0) {
    console.log(`  SKIPPED (${skipped.length}):`);
    skipped.forEach((s) => console.log(`    - ${s}`));
  }
  if (failures.length > 0) {
    console.log(`  FAILURES (${failures.length}):`);
    failures.forEach((f) => console.log(`    - ${f}`));
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
