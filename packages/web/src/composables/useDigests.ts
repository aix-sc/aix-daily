import { collection, doc, getDoc } from 'firebase/firestore'
import { contentDb } from '@/firebase'

// Mirrors functions/src/digests/types.ts (DigestDoc/DigestItem). Kept as a
// separate, deliberately loose copy here rather than a shared import,
// because packages/web and functions are independent TypeScript projects
// (see yarn workspaces) — every field is optional on the read side so an
// older/partial doc never crashes the feed.
export type DigestSource = 'hf' | 'hn' | 'lit' | 'people' | 'startup' | 'home'

/** `lit` items only — which of the 7 AIx research-theme buckets a paper
 *  fits best, ported from the claude.ai artifact's THEMES classification
 *  for the Literature tab's theme filter buttons. */
export type LitTheme = 'semantic' | 'retrieval' | 'eval' | 'narrative' | 'sports' | 'agents' | 'expertise'

export interface DigestItem {
  title?: string
  title_en?: string
  url?: string
  summary?: string
  summary_en?: string
  ref?: string
  theme?: LitTheme
}

export interface DigestDoc {
  source?: DigestSource
  date?: string
  overview?: string
  overview_en?: string
  keywords?: string[]
  keywords_en?: string[]
  items?: DigestItem[]
  statusNote?: string
  statusNote_en?: string
  version?: number
  updatedAt?: string
}

export const SOURCE_LABELS: Record<DigestSource, string> = {
  home: '今日のつながり',
  hf: 'Hugging Face',
  hn: 'Hacker News',
  lit: '論文（arXiv）',
  people: 'ウォッチリスト',
  startup: 'スタートアップ',
}

export const SOURCE_ORDER: DigestSource[] = ['hn', 'hf', 'people', 'startup', 'lit']

/** Today's date in JST, as YYYY-MM-DD (matches the crawler's convention). */
export function todayJst(): string {
  const now = new Date()
  const jst = new Date(now.getTime() + 9 * 60 * 60 * 1000)
  return jst.toISOString().slice(0, 10)
}

export function shiftDate(date: string, days: number): string {
  const d = new Date(`${date}T00:00:00Z`)
  d.setUTCDate(d.getUTCDate() + days)
  return d.toISOString().slice(0, 10)
}

export async function fetchDigest(source: DigestSource, date: string): Promise<DigestDoc | null> {
  const snap = await getDoc(doc(collection(contentDb, 'digests'), `${source}_${date}`))
  return snap.exists() ? (snap.data() as DigestDoc) : null
}

/** Whether ANY digest (home or a single source) exists for a date. Historical/
 *  migrated dates often have per-source digests (hn, lit, ...) with no 'home'
 *  synthesis ever generated for them — checking 'home' alone would make that
 *  whole day (and its real data) invisible to the feed. */
export async function dayHasData(date: string): Promise<boolean> {
  if (await fetchDigest('home', date)) return true
  const checks = await Promise.all(SOURCE_ORDER.map((s) => fetchDigest(s, date)))
  return checks.some((d) => d !== null)
}

/** Scan backward from `fromDate` (inclusive) for the most recent date that
 *  has ANY digest data, so the feed never lands on a day with nothing
 *  crawled yet but also never skips a day that only has per-source (no
 *  'home') data. */
export async function findLatestAvailableDate(fromDate: string, maxDays = 60): Promise<string | null> {
  let d = fromDate
  for (let i = 0; i < maxDays; i++) {
    if (await dayHasData(d)) return d
    d = shiftDate(d, -1)
  }
  return null
}
