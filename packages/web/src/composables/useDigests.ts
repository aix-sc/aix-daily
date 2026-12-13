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

/** Per-source brand colors (CSS custom properties — see the --c-* tokens
 *  declared alongside --accent/--ink/--muted in Home.vue/App.vue's theme
 *  blocks). Used wherever a source needs to be told apart at a glance:
 *  the word-cloud fill color, and source badges/tags (the home tab's
 *  per-item tag, the starred-items panel's source label). A deliberately
 *  narrow, same-family (cool-to-mid) palette — distinct hues, not stark
 *  contrast — so five colors read as one coherent set rather than a
 *  rainbow. `home` isn't a real source (it's the aggregated view) and
 *  has no color of its own. */
export const SOURCE_COLOR: Partial<Record<DigestSource, string>> = {
  hn: 'var(--c-hn)',
  hf: 'var(--c-hf)',
  people: 'var(--c-people)',
  startup: 'var(--c-startup)',
  lit: 'var(--c-lit)',
}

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

/** Build a common DigestItem from one of the old artifact's per-source
 *  item shapes. Different source arrays use different field names for
 *  the same things (ja/title vs name/name_en vs id-only, summary vs
 *  note/body/desc), so this tries each in turn rather than assuming one
 *  shape. `title`/`title_en` match this app's own convention (title=JA,
 *  title_en=EN — see Home.vue's title()/overview() helpers). */
function legacyItem(raw: Record<string, unknown>): DigestItem {
  const r = raw as Record<string, string | undefined>
  return {
    title: r.ja ?? r.title ?? r.name ?? r.id,
    title_en: r.title ?? r.name_en ?? r.ja ?? r.id,
    url: r.url,
    summary: r.summary ?? r.note ?? r.body ?? r.desc,
    summary_en: r.summary_en ?? r.note_en ?? r.body_en,
  }
}

/** Old claude.ai-artifact digests (migrated via functions/scripts/
 *  migrate-seed.ts) don't use this app's own `items` shape for every
 *  source — `lit`/`people`/`home` already did (nothing to do there), but
 *  `hn`, `hf` and `startup` instead carry their own named arrays (hn:
 *  stories/launches/threads; hf: papers/models/datasets/spaces/launches/
 *  threads; startup: news/posts/g500/yc/launches/solutions). Without
 *  this, every migrated day for those three sources showed "0 items" and
 *  an empty card grid even though the day has real content (its overview
 *  text reads fine on its own, since overview/overview_en ARE common
 *  fields — only the item list was missing). Build the common `items`
 *  shape from whichever of the old per-source arrays are present, so
 *  counts and the article cards both work for historical/migrated days,
 *  not just newly-generated ones. */
function normalizeLegacyItems(source: DigestSource, raw: Record<string, unknown>): DigestItem[] | undefined {
  const r = raw as Record<string, unknown>
  if (Array.isArray(r.items)) return r.items as DigestItem[]
  const arr = (key: string): Record<string, unknown>[] => (Array.isArray(r[key]) ? (r[key] as Record<string, unknown>[]) : [])
  switch (source) {
    case 'hn':
      return [...arr('stories'), ...arr('launches'), ...arr('threads')].map(legacyItem)
    case 'hf':
      return [...arr('papers'), ...arr('models'), ...arr('datasets'), ...arr('spaces'), ...arr('launches'), ...arr('threads')].map(legacyItem)
    case 'startup':
      return [...arr('news'), ...arr('posts'), ...arr('g500'), ...arr('yc'), ...arr('launches'), ...arr('solutions')].map(legacyItem)
    default:
      return undefined
  }
}

export async function fetchDigest(source: DigestSource, date: string): Promise<DigestDoc | null> {
  const snap = await getDoc(doc(collection(contentDb, 'digests'), `${source}_${date}`))
  if (!snap.exists()) return null
  const data = snap.data() as DigestDoc
  const items = normalizeLegacyItems(source, data as unknown as Record<string, unknown>)
  return items ? { ...data, items } : data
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
