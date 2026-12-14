<script setup lang="ts">
import { ref, computed, watch, onMounted, onUnmounted, nextTick } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { useAuth, toggleStarredVenue, toggleItemMark } from '@/composables/useAuth'
import { lang } from '@/composables/useLang'
import { hasCalendar, ensureCalMonth, setOnSelectDate, setOnGoHome } from '@/composables/useCalendar'
import { scrolled } from '@/composables/useScrolled'
import {
  ttsKey,
  ttsPaused,
  ttsLabel,
  ttsRate,
  ttsActive,
  ttsToggle,
  ttsTogglePause,
  ttsNext,
  ttsStop,
  ttsSpeedCycle,
  ttsVoicesForLang,
  ttsSelectedVoiceURI,
  ttsSetVoice,
} from '@/composables/useTts'
import {
  SOURCE_LABELS,
  SOURCE_COLOR,
  SOURCE_ORDER,
  findLatestAvailableDate,
  fetchDigest,
  shiftDate,
  todayJst,
  dayHasData,
  type DigestDoc,
  type DigestSource,
  type DigestItem,
} from '@/composables/useDigests'
import {
  fetchVenues,
  fetchGrants,
  fetchGeo,
  fetchVenuesInternal,
  setVenueInternal,
  fetchGrantsInternal,
  mapsUrl,
  daysUntil,
  type VenuesDoc,
  type GrantsDoc,
  type GeoEntity,
  type GeoType,
  type Venue,
  type Grant,
  type DateEntry,
  type VenuesInternalDoc,
  type GrantsInternalDoc,
} from '@/composables/useVenuesGrantsMap'

const { user, profile, isAdmin, isAixMember, loading } = useAuth()
const route = useRoute()
const router = useRouter()

// true at the signed-out top page ('/top') regardless of auth state;
// ?public=1 (on any path) is kept as a general escape hatch for linking a
// signed-in user back to the public landing without signing out — checked
// in the top-level v-if/v-else-if below.
const forcePublic = computed(() => route.path === '/top' || route.query.public === '1')

const features = [
  {
    label: '収集',
    title: '公開情報を毎日収集',
    body: 'AI・研究スタートアップ等の公開メタデータ（サイトルール遵守等）を、毎日自動収集します。',
  },
  {
    label: '可視化',
    title: '研究目的で見える化',
    body: '収集したメタデータを集計・分析し、傾向や重要な変化を研究目的で見える化します。',
  },
  {
    label: '出典',
    title: '出典を明記',
    body: '本文は保存せず、リンクと出典を明記した要約のみを扱います。詳細はプレイヤーリソースを参照してください。',
  },
]

// ---- Daily feed (shown once signed in + admin-approved) ----------------

const feedState = ref<'idle' | 'loading' | 'ready' | 'empty' | 'error'>('idle')
const date = ref<string | null>(null)
const home = ref<DigestDoc | null>(null)
const sources = ref<Partial<Record<DigestSource, DigestDoc>>>({})

type ExtraTab = 'map' | 'venues' | 'grants' | 'analysis'
type Tab = DigestSource | ExtraTab
const EXTRA_TABS: ExtraTab[] = ['map', 'venues', 'grants', 'analysis']
const activeTab = ref<Tab>('home')

/** Literature tab theme filter — ported from the claude.ai artifact's
 *  `#litf` buttons (semantic/retrieval/eval/narrative/sports/agents/
 *  expertise + "all"), which filtered the paper list by the item's
 *  `theme` field. */
const LIT_THEME_LABELS: Record<import('@/composables/useDigests').LitTheme, { ja: string; en: string }> = {
  semantic: { ja: '意味計算・知識ベース', en: 'Semantic computing & knowledge bases' },
  retrieval: { ja: '検索・RAG・埋め込み', en: 'Retrieval, RAG & embeddings' },
  eval: { ja: 'LLMの評価', en: 'LLM evaluation' },
  narrative: { ja: '物語・クリエイティブ', en: 'Narrative & creative AI' },
  sports: { ja: 'スポーツ・持久系', en: 'Sports & endurance' },
  agents: { ja: 'エージェント・仕様駆動開発', en: 'Agents & spec-driven software' },
  expertise: { ja: '専門家の判断の計算', en: 'Computing expert judgment' },
}
function litThemeLabel(k: string): string {
  const t = LIT_THEME_LABELS[k as keyof typeof LIT_THEME_LABELS]
  return t ? (lang.value === 'en' ? t.en : t.ja) : k
}
const litThemeFilter = ref<string>('all')
const litThemesPresent = computed(() => {
  const items = sources.value.lit?.items || []
  return [...new Set(items.map((i) => i.theme).filter((t): t is NonNullable<typeof t> => !!t))]
})
const litFilteredItems = computed(() => {
  const items = sources.value.lit?.items || []
  if (litThemeFilter.value === 'all') return items
  return items.filter((i) => i.theme === litThemeFilter.value)
})
const tabs = computed(() => ['home', ...SOURCE_ORDER, ...EXTRA_TABS] as Tab[])
const isDigestTab = computed(
  () => activeTab.value === 'home' || (SOURCE_ORDER as readonly string[]).includes(activeTab.value),
)

// ---- Deep-linkable URLs: one path per tab (e.g. /hn, /venue), plus
// ?date=today or ?date=YYYYMMDD for the date-scoped (digest) tabs. The
// route is the source of truth on load/navigation; activeTab/date changes
// are mirrored back into it so the address bar always matches the screen.
const TAB_PATH: Record<Tab, string> = {
  home: '/home',
  hn: '/hn',
  hf: '/hf',
  people: '/people',
  startup: '/startup',
  lit: '/lit',
  venues: '/venue',
  grants: '/grant',
  map: '/map',
  analysis: '/analysis',
}
const PATH_TAB: Partial<Record<string, Tab>> = Object.fromEntries(
  Object.entries(TAB_PATH).map(([tab, path]) => [path, tab as Tab]),
)
function parseDateParam(q: unknown): string | null {
  if (typeof q !== 'string') return null
  if (q === 'today') return todayJst()
  const compact = /^(\d{4})(\d{2})(\d{2})$/.exec(q)
  if (compact) return `${compact[1]}-${compact[2]}-${compact[3]}`
  if (/^\d{4}-\d{2}-\d{2}$/.test(q)) return q
  return null
}

const TAB_LABEL: Record<Tab, string> = {
  home: 'Home',
  hn: 'Hacker News',
  hf: 'Hugging Face Hub',
  people: 'People',
  startup: 'Startups',
  lit: 'Literature',
  map: 'Map',
  venues: 'Venue',
  grants: 'Grant',
  analysis: 'Analysis',
}

const SOURCE_META: Partial<Record<DigestSource, { ja: string; en: string }>> = {
  hn: { ja: 'Hacker News フロントページの日本語ダイジェスト', en: 'Digest of the Hacker News front page' },
  hf: { ja: 'Hugging Face Hub の急上昇と Daily Papers', en: 'Trending on the Hugging Face Hub, plus Daily Papers' },
  people: {
    ja: 'AIの重要人物の発信（X・Medium・Substack・ブログ・arXiv）',
    en: 'Posts from key people in AI (X, Medium, Substack, blogs, arXiv)',
  },
  startup: {
    ja: 'シリコンバレーのスタートアップが取り組むドメインと解決策',
    en: 'The domains and solutions Silicon Valley startups are working on',
  },
  lit: {
    ja: 'AIx の研究テーマに関連する新しい論文・研究成果',
    en: 'New papers and results related to AIx research themes',
  },
}

const EXTRA_TITLE: Record<ExtraTab, { ja: string; en: string }> = {
  venues: { ja: '投稿先と締切', en: 'Venues & important dates' },
  grants: { ja: '研究助成', en: 'Research grants' },
  map: { ja: '地図', en: 'Map' },
  analysis: { ja: '分析', en: 'Analysis' },
}
const EXTRA_META: Record<'venues' | 'grants', { ja: string; en: string }> = {
  venues: {
    ja: 'AIx の投稿先候補。締切・費用・指標は一次資料で確認したものだけを載せています。',
    en: 'Candidate venues for AIx. Only dates, fees and metrics confirmed on primary sources are listed.',
  },
  grants: {
    ja: '締切・金額・応募資格は公式の募集要項で確認したものだけを載せています。',
    en: 'Only deadlines, amounts and eligibility confirmed in the official call are listed.',
  },
}

async function loadFeed(forDate?: string) {
  feedState.value = 'loading'
  try {
    const target = forDate ?? (await findLatestAvailableDate(todayJst()))
    if (!target) {
      date.value = null
      home.value = null
      sources.value = {}
      feedState.value = 'empty'
      return
    }
    date.value = target
    const [homeDoc, ...rest] = await Promise.all([
      fetchDigest('home', target),
      ...SOURCE_ORDER.map((s) => fetchDigest(s, target)),
    ])
    home.value = homeDoc
    sources.value = Object.fromEntries(SOURCE_ORDER.map((s, i) => [s, rest[i]]).filter(([, d]) => d))
    feedState.value = 'ready'
  } catch (e) {
    console.error('[home-feed]', e)
    feedState.value = 'error'
  }
}

// ---- Venue / Grant / Map: not date-keyed, loaded once (not gated on a
// selected day the way the digests above are). ---------------------------

const venuesDoc = ref<VenuesDoc | null>(null)
const grantsDoc = ref<GrantsDoc | null>(null)
const geo = ref<Record<string, GeoEntity>>({})
const venuesInternal = ref<VenuesInternalDoc>({})
const grantsInternal = ref<GrantsInternalDoc>({})
const vgmLoaded = ref(false)

/** Normalizes a field that's supposed to be an array but, for some stored
 *  documents (an older import, a manual edit in the Firestore console),
 *  came back as a Firestore map (plain object) instead — `.flatMap()` and
 *  friends throw on that and used to take the whole Venue/Grant tab down
 *  with them. Accept either shape and always hand back a real array. */
function toArr<T>(x: T[] | Record<string, T> | null | undefined): T[] {
  if (Array.isArray(x)) return x
  if (x && typeof x === 'object') return Object.values(x)
  return []
}

async function loadVenuesGrantsMap() {
  if (vgmLoaded.value) return
  vgmLoaded.value = true
  try {
    const [v, g, ge] = await Promise.all([fetchVenues(), fetchGrants(), fetchGeo()])
    venuesDoc.value = v ? { ...v, venues: toArr(v.venues) } : v
    grantsDoc.value = g ? { ...g, grants: toArr(g.grants) } : g
    geo.value = ge
  } catch (e) {
    console.error('[venues-grants-map]', e)
  }
  // Separate try/catch: this one is expected to come back empty/denied for
  // most viewers (non-AIx-members) — that's normal, not an error to log
  // loudly alongside the public fetch above.
  try {
    venuesInternal.value = (await fetchVenuesInternal()) ?? {}
  } catch {
    venuesInternal.value = {}
  }
  try {
    grantsInternal.value = (await fetchGrantsInternal()) ?? {}
  } catch {
    grantsInternal.value = {}
  }
}

// ---- Analysis / Trend: a period-level view (word cloud + overview text +
// map) aggregated across many days, rather than one day's feed. Reuses the
// 'home' digest's own keywords (already a cross-source synthesis) for each
// day in the chosen window. The map shown alongside it is today's
// venues/grants/map snapshot (not date-scoped — that data isn't stored
// per-day), noted as such in the UI.
type TrendPeriod = 'nov' | 'month' | '2w' | 'lastweek' | 'all'
const TREND_PERIODS: { key: TrendPeriod; ja: string; en: string }[] = [
  { key: 'nov', ja: '11月', en: 'November' },
  { key: 'month', ja: '直近1ヶ月', en: 'Past 30 days' },
  { key: '2w', ja: '直近2週間', en: 'Last 2 weeks' },
  { key: 'lastweek', ja: '先週', en: 'Last week' },
  { key: 'all', ja: 'すべて（再生）', en: 'All time (play)' },
]
const trendPeriod = ref<TrendPeriod>('month')
function trendRangeFor(period: TrendPeriod, today = todayJst()): [string, string] {
  if (period === 'nov') {
    const y = today.slice(0, 4)
    const novStart = `${y}-11-01`
    const novEnd = `${y}-11-30`
    return [novStart, novEnd < today ? novEnd : today]
  }
  if (period === '2w') return [shiftDate(today, -13), today]
  if (period === 'lastweek') return [shiftDate(today, -13), shiftDate(today, -7)]
  return [shiftDate(today, -29), today] // 'month' and the default window used while playing 'all'
}
function dateRangeList(start: string, end: string): string[] {
  const out: string[] = []
  let d = start
  for (let i = 0; i < 400 && d <= end; i++) {
    out.push(d)
    d = shiftDate(d, 1)
  }
  return out
}
const trendLoading = ref(false)
const trendDays = ref<DigestDoc[]>([])
async function loadTrend() {
  const [start, end] = trendRangeFor(trendPeriod.value === 'all' ? 'month' : trendPeriod.value)
  trendLoading.value = true
  try {
    const days = dateRangeList(start, end)
    const docs = await Promise.all(days.map((d) => fetchDigest('home', d)))
    trendDays.value = docs.filter((d): d is DigestDoc => !!d)
  } finally {
    trendLoading.value = false
  }
}
/** A keyword entry should be a plain string (current crawler format), but
 *  some older/migrated digests still store the pre-v1 `{w, n}` shape —
 *  calling `.toLowerCase()` straight on one of those throws and silently
 *  kills the word-cloud watcher for every tab. Accept either. */
function kwText(k: unknown): string {
  if (typeof k === 'string') return k
  if (k && typeof k === 'object' && 'w' in (k as Record<string, unknown>)) {
    return String((k as { w: unknown }).w)
  }
  return String(k ?? '')
}
function kwCount(k: unknown): number {
  if (k && typeof k === 'object' && 'n' in (k as Record<string, unknown>)) {
    return Number((k as { n: unknown }).n) || 1
  }
  return 1
}
function trendWords(): { w: string; n: number }[] {
  const m = new Map<string, { w: string; n: number }>()
  for (const doc of trendDays.value) {
    const kw = (lang.value === 'en' ? doc.keywords_en : doc.keywords) ?? []
    for (const raw of kw) {
      const w = kwText(raw)
      if (!w) continue
      const key = w.toLowerCase()
      const e = m.get(key) ?? { w, n: 0 }
      e.n += kwCount(raw)
      m.set(key, e)
    }
  }
  return [...m.values()].sort((a, b) => b.n - a.n).slice(0, 80)
}
const trendOverview = computed(() => {
  if (!trendDays.value.length) {
    return lang.value === 'en' ? 'No digests found for this period.' : 'この期間のダイジェストが見つかりませんでした。'
  }
  const words = trendWords()
    .slice(0, 8)
    .map((w) => w.w)
    .join(lang.value === 'en' ? ', ' : '、')
  return lang.value === 'en'
    ? `${trendDays.value.length} days aggregated. Top keywords: ${words}.`
    : `${trendDays.value.length}日分を集計。上位キーワード：${words}。`
})

// ---- Playback ("すべて" + ▶ Play): slides a rolling window through every
// available month from the earliest digest found (bounded backward scan)
// up to today, redrawing the trend word cloud at each step like a
// time-lapse.
const trendPlaying = ref(false)
const trendPlayMonth = ref('')
const trendEarliestMonth = ref<string | null>(null)
let trendPlayTimer: ReturnType<typeof setInterval> | null = null
async function findEarliestMonth(): Promise<string> {
  if (trendEarliestMonth.value) return trendEarliestMonth.value
  let lastKnownGood = todayJst()
  let d = todayJst()
  for (let i = 0; i < 365; i++) {
    const probe = shiftDate(todayJst(), -i * 7) // probe weekly to bound the scan
    if (await dayHasData(probe)) {
      lastKnownGood = probe
      d = probe
    } else if (i > 4) {
      break // several empty weeks in a row: treat the last good one as the start
    }
  }
  trendEarliestMonth.value = d.slice(0, 7)
  return lastKnownGood.slice(0, 7)
}
function monthRange(month: string): [string, string] {
  const [y, m] = month.split('-').map(Number)
  const end = new Date(Date.UTC(y, m, 0)).getUTCDate()
  return [`${month}-01`, `${month}-${String(end).padStart(2, '0')}`]
}
function nextMonth(month: string): string {
  const [y, m] = month.split('-').map(Number)
  const d = new Date(Date.UTC(y, m, 1))
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`
}
async function loadTrendMonth(month: string) {
  const [start, end] = monthRange(month)
  trendLoading.value = true
  try {
    const days = dateRangeList(start, end < todayJst() ? end : todayJst())
    const docs = await Promise.all(days.map((d) => fetchDigest('home', d)))
    trendDays.value = docs.filter((d): d is DigestDoc => !!d)
  } finally {
    trendLoading.value = false
  }
}
async function trendTogglePlay() {
  if (trendPlaying.value) {
    trendPlaying.value = false
    if (trendPlayTimer) clearInterval(trendPlayTimer)
    trendPlayTimer = null
    return
  }
  const earliest = await findEarliestMonth()
  trendPlayMonth.value = earliest
  trendPlaying.value = true
  await loadTrendMonth(trendPlayMonth.value)
  trendPlayTimer = setInterval(() => {
    const nxt = nextMonth(trendPlayMonth.value)
    if (nxt > todayJst().slice(0, 7)) {
      trendPlaying.value = false
      if (trendPlayTimer) clearInterval(trendPlayTimer)
      trendPlayTimer = null
      return
    }
    trendPlayMonth.value = nxt
    void loadTrendMonth(nxt)
  }, 1500)
}
watch(trendPeriod, (p) => {
  if (p !== 'all' && trendPlaying.value) void trendTogglePlay() // stop playback when leaving "all"
  if (p !== 'all') void loadTrend()
})
watch(
  () => activeTab.value,
  (t) => {
    if (t === 'analysis' && !trendDays.value.length && !trendLoading.value) void loadTrend()
  },
)

/** AIx-internal judgment on a grant (application status, who's involved) —
 *  same gating as Venue's note/submitters: only rendered when
 *  isAixMember is true (see firestore.rules config/grants_internal), and
 *  the public grantFit()/fit field is deprecated in favor of this. */
function grantInternalStatus(g: Grant): string | undefined {
  if (!g.id) return undefined
  const entry = grantsInternal.value[g.id]
  return (lang.value === 'en' ? entry?.status_en : entry?.status) || entry?.status
}
function grantInternalNote(g: Grant): string | undefined {
  if (!g.id) return undefined
  const entry = grantsInternal.value[g.id]
  return (lang.value === 'en' ? entry?.note_en : entry?.note) || entry?.note
}
function grantParticipants(g: Grant): string | undefined {
  return g.id ? grantsInternal.value[g.id]?.participants : undefined
}
function grantCheckNote(g: Grant): string {
  return (lang.value === 'en' ? g.checkNote_en : g.checkNote) || g.checkNote || g.checkNote_en || ''
}

/** Per-user star + admin-only target toggle for one venue. Both act on
 *  venue.id, so older imported entries without one simply can't be
 *  starred/targeted yet (no id to key on) — their cards hide those
 *  controls rather than risk writing to the wrong key. */
const starredVenueIds = computed(() => new Set(profile.value?.starredVenueIds ?? []))
function isVenueStarred(v: Venue): boolean {
  return !!v.id && starredVenueIds.value.has(v.id)
}
async function toggleVenueStar(v: Venue) {
  if (!v.id) return
  await toggleStarredVenue(v.id, !isVenueStarred(v))
}
/** Per-user star on a digest article (HN/Hugging Face/etc.) — same idea
 *  as the venue star above, but keyed by the item's url (its only stable
 *  id) via the generalized starredItems list (see useAuth.ts). The
 *  'target' half of that same mark is only ever set from the header's
 *  combined list (App.vue), not from the item card itself, to keep the
 *  card's own UI to a single star button, same as a venue card. */
const itemMarks = computed(() => {
  const m = new Map<string, 'star' | 'target' | 'both'>()
  for (const it of profile.value?.starredItems ?? []) m.set(it.id, it.kind)
  return m
})
function isItemStarred(url?: string): boolean {
  return !!url && (itemMarks.value.get(url) === 'star' || itemMarks.value.get(url) === 'both')
}
async function toggleItemStar(item: DigestItem, source: DigestSource) {
  if (!item.url) return
  await toggleItemMark(
    { id: item.url, source, title: item.title || item.title_en || '', title_en: item.title_en, url: item.url },
    'star',
  )
}
function venueTarget(v: Venue): boolean {
  return !!v.id && venuesInternal.value[v.id]?.target === true
}
async function toggleVenueTarget(v: Venue) {
  if (!v.id || !isAdmin.value) return
  const next = !venueTarget(v)
  await setVenueInternal(v.id, { target: next })
  venuesInternal.value = { ...venuesInternal.value, [v.id]: { ...venuesInternal.value[v.id], target: next } }
}
function venueNote(v: Venue): string | undefined {
  return v.id ? venuesInternal.value[v.id]?.note : undefined
}
function venueSubmitters(v: Venue): string | undefined {
  return v.id ? venuesInternal.value[v.id]?.submitters : undefined
}

watch(
  () => profile.value?.approved,
  (approved) => {
    if (approved) {
      void loadFeed(parseDateParam(route.query.date) ?? undefined)
      void loadVenuesGrantsMap()
    }
  },
  { immediate: true },
)

/** Day-stepping for the date heading's ‹› arrows (digest tabs only). */
function stepDay(n: number) {
  if (!isDigestTab.value || !date.value) return
  const d = shiftDate(date.value, n)
  if (d > todayJst()) return
  void loadFeed(d)
}
const canStepDayForward = computed(() => !!date.value && shiftDate(date.value, 1) <= todayJst())

// ---- Text-to-speech (read-aloud): builds the plain-text "segments" the
// headphone buttons queue into the Web Speech API via useTts.ts. Each
// segment is one unit "next section" can skip past. ----------------------

function textFromItems(items: { title?: string; title_en?: string; summary?: string; summary_en?: string }[] | undefined): string {
  if (!items?.length) return ''
  return items
    .map((it) => {
      const t = title(it)
      const s = summary(it)
      return s ? `${t}。${s}` : t
    })
    .join('。')
}
function homeCardsText(): string {
  return SOURCE_ORDER.map((s) => `${SOURCE_LABELS[s]}。${sources.value[s] ? overview(sources.value[s]) || '' : ''}`).join('。')
}
function digestItemsText(): string {
  return textFromItems(sources.value[activeTab.value as DigestSource]?.items)
}
function venueDeadlinesText(): string {
  return venueUpcoming.value.map((r) => `${r.venue.short || r.venue.name}。${dateLabel(r.date)}。${r.date.date}`).join('。')
}
function venueListText(): string {
  return venueList.value.map((v) => `${v.name}。${venueScope(v) || venueFit(v) || ''}`).join('。')
}
function grantDeadlinesText(): string {
  return grantUpcoming.value.map((r) => `${grantName(r.grant)}。${dateLabel(r.date)}。${r.date.date}`).join('。')
}
function grantListText(): string {
  return grantList.value.map((g) => `${grantName(g)}。${grantFit(g) || ''}`).join('。')
}
function mapCountriesText(): string {
  return mapCountries.value.map((c) => `${c.name}。${c.n}`).join('。')
}
function ttsPageChunks(): string[] {
  const head = [headTitle.value, metaLine.value, headOverview.value].filter(Boolean).join('。')
  const chunks: string[] = []
  if (head) chunks.push(head)
  if (activeTab.value === 'home') chunks.push(homeCardsText())
  else if (activeTab.value === 'venues') {
    chunks.push(venueDeadlinesText())
    chunks.push(venueListText())
  } else if (activeTab.value === 'grants') {
    chunks.push(grantDeadlinesText())
    chunks.push(grantListText())
  } else if (activeTab.value === 'map') chunks.push(mapCountriesText())
  else chunks.push(digestItemsText())
  return chunks.filter(Boolean)
}

/** The download icon beside each headphone: saves that scope's plain text
 *  (the same text the headphone would read) as a .txt file. */
function ttsDownload(nameHint: string, chunks: string[]) {
  const text = chunks
    .map((c) => c.trim())
    .filter(Boolean)
    .join('\n\n')
  if (!text) return
  const blob = new Blob([text], { type: 'text/plain;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = `aix-daily_${nameHint}_${today.value}.txt`
  document.body.appendChild(a)
  a.click()
  a.remove()
  URL.revokeObjectURL(url)
}
function saveTextFile(filename: string, data: string, mimeType: string) {
  const blob = new Blob([data], { type: mimeType })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  document.body.appendChild(a)
  a.click()
  a.remove()
  URL.revokeObjectURL(url)
}
/** Build a standalone SVG of the per-day word cloud from the rects actually
 *  drawn to wcCanvas — same approach as the old artifact's hxWcSvg(): the
 *  canvas render already decided every word's x/y/font-size/weight/color,
 *  so the export just re-emits those exact values as <text> elements
 *  instead of re-running (and possibly drifting from) the layout. */
function wcSvgString(): string {
  if (!wcSize.w || !wcRects.length) return ''
  const cv = wcCanvas.value
  const bg = (cv && getComputedStyle(cv).backgroundColor) || getComputedStyle(document.body).backgroundColor || '#fff'
  const ff = ((cv && getComputedStyle(cv).getPropertyValue('--f-display').trim()) || 'sans-serif').replace(/"/g, "'")
  const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
  const title = lang.value === 'en' ? 'Topic word cloud' : 'トピックのワードクラウド'
  const tx = wcRects
    .map(
      (r) =>
        `<text x="${r.x.toFixed(1)}" y="${(r.y + r.h / 2).toFixed(1)}" font-size="${r.fs}" font-weight="${r.fw}" fill="${r.fill}"${r.al < 1 ? ` fill-opacity="${r.al}"` : ''} dominant-baseline="middle">${esc(r.word)}</text>`,
    )
    .join('')
  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="${wcSize.w}" height="${wcSize.h}" viewBox="0 0 ${wcSize.w} ${wcSize.h}" font-family="${esc(ff)}"><title>${esc(title)}${wcSelected.value ? ' ' + esc(wcSelected.value) : ''}</title><rect width="${wcSize.w}" height="${wcSize.h}" fill="${esc(bg)}"/>${tx}</svg>`
}
function saveWcSvg() {
  const svg = wcSvgString()
  if (!svg) return
  saveTextFile(`aix-daily_${activeTab.value}_${today.value}_wordcloud.svg`, svg, 'image/svg+xml')
}
/** Download pulldown beside the page title: toggles a small menu offering
 *  the plain-text download plus (when a word cloud is on screen) its SVG
 *  — mirrors the old artifact's hxdl/#hxmenu ("Markdownで保存" header plus
 *  one image option per figure, "トピックのワードクラウド" among them). */
const dlMenuOpen = ref(false)
function toggleDlMenu() {
  dlMenuOpen.value = !dlMenuOpen.value
}
function closeDlMenu() {
  dlMenuOpen.value = false
}
function onDlDownloadText() {
  ttsDownload('page', ttsPageChunks())
  closeDlMenu()
}
function onDlDownloadWcSvg() {
  saveWcSvg()
  closeDlMenu()
}
function onDlKeydown(e: KeyboardEvent) {
  if (e.key === 'Escape' && dlMenuOpen.value) closeDlMenu()
}
onMounted(() => {
  document.addEventListener('click', closeDlMenu)
  document.addEventListener('keydown', onDlKeydown)
})
onUnmounted(() => {
  document.removeEventListener('click', closeDlMenu)
  document.removeEventListener('keydown', onDlKeydown)
})

function title(item: { title?: string; title_en?: string }): string {
  return (lang.value === 'en' ? item.title_en : item.title) || item.title || item.title_en || ''
}
function overview(doc: DigestDoc | null | undefined): string {
  if (!doc) return ''
  return (lang.value === 'en' ? doc.overview_en : doc.overview) || doc.overview || doc.overview_en || ''
}
function summary(item: { summary?: string; summary_en?: string }): string {
  return (lang.value === 'en' ? item.summary_en : item.summary) || item.summary || item.summary_en || ''
}
function extraAbout(d: { about?: string; about_en?: string } | null): string {
  if (!d) return ''
  return (lang.value === 'en' ? d.about_en : d.about) || d.about || d.about_en || ''
}

const WD_JA = ['日', '月', '火', '水', '木', '金', '土']
const WD_EN = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
const MON_EN = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

function fmtDateDisplay(d: string | null): string {
  if (!d) return ''
  const [y, m, dd] = d.split('-').map(Number)
  const w = new Date(Date.UTC(y, m - 1, dd)).getUTCDay()
  return lang.value === 'en' ? `${WD_EN[w]}, ${MON_EN[m - 1]} ${dd}, ${y}` : `${y}年${m}月${dd}日(${WD_JA[w]})`
}

/** The date used for "today" math on the Venue/Grant/Map tabs: the
 *  selected day if there is one, otherwise the real current date. */
const today = computed(() => date.value || todayJst())

const headTitle = computed(() => {
  if (isDigestTab.value) return fmtDateDisplay(date.value)
  const t = EXTRA_TITLE[activeTab.value as ExtraTab]
  return lang.value === 'en' ? t.en : t.ja
})
const metaLine = computed(() => {
  if (activeTab.value === 'home') {
    return lang.value === 'en' ? "The day's topics across all sources" : 'その日のトピックを情報源ごとに見渡す'
  }
  if (activeTab.value === 'map') return mapPeriodText.value
  if (activeTab.value === 'venues' || activeTab.value === 'grants') {
    const m = EXTRA_META[activeTab.value]
    return lang.value === 'en' ? m.en : m.ja
  }
  const meta = SOURCE_META[activeTab.value as DigestSource]
  if (!meta) return ''
  return lang.value === 'en' ? meta.en : meta.ja
})
const headOverview = computed(() => {
  if (activeTab.value === 'home') return overview(home.value)
  if (activeTab.value === 'venues') return extraAbout(venuesDoc.value)
  if (activeTab.value === 'grants') return extraAbout(grantsDoc.value)
  if (activeTab.value === 'map') return ''
  return overview(sources.value[activeTab.value as DigestSource])
})

const statsBoxLabel = computed(() => {
  if (activeTab.value === 'home') return 'この日の内訳'
  if (!isDigestTab.value) return '統計'
  return 'この日の件数'
})

const stats = computed<[string, number][]>(() => {
  if (activeTab.value === 'home') {
    return SOURCE_ORDER.map((s) => [SOURCE_LABELS[s], sources.value[s]?.items?.length ?? 0])
  }
  if (activeTab.value === 'venues') {
    const V = venuesDoc.value?.venues ?? []
    const within30 = V.flatMap((v) => v.dates || []).filter((d) => {
      const n = daysUntil(d.date, today.value)
      return n !== null && n >= 0 && n <= 30
    })
    return [
      [lang.value === 'en' ? 'Venues' : '掲載数', V.length],
      [lang.value === 'en' ? 'Dates within 30 days' : '30日以内の締切等', within30.length],
      [lang.value === 'en' ? 'Conferences' : '会議', V.filter((v) => v.type === 'conference').length],
      [lang.value === 'en' ? 'Journals' : 'ジャーナル', V.filter((v) => v.type === 'journal').length],
    ]
  }
  if (activeTab.value === 'grants') {
    const G = grantsDoc.value?.grants ?? []
    const openG = G.filter(grantOpen)
    const within30 = G.flatMap((g) => g.dates || []).filter((d) => {
      const n = daysUntil(d.date, today.value)
      return n !== null && n >= 0 && n <= 30
    })
    return [
      [lang.value === 'en' ? 'Grants' : '掲載数', G.length],
      [lang.value === 'en' ? 'Open' : '募集中', openG.length],
      [lang.value === 'en' ? 'Due within 30 days' : '30日以内の締切', within30.length],
    ]
  }
  if (activeTab.value === 'map') {
    const rows = mapRows.value
    const countries = new Set(rows.map((r) => r.isoN3).filter((k) => k !== '?'))
    const mentions = rows.reduce((a, r) => a + r.mentions.length, 0)
    return [
      [lang.value === 'en' ? 'Points' : '地点', rows.length],
      [lang.value === 'en' ? 'Countries' : '国・地域', countries.size],
      [lang.value === 'en' ? 'Mentions' : '言及', mentions],
      [lang.value === 'en' ? 'In database' : '登録済み', Object.keys(geo.value).length],
    ]
  }
  const doc = sources.value[activeTab.value as DigestSource]
  const kw = (lang.value === 'en' ? doc?.keywords_en : doc?.keywords) ?? []
  return [
    [lang.value === 'en' ? 'Items' : '件数', doc?.items?.length ?? 0],
    [lang.value === 'en' ? 'Keywords' : 'キーワード', kw.length],
  ]
})
const heroStats = computed(() => stats.value.slice(0, 2))
const statsNote = computed(() => {
  if (activeTab.value === 'home') return lang.value === 'en' ? 'Items collected this day' : 'この日に集めた項目の数'
  if (activeTab.value === 'venues') {
    const u = venuesDoc.value?.updatedAt
    return u ? (lang.value === 'en' ? `Updated ${u}` : `更新: ${u}`) : ''
  }
  if (activeTab.value === 'grants') {
    const u = grantsDoc.value?.updatedAt
    return u ? (lang.value === 'en' ? `Updated ${u}` : `更新: ${u}`) : ''
  }
  if (activeTab.value === 'map') return ''
  const doc = sources.value[activeTab.value as DigestSource]
  if (!doc?.updatedAt) return ''
  return lang.value === 'en' ? `Updated ${doc.updatedAt}` : `更新: ${doc.updatedAt}`
})

// ---- Venue tab -----------------------------------------------------------

function dateLabel(d: DateEntry): string {
  return (lang.value === 'en' ? d.label_en : d.label) || d.label || d.label_en || ''
}
function daysLeftText(n: number): string {
  if (n === 0) return lang.value === 'en' ? 'Today' : '今日'
  return lang.value === 'en' ? `${n} days` : `あと${n}日`
}
function venueAnchorId(v: Venue): string {
  return `venue-${v.id ?? (v.name || '').replace(/[^a-zA-Z0-9]+/g, '-')}`
}
/** Clicking a venue name in the "deadlines in the next 30 days" table
 *  jumps down to that venue's full card in "All venues" below. The card
 *  only exists in the DOM if the current filters happen to include it, so
 *  reset them first — a click should always land somewhere real, not
 *  silently do nothing because of an unrelated filter state. */
async function scrollToVenue(v: Venue) {
  venueResetFilters()
  await nextTick()
  document.getElementById(venueAnchorId(v))?.scrollIntoView({ behavior: 'smooth', block: 'center' })
}
function venueEdition(v: Venue): string {
  return (lang.value === 'en' ? v.edition_en : v.edition) || v.edition || v.edition_en || ''
}
function venueScope(v: Venue): string {
  return (lang.value === 'en' ? v.scope_en : v.scope) || v.scope || v.scope_en || ''
}
function venueFit(v: Venue): string {
  return (lang.value === 'en' ? v.fit_en : v.fit) || v.fit || v.fit_en || ''
}
function venueTopics(v: Venue): string {
  return (lang.value === 'en' ? v.topics_en : v.topics) || v.topics || v.topics_en || ''
}
function numAmount(s?: string): number {
  return parseFloat((s || '').replace(/[^0-9.]/g, '')) || 0
}
function venueFeeMax(v: Venue): string {
  const amounts = [v.fees?.apc?.amount, ...(v.fees?.registration || []).map((r) => r.amount)].filter(
    (x): x is string => !!x,
  )
  if (!amounts.length) return ''
  return [...amounts].sort((a, b) => numAmount(b) - numAmount(a))[0]
}
function venueOpenForSubmission(v: Venue): boolean {
  return (v.dates || []).some((d) => {
    const n = daysUntil(d.date, today.value)
    return n !== null && n >= 0
  })
}
function venueUpcomingAny(v: Venue): boolean {
  return venueOpenForSubmission(v)
}

interface VenueUpcomingRow {
  date: DateEntry
  venue: Venue
  left: number
}
const venueUpcoming = computed<VenueUpcomingRow[]>(() => {
  const rows: VenueUpcomingRow[] = []
  ;(venuesDoc.value?.venues ?? []).forEach((v) => {
    ;(v.dates || []).forEach((d) => {
      const n = daysUntil(d.date, today.value)
      if (n !== null && n >= 0 && n <= 30) rows.push({ date: d, venue: v, left: n })
    })
  })
  return rows.sort((a, b) => (a.date.date || '').localeCompare(b.date.date || ''))
})

// ---- Filters for the "deadlines in the next 30 days" table. The data
// only ever uses two date labels (see import-venues.mjs's source data):
// 投稿期限 (submission deadline) and 本番 (the event/conference date itself).
const venueUpcKind = ref<'all' | '投稿期限' | '本番'>('all')
const venueUpcType = ref<'all' | 'conference' | 'journal'>('all')
const venueUpcTargetOnly = ref(false)
const venueUpcStarredOnly = ref(false)
const venueUpcomingFiltered = computed(() =>
  venueUpcoming.value.filter((row) => {
    if (venueUpcKind.value !== 'all' && row.date.label !== venueUpcKind.value) return false
    if (venueUpcType.value !== 'all' && row.venue.type !== venueUpcType.value) return false
    if (venueUpcTargetOnly.value && !venueTarget(row.venue)) return false
    if (venueUpcStarredOnly.value && !isVenueStarred(row.venue)) return false
    return true
  }),
)
const venueUpcFilterCount = computed(
  () =>
    (venueUpcKind.value !== 'all' ? 1 : 0) +
    (venueUpcType.value !== 'all' ? 1 : 0) +
    (venueUpcTargetOnly.value ? 1 : 0) +
    (venueUpcStarredOnly.value ? 1 : 0),
)
function venueUpcResetFilters() {
  venueUpcKind.value = 'all'
  venueUpcType.value = 'all'
  venueUpcTargetOnly.value = false
  venueUpcStarredOnly.value = false
}

const venueStatus = ref<'open' | 'upcoming' | 'all'>('open')
const venueSort = ref<'deadline' | 'fee' | 'feeAsc' | 'name'>('deadline')
const venueDifficulty = ref<'all' | '入門' | '中程度' | '難関' | '最難関'>('all')
const venueStarredOnly = ref(false)
const venuePanelOpen = ref(false)
const venueQuery = ref('')
const venueCopyStatus = ref('')

/** Coarse difficulty bucket read out of the freeform difficulty.level
 *  text (it always starts with one of these words in the imported data —
 *  never guessed/invented for rows that don't say one). */
function venueDifficultyBucket(v: Venue): '入門' | '中程度' | '難関' | '最難関' | '' {
  const t = v.difficulty?.level || ''
  if (t.startsWith('最難関')) return '最難関'
  if (t.startsWith('難関')) return '難関'
  if (t.includes('中程度')) return '中程度'
  if (t.startsWith('入門')) return '入門'
  return ''
}

const venueDifficultyOptions = computed(() => {
  const V = venuesDoc.value?.venues ?? []
  const counts: Record<string, number> = {}
  V.forEach((v) => {
    const b = venueDifficultyBucket(v)
    if (b) counts[b] = (counts[b] || 0) + 1
  })
  return (['入門', '中程度', '難関', '最難関'] as const).filter((k) => counts[k]).map((k) => ({ key: k, count: counts[k] }))
})

function venueMatchesQuery(v: Venue, q: string): boolean {
  if (!q) return true
  const hay = [v.name, v.short, v.location, v.topics, v.description].filter(Boolean).join(' ').toLowerCase()
  return hay.includes(q)
}

const venueFilteredCount = computed(() => venuesDoc.value?.venues?.length ?? 0)

const venueList = computed(() => {
  const V = venuesDoc.value?.venues ?? []
  const q = venueQuery.value.trim().toLowerCase()
  const filtered = V.filter((v) => {
    if (venueStatus.value === 'open' && !venueOpenForSubmission(v)) return false
    if (venueStatus.value === 'upcoming' && !venueUpcomingAny(v)) return false
    if (venueDifficulty.value !== 'all' && venueDifficultyBucket(v) !== venueDifficulty.value) return false
    if (venueStarredOnly.value && !isVenueStarred(v)) return false
    if (!venueMatchesQuery(v, q)) return false
    return true
  })
  const nextD = (v: Venue) => {
    const ds = (v.dates || [])
      .map((d) => d.date)
      .filter((d): d is string => !!d && (daysUntil(d, today.value) ?? -1) >= 0)
      .sort()
    return ds[0] || '9999-99-99'
  }
  const feeMax = (v: Venue) =>
    Math.max(numAmount(v.fees?.apc?.amount), ...(v.fees?.registration || []).map((r) => numAmount(r.amount)), 0)
  const sorted = [...filtered]
  if (venueSort.value === 'deadline') sorted.sort((a, b) => nextD(a).localeCompare(nextD(b)))
  else if (venueSort.value === 'fee') sorted.sort((a, b) => feeMax(b) - feeMax(a))
  else if (venueSort.value === 'name')
    sorted.sort((a, b) => (a.short || a.name || '').localeCompare(b.short || b.name || '', 'ja'))
  else
    sorted.sort((a, b) => {
      const x = feeMax(a) || Infinity
      const y = feeMax(b) || Infinity
      return x === y ? 0 : x < y ? -1 : 1
    })
  return sorted
})

const venueFilterCount = computed(() => {
  let n = 0
  if (venueQuery.value.trim()) n += 1
  if (venueStatus.value !== 'open') n += 1
  if (venueDifficulty.value !== 'all') n += 1
  if (venueStarredOnly.value) n += 1
  return n
})

function venueResetFilters() {
  venueQuery.value = ''
  venueStatus.value = 'open'
  venueDifficulty.value = 'all'
  venueStarredOnly.value = false
  venueSort.value = 'deadline'
}

async function copyVenueList() {
  const lines = venueList.value.map((v, i) => {
    const d = v.dates?.[0]?.date
    return `${i + 1}. ${v.short || v.name}${v.location ? `（${v.location}）` : ''}${d ? ` — ${d}` : ''}${v.url ? ` ${v.url}` : ''}`
  })
  const text = `# AIx Daily — Venue\n\n${lines.join('\n')}\n`
  try {
    await navigator.clipboard.writeText(text)
    venueCopyStatus.value = lang.value === 'en' ? 'Copied.' : 'コピーしました。'
  } catch {
    venueCopyStatus.value = lang.value === 'en' ? 'Could not copy — select the text and copy manually.' : 'コピーできませんでした。手動で選択してコピーしてください。'
  }
  setTimeout(() => (venueCopyStatus.value = ''), 3000)
}

// ---- Grant tab -------------------------------------------------------------

function grantName(g: Grant): string {
  return (lang.value === 'en' ? g.name_en : g.name) || g.name || g.name_en || ''
}
function grantFunder(g: Grant): string {
  return (lang.value === 'en' ? g.funder_en : g.funder) || g.funder || g.funder_en || ''
}
function grantAmount(g: Grant): string {
  return (lang.value === 'en' ? g.amount_en : g.amount) || g.amount || g.amount_en || ''
}
function grantPeriod(g: Grant): string {
  return (lang.value === 'en' ? g.period_en : g.period) || g.period || g.period_en || ''
}
function grantEligibility(g: Grant): string {
  return (lang.value === 'en' ? g.eligibility_en : g.eligibility) || g.eligibility || g.eligibility_en || ''
}
function grantTopics(g: Grant): string {
  return (lang.value === 'en' ? g.topics_en : g.topics) || g.topics || g.topics_en || ''
}
function grantFit(g: Grant): string {
  return (lang.value === 'en' ? g.fit_en : g.fit) || g.fit || g.fit_en || ''
}
function grantOpen(g: Grant): boolean {
  return (g.dates || []).some((d) => {
    const n = daysUntil(d.date, today.value)
    return n !== null && n >= 0
  })
}

interface GrantUpcomingRow {
  date: DateEntry
  grant: Grant
  left: number
}
const grantUpcoming = computed<GrantUpcomingRow[]>(() => {
  const rows: GrantUpcomingRow[] = []
  ;(grantsDoc.value?.grants ?? []).forEach((g) => {
    ;(g.dates || []).forEach((d) => {
      const n = daysUntil(d.date, today.value)
      if (n !== null && n >= 0) rows.push({ date: d, grant: g, left: n })
    })
  })
  return rows.sort((a, b) => (a.date.date || '').localeCompare(b.date.date || ''))
})
const grantStatus = ref<'open' | 'all'>('open')
const grantList = computed(() => {
  const G = grantsDoc.value?.grants ?? []
  const filtered = grantStatus.value === 'open' ? G.filter(grantOpen) : G
  const nextD = (g: Grant) => {
    const ds = (g.dates || [])
      .map((d) => d.date)
      .filter((d): d is string => !!d && (daysUntil(d, today.value) ?? -1) >= 0)
      .sort()
    return ds[0] || '9999-99-99'
  }
  return [...filtered].sort((a, b) => nextD(a).localeCompare(nextD(b)))
})

// ---- Map tab ---------------------------------------------------------------

const MAP_TYPE_COLOR: Record<GeoType, string> = {
  place: '#0071c2',
  org: '#8a8a8a',
  person: '#a80a56',
  event: '#0e6f68',
}
const MAP_TYPE_LABEL: Record<GeoType, { ja: string; en: string }> = {
  place: { ja: '場所', en: 'Place' },
  org: { ja: '組織', en: 'Organization' },
  person: { ja: '人物', en: 'Person' },
  event: { ja: '出来事', en: 'Event' },
}
const mapTypeOptions: { v: GeoType; ja: string; en: string }[] = (['place', 'org', 'person', 'event'] as GeoType[]).map(
  (v) => ({ v, ja: MAP_TYPE_LABEL[v].ja, en: MAP_TYPE_LABEL[v].en }),
)
function mapTypeColor(t: string): string {
  return MAP_TYPE_COLOR[t as GeoType] || 'var(--accent)'
}
const mapSpanOptions: { v: '1' | '7' | '30' | 'all'; ja: string; en: string }[] = [
  { v: '1', ja: 'この日', en: 'This day' },
  { v: '7', ja: '7日', en: '7 days' },
  { v: '30', ja: '30日', en: '30 days' },
  { v: 'all', ja: '全期間', en: 'All time' },
]
const mapSpan = ref<'1' | '7' | '30' | 'all'>('7')
const mapType = ref<'all' | GeoType>('all')
const mapSelectedId = ref<string | null>(null)
const mapTip = ref<{ x: number; y: number; text: string } | null>(null)
const mapWrapEl = ref<HTMLElement | null>(null)
const mapSvgEl = ref<SVGSVGElement | null>(null)

function mapWindow(): [string, string] {
  // Anchored to the real calendar date (todayJst()), not `today.value` —
  // that ref follows whichever day the Home/digest feed is currently
  // browsing (route ?date=...), which has nothing to do with "how recent
  // is this geo mention". Using the browsed date made the map (and the
  // Analysis tab's embedded copy of it) go empty whenever someone had
  // stepped the digest feed to an older day and then switched tabs.
  const end = todayJst()
  // The Analysis tab has no period control of its own and its caption
  // explicitly tells the viewer this map is an unfiltered, all-time
  // snapshot — so make that true rather than silently applying the Map
  // tab's own `mapSpan` window underneath it.
  if (activeTab.value === 'analysis' || mapSpan.value === 'all') return ['0000-00-00', end]
  const span = Number(mapSpan.value)
  const endDate = new Date(`${end}T00:00:00Z`)
  endDate.setUTCDate(endDate.getUTCDate() - (span - 1))
  return [endDate.toISOString().slice(0, 10), end]
}

const mapPeriodText = computed(() => {
  const [a, b] = mapWindow()
  const span = a === '0000-00-00' ? (lang.value === 'en' ? 'all time' : '全期間') : `${a} ${lang.value === 'en' ? '–' : '〜'} ${b}`
  return lang.value === 'en'
    ? `Places, organizations and people from the digests, placed on the map with the reason for each location (${span})`
    : `記事に出てきた地名・組織・人物を、位置とその根拠付きで地図に整理（${span}）`
})

interface MapRow {
  id: string
  entity: GeoEntity
  mentions: { date?: string; src?: string }[]
  isoN3: string
  countryName: string
}
const mapRows = computed<MapRow[]>(() => {
  const [a, b] = mapWindow()
  const rows: MapRow[] = []
  Object.entries(geo.value).forEach(([id, g]) => {
    if (!g || typeof g.lat !== 'number' || typeof g.lon !== 'number') return
    if (mapType.value !== 'all' && g.type !== mapType.value) return
    const m = (g.mentions || []).filter((x) => x.date && x.date >= a && x.date <= b)
    if (!m.length) return
    rows.push({
      id,
      entity: g,
      mentions: m,
      isoN3: g.isoN3 || g.country || '?',
      countryName:
        (lang.value === 'en' ? g.countryName_en : g.countryName) || g.countryName || g.countryName_en || g.country || '?',
    })
  })
  return rows.sort((x, y) => y.mentions.length - x.mentions.length)
})

const mapCountries = computed(() => {
  const by: Record<string, { key: string; name: string; n: number; entityNames: string[] }> = {}
  mapRows.value.forEach((r) => {
    const k = r.isoN3
    const c = by[k] || (by[k] = { key: k, name: r.countryName, n: 0, entityNames: [] })
    c.n += r.mentions.length
    c.entityNames.push((lang.value === 'en' ? r.entity.name : r.entity.name_ja) || r.entity.name || r.entity.name_ja || '')
  })
  return Object.values(by).sort((a, b) => b.n - a.n)
})

const mapSelected = computed(() => {
  const row = mapSelectedId.value ? mapRows.value.find((r) => r.id === mapSelectedId.value) : null
  if (!row) return null
  return {
    name: (lang.value === 'en' ? row.entity.name : row.entity.name_ja) || row.entity.name || row.entity.name_ja || '',
    countryName: row.countryName,
    mentions: row.mentions,
  }
})

let mapLibsPromise: Promise<void> | null = null
let worldFeatures: { features: unknown[] } | null = null

function loadScriptOnce(src: string): Promise<void> {
  return new Promise((resolve, reject) => {
    if (document.querySelector(`script[src="${src}"]`)) {
      resolve()
      return
    }
    const s = document.createElement('script')
    s.src = src
    s.onload = () => resolve()
    s.onerror = () => reject(new Error(`failed to load ${src}`))
    document.head.appendChild(s)
  })
}

async function ensureMapLibs(): Promise<boolean> {
  if (!mapLibsPromise) {
    mapLibsPromise = (async () => {
      const w = window as unknown as { d3?: unknown; topojson?: { feature: (t: unknown, o: unknown) => { features: unknown[] } } }
      if (!w.d3) await loadScriptOnce('https://cdnjs.cloudflare.com/ajax/libs/d3/7.9.0/d3.min.js')
      if (!w.topojson) await loadScriptOnce('https://cdn.jsdelivr.net/npm/topojson-client@3.1.0/dist/topojson-client.min.js')
      const res = await fetch('/world-50m.json')
      if (!res.ok) throw new Error('world-50m.json fetch failed')
      const world = await res.json()
      const tj = (window as unknown as { topojson: { feature: (t: unknown, o: unknown) => { features: unknown[] } } }).topojson
      worldFeatures = tj.feature(world, world.objects.countries)
    })()
  }
  try {
    await mapLibsPromise
    return true
  } catch (e) {
    console.error('[map-libs]', e)
    return false
  }
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let currentZoom: any = null
// eslint-disable-next-line @typescript-eslint/no-explicit-any
let currentSvg: any = null

/** Also used by the Analysis tab's inline map (same ref names, same
 *  component — only one of the two mutually-exclusive tab templates is
 *  ever mounted at a time, so re-using mapWrapEl/mapSvgEl there is safe). */
function mapTabActive(): boolean {
  return activeTab.value === 'map' || activeTab.value === 'analysis'
}
async function drawMap() {
  if (!mapTabActive()) return
  const wrapEl = mapWrapEl.value
  const svgEl = mapSvgEl.value
  if (!wrapEl || !svgEl) return
  const ok = await ensureMapLibs()
  if (!ok || !mapSvgEl.value || !mapTabActive()) return
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const d3 = (window as any).d3
  const W = 960
  const H = wrapEl.clientWidth < 600 ? 420 : 460
  const svg = d3.select(svgEl).attr('viewBox', `0 0 ${W} ${H}`)
  svg.selectAll('*').remove()
  const proj = d3.geoNaturalEarth1().fitExtent(
    [
      [6, 6],
      [W - 6, H - 6],
    ],
    { type: 'Sphere' },
  )
  const path = d3.geoPath(proj)
  const g = svg.append('g')
  g.append('path').attr('d', path({ type: 'Sphere' })).attr('fill', 'var(--accent-soft)')
  const byCountry: Record<string, number> = {}
  mapRows.value.forEach((r) => {
    byCountry[r.isoN3] = (byCountry[r.isoN3] || 0) + r.mentions.length
  })
  const maxC = Math.max(1, ...Object.values(byCountry))
  const shade = d3.scaleLinear().domain([0, maxC]).range([0.08, 0.6])
  g.append('g')
    .selectAll('path')
    .data(worldFeatures?.features || [])
    .join('path')
    .attr('d', path)
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    .attr('fill', (f: any) => {
      const n = byCountry[String(f.id)] || 0
      return n ? d3.interpolateBlues(shade(n)) : 'var(--line)'
    })
    .attr('stroke', 'var(--bg)')
    .attr('stroke-width', 0.5)
  const rScale = d3
    .scaleSqrt()
    .domain([1, Math.max(1, ...mapRows.value.map((r) => r.mentions.length))])
    .range([3, 12])
  const pts = g
    .append('g')
    .selectAll('circle')
    .data(mapRows.value)
    .join('circle')
    .attr('cx', (r: MapRow) => proj([r.entity.lon, r.entity.lat])?.[0] ?? -999)
    .attr('cy', (r: MapRow) => proj([r.entity.lon, r.entity.lat])?.[1] ?? -999)
    .attr('r', (r: MapRow) => rScale(r.mentions.length))
    .style('fill', (r: MapRow) => mapTypeColor(r.entity.type || 'place'))
    .style('opacity', 0.85)
    .style('cursor', 'pointer')
    .on('mousemove', (ev: MouseEvent, r: MapRow) => {
      const rect = wrapEl.getBoundingClientRect()
      const name = (lang.value === 'en' ? r.entity.name : r.entity.name_ja) || r.entity.name || r.entity.name_ja || ''
      mapTip.value = { x: ev.clientX - rect.left, y: ev.clientY - rect.top, text: name }
    })
    .on('mouseleave', () => {
      mapTip.value = null
    })
    .on('click', (_ev: MouseEvent, r: MapRow) => {
      mapSelectedId.value = r.id
    })
  const zoom = d3
    .zoom()
    .scaleExtent([1, 16])
    .translateExtent([
      [0, 0],
      [W, H],
    ])
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    .on('zoom', (ev: any) => {
      g.attr('transform', ev.transform)
      pts.attr('r', (r: MapRow) => (rScale(r.mentions.length) * (1 + Math.log2(ev.transform.k) * 0.25)) / ev.transform.k)
    })
  svg.call(zoom)
  currentZoom = zoom
  currentSvg = svg
}

function mapZoom(factor: number) {
  if (!currentSvg || !currentZoom) return
  currentSvg.transition().duration(150).call(currentZoom.scaleBy, factor)
}
function mapZoomReset() {
  if (!currentSvg || !currentZoom) return
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  currentSvg.transition().duration(150).call(currentZoom.transform, (window as any).d3.zoomIdentity)
}

watch([activeTab, mapRows], () => {
  if (mapTabActive()) void nextTick().then(drawMap)
})

// ---- Calendar: only Home.vue drives day selection, but the calendar icon
// + popover themselves now live in the global masthead (App.vue). --------

onMounted(() => {
  hasCalendar.value = true
  setOnSelectDate((d) => void loadFeed(d))
  setOnGoHome(() => {
    activeTab.value = 'home'
    void loadFeed()
  })
  window.addEventListener('resize', drawWordCloud)
  window.addEventListener('resize', drawTrendCloud)
})
onUnmounted(() => {
  hasCalendar.value = false
  setOnSelectDate(null)
  setOnGoHome(null)
  window.removeEventListener('resize', drawWordCloud)
  window.removeEventListener('resize', drawTrendCloud)
  if (trendPlayTimer) clearInterval(trendPlayTimer)
})

watch(date, (d) => {
  if (d) ensureCalMonth(d)
})

// ---- URL sync: the route is the source of truth for which tab is open on
// load/navigation (back/forward, a pasted deep link); activeTab/date
// changes are mirrored back into the route so the address bar matches.
let suppressRouteSync = false
watch(
  () => route.path,
  (path) => {
    const tab = PATH_TAB[path]
    if (tab && tab !== activeTab.value) {
      suppressRouteSync = true
      activeTab.value = tab
      void nextTick().then(() => {
        suppressRouteSync = false
      })
    }
  },
  { immediate: true },
)
watch([activeTab, date], ([tab, d]) => {
  if (suppressRouteSync || forcePublic.value) return
  const path = TAB_PATH[tab] ?? '/home'
  const query = isDigestTab.value && d ? { date: d.replace(/-/g, '') } : {}
  if (route.path === path && JSON.stringify(route.query) === JSON.stringify(query)) return
  void router.replace({ path, query })
})

// ---- Word cloud (Home + each digest-source tab): a canvas rendering of
// that day's keywords, sized by frequency, spiral-placed around the
// center — ported from the claude.ai "AIx Daily" artifact's word cloud.
interface WcWord {
  w: string
  n: number
  /** Which source contributed the most to this word's count — ported from
   *  the artifact's wcWords(), which tracks e.by[source] per word and picks
   *  the top one; used to color-code words by source like the artifact
   *  does (col[wd.src]) instead of a plain alternating pattern. */
  src?: DigestSource
}
function wcWords(): WcWord[] {
  const m = new Map<string, { w: string; n: number; by: Partial<Record<DigestSource, number>> }>()
  const add = (source: DigestSource, doc: DigestDoc | null | undefined) => {
    const kw = (lang.value === 'en' ? doc?.keywords_en : doc?.keywords) ?? []
    for (const raw of kw) {
      const w = kwText(raw)
      if (!w) continue
      const key = w.toLowerCase()
      const e = m.get(key) ?? { w, n: 0, by: {} }
      const n = kwCount(raw)
      e.n += n
      e.by[source] = (e.by[source] ?? 0) + n
      m.set(key, e)
    }
  }
  if (activeTab.value === 'home') {
    SOURCE_ORDER.forEach((s) => add(s, sources.value[s]))
  } else if ((SOURCE_ORDER as readonly string[]).includes(activeTab.value)) {
    add(activeTab.value as DigestSource, sources.value[activeTab.value as DigestSource])
  }
  return [...m.values()]
    .map((e) => {
      const top = (Object.entries(e.by) as [DigestSource, number][]).sort((a, b) => b[1] - a[1])[0]
      return { w: e.w, n: e.n, src: top?.[0] }
    })
    .sort((a, b) => b.n - a.n)
    .slice(0, 80)
}
const wcCanvas = ref<HTMLCanvasElement | null>(null)
const trendWcCanvas = ref<HTMLCanvasElement | null>(null)
/** The word currently selected by a click on the per-day word cloud — ported
 *  from the claude.ai artifact's wcSel/showHits/clearHits behavior: picking
 *  a word dims the others and filters the article list below the cloud to
 *  items whose title/summary mention it. Only the per-day cloud (wcCanvas)
 *  is interactive, matching the old artifact (its Analysis/Trend cloud was
 *  not clickable either). */
const wcSelected = ref<string | null>(null)
/** Placed word rectangles from the most recent wcCanvas draw, in the same
 *  CSS-pixel space used to lay them out — used for click hit-testing. */
interface WcRect {
  x: number
  y: number
  w: number
  h: number
  word: string
  fs: number
  fw: number
  fill: string
  al: number
}
let wcRects: WcRect[] = []
/** W/H of the most recent wcCanvas draw (CSS pixels) — recorded so the
 *  SVG export can reuse the exact canvas it was computed for. */
let wcSize = { w: 0, h: 0 }
/** Shared canvas word-cloud renderer: sizes words by frequency and
 *  spiral-places them, using Vuetify's own theme colors. Used for both the
 *  per-day/per-source cloud (wcCanvas) and the Analysis/Trend cloud
 *  (trendWcCanvas). When `rectsOut` is given, each placed word's rect (in
 *  CSS-pixel coordinates) is pushed to it for later hit-testing, and
 *  `selected` dims every other word so the pick stands out. */
function renderWordCloud(
  cv: HTMLCanvasElement | null,
  words: WcWord[],
  emptyMsg: string,
  rectsOut?: WcRect[],
  selected?: string | null,
  sizeOut?: { w: number; h: number },
) {
  const parent = cv?.parentElement
  if (!cv || !parent) return
  const W = parent.clientWidth
  if (!W) return
  // Matches the artifact's drawWC() exactly: H=max(260,min(480,round(W*0.6))).
  const H = Math.max(260, Math.min(480, Math.round(W * 0.6)))
  const dpr = window.devicePixelRatio || 1
  cv.width = W * dpr
  cv.height = H * dpr
  cv.style.width = `${W}px`
  cv.style.height = `${H}px`
  if (sizeOut) {
    sizeOut.w = W
    sizeOut.h = H
  }
  const ctx = cv.getContext('2d')
  if (!ctx) return
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
  ctx.clearRect(0, 0, W, H)
  // Read our own theme tokens from the canvas's computed style, not
  // document.documentElement: --accent/--ink are declared on .page and
  // its descendants (see the <style> block below), not on <html>, so a
  // document.documentElement lookup silently misses them and falls back
  // to Vuetify's --v-theme-primary (the app's old magenta accent, #b11099
  // in main.ts) instead of the page's actual blue accent.
  const cvStyle = getComputedStyle(cv)
  const primary = cvStyle.getPropertyValue('--accent').trim() || '#0071c2'
  const onSurface = cvStyle.getPropertyValue('--ink').trim() || '#0a0a0a'
  const muted = cvStyle.getPropertyValue('--muted').trim() || '#8a8a8a'
  const display = cvStyle.getPropertyValue('--f-display').trim() || cvStyle.fontFamily
  // Per-source colors (see SOURCE_COLOR/--c-* in useDigests.ts/the .page
  // theme block below) — five distinct hues so hn/hf/people/startup/lit
  // are tellable apart in a mixed cloud (e.g. the Analysis/Trend tab),
  // not just the 3-way ink/accent/muted split this used to collapse to.
  const col: Partial<Record<DigestSource, string>> = {
    hn: cvStyle.getPropertyValue('--c-hn').trim() || onSurface,
    hf: cvStyle.getPropertyValue('--c-hf').trim() || muted,
    people: cvStyle.getPropertyValue('--c-people').trim() || primary,
    startup: cvStyle.getPropertyValue('--c-startup').trim() || primary,
    lit: cvStyle.getPropertyValue('--c-lit').trim() || primary,
  }
  if (!words.length) {
    ctx.globalAlpha = 0.6
    ctx.fillStyle = onSurface
    ctx.font = '13px sans-serif'
    ctx.fillText(emptyMsg, 12, 24)
    ctx.globalAlpha = 1
    return
  }
  const mx = words[0].n
  const mn = words[words.length - 1].n
  // Matches the artifact's drawWC(): maxF=max(22,min(56,W/9)), minF=12.
  const maxF = Math.max(22, Math.min(56, W / 9))
  const minF = 12
  type Laid = { x: number; y: number; w: number; h: number; word: string; fs: number; fw: number; fill: string; al: number }
  const laidOut: Laid[] = []
  ctx.textBaseline = 'middle'
  // Pass 1 — place every word with the spiral, at a fixed moderate
  // spread. The spiral's only job here is to avoid collisions; it is not
  // responsible for filling the box (that used to be tuned via a
  // word-count-dependent "spread" multiplier, which either clustered
  // everything in the center for a short list or left wide gaps for a
  // mid-size one — the box size and the content size are independent,
  // so no single spread constant gets both right).
  const spread = 1.3
  words.forEach((wd, i) => {
    const fs = Math.round(minF + (maxF - minF) * Math.sqrt(mx === mn ? 1 : (wd.n - mn) / (mx - mn)))
    ctx.font = `${fs > 24 ? 700 : 500} ${fs}px ${display}`
    const tw = ctx.measureText(wd.w).width
    const th = fs * 1.05
    for (let t = 0; t < 600; t += 0.08) {
      const r = 2.2 * t * spread
      const x = W / 2 + r * Math.cos(t) * 1.5 - tw / 2
      const y = H / 2 + r * Math.sin(t) - th / 2
      if (x < 4 || y < 4 || x + tw > W - 4 || y + th > H - 4) continue
      if (laidOut.some((o) => x < o.x + o.w + 4 && x + tw + 4 > o.x && y < o.y + o.h + 2 && y + th + 2 > o.y)) continue
      const alpha = selected && selected !== wd.w ? 0.25 : 1
      const fill = (wd.src && col[wd.src]) || (i % 3 === 0 ? primary : onSurface)
      laidOut.push({ x, y, w: tw, h: th, word: wd.w, fs, fw: fs > 24 ? 700 : 500, fill, al: alpha })
      break
    }
  })
  // Pass 2 — fit the actual placed bounding box to the canvas. Whatever
  // area pass 1 ended up using (a tight cluster for a short list, a
  // lopsided blob when one word's weight dwarfs the rest), rescale and
  // recenter it so the cloud always fills the available box instead of
  // floating in a sea of margin.
  if (laidOut.length) {
    const bx0 = Math.min(...laidOut.map((o) => o.x))
    const by0 = Math.min(...laidOut.map((o) => o.y))
    const bx1 = Math.max(...laidOut.map((o) => o.x + o.w))
    const by1 = Math.max(...laidOut.map((o) => o.y + o.h))
    const bw = Math.max(1, bx1 - bx0)
    const bh = Math.max(1, by1 - by0)
    const margin = 10
    const scale = Math.min(2.2, Math.max(1, Math.min((W - margin * 2) / bw, (H - margin * 2) / bh)))
    const ox = W / 2 - ((bx0 + bx1) / 2) * scale
    const oy = H / 2 - ((by0 + by1) / 2) * scale
    laidOut.forEach((o) => {
      const fs = Math.max(10, Math.round(o.fs * scale))
      const x = o.x * scale + ox
      const y = o.y * scale + oy
      const w = o.w * scale
      const h = o.h * scale
      ctx.font = `${o.fw} ${fs}px ${display}`
      ctx.globalAlpha = o.al
      ctx.fillStyle = o.fill
      ctx.fillText(o.word, x, y + h / 2)
      ctx.globalAlpha = 1
      rectsOut?.push({ x, y, w, h, word: o.word, fs, fw: o.fw, fill: o.fill, al: o.al })
    })
  }
}
function drawWordCloud() {
  wcRects = []
  renderWordCloud(
    wcCanvas.value,
    wcWords(),
    lang.value === 'en' ? 'No keywords for this day' : 'この日のキーワードはありません',
    wcRects,
    wcSelected.value,
    wcSize,
  )
}
function drawTrendCloud() {
  renderWordCloud(
    trendWcCanvas.value,
    trendWords(),
    lang.value === 'en' ? 'No keywords for this period' : 'この期間のキーワードはありません',
  )
}
watch([activeTab, date, lang, sources, home], () => {
  wcSelected.value = null
  void nextTick().then(drawWordCloud)
})
watch([trendDays, lang], () => {
  void nextTick().then(drawTrendCloud)
})
watch([activeTab, date], () => {
  litThemeFilter.value = 'all'
})

/** Click handling for the per-day word cloud: hit-test the click against
 *  the last-drawn word rects and toggle selection; a click elsewhere while
 *  a word is selected clears it (matches the old artifact's cv.onclick). */
function onWcCanvasClick(e: MouseEvent) {
  const cv = wcCanvas.value
  if (!cv) return
  const r = cv.getBoundingClientRect()
  const x = e.clientX - r.left
  const y = e.clientY - r.top
  const hit = wcRects.find((o) => x >= o.x && x <= o.x + o.w && y >= o.y && y <= o.y + o.h)
  if (hit) {
    wcSelected.value = wcSelected.value === hit.word ? null : hit.word
  } else if (wcSelected.value) {
    wcSelected.value = null
  }
  void nextTick().then(drawWordCloud)
}
function onWcKeydown(e: KeyboardEvent) {
  if (e.key === 'Escape' && wcSelected.value) {
    wcSelected.value = null
    void nextTick().then(drawWordCloud)
  }
}
onMounted(() => document.addEventListener('keydown', onWcKeydown))
onUnmounted(() => document.removeEventListener('keydown', onWcKeydown))

/** The items a selected word cloud word filters down to: the current tab's
 *  item set (aggregated across all sources on the "home" tab, or just the
 *  active source's items on a per-source tab) whose title or summary
 *  mentions the selected word, case-insensitively. */
interface WcHit extends DigestItem {
  __source: DigestSource
}
const wcHits = computed<WcHit[]>(() => {
  const w = wcSelected.value
  if (!w) return []
  const q = w.toLowerCase()
  const matches = (it: DigestItem) =>
    [it.title, it.title_en, it.summary, it.summary_en].some((s) => (s || '').toLowerCase().includes(q))
  const fromSource = (s: DigestSource): WcHit[] =>
    (sources.value[s]?.items || []).filter(matches).map((it) => ({ ...it, __source: s }))
  if (activeTab.value === 'home') return SOURCE_ORDER.flatMap(fromSource)
  if ((SOURCE_ORDER as readonly string[]).includes(activeTab.value)) return fromSource(activeTab.value as DigestSource)
  return []
})
function clearWcSelection() {
  wcSelected.value = null
  void nextTick().then(drawWordCloud)
}
</script>

<template>
  <!-- Signed in and approved: the actual daily feed. The masthead itself
       now lives in App.vue (the app's one global header); this page owns
       only the drawer (tabs + stats + calendar) and the content below it. -->
  <template v-if="!loading && profile?.approved && !forcePublic">
    <div class="tabsbar" :class="{ shrink: scrolled }">
      <div class="wrap">
        <nav class="tabs" role="tablist">
          <button
            v-for="t in tabs"
            :key="t"
            type="button"
            role="tab"
            :aria-selected="activeTab === t"
            @click="activeTab = t"
          >
            {{ TAB_LABEL[t] }}
          </button>
        </nav>
      </div>
    </div>

    <div class="wrap page" :class="{ 'tts-pad': ttsActive }">
      <main>
        <!-- Venue / Grant / Map: independent of the selected day's digest state -->
        <template v-if="!isDigestTab">
          <div class="dayhead">
            <div class="titlerow">
              <div class="tr-l">
                <h2>
                  {{ headTitle }}
                  <button
                    type="button"
                    class="tts"
                    :class="{ on: ttsKey === 'page' && !ttsPaused }"
                    :aria-pressed="ttsKey === 'page' && !ttsPaused"
                    :aria-label="lang === 'en' ? 'Read the whole page aloud' : 'ページ全体を読み上げ'"
                    :title="lang === 'en' ? 'Read the whole page aloud' : 'ページ全体を読み上げ'"
                    @click="ttsToggle('page', ttsPageChunks(), lang === 'en' ? 'Reading the whole page' : 'ページ全体を読み上げ中')"
                  >
                    <svg v-if="!(ttsKey === 'page' && !ttsPaused)" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 18v-6a9 9 0 0 1 18 0v6"/><path d="M21 19a2 2 0 0 1-2 2h-1a2 2 0 0 1-2-2v-3a2 2 0 0 1 2-2h3z"/><path d="M3 19a2 2 0 0 0 2 2h1a2 2 0 0 0 2-2v-3a2 2 0 0 0-2-2H3z"/></svg>
                    <svg v-else viewBox="0 0 24 24" fill="currentColor"><rect x="6" y="5" width="4" height="14" rx="1"/><rect x="14" y="5" width="4" height="14" rx="1"/></svg>
                  </button>
                  <button
                    type="button"
                    class="hxdl"
                    :aria-label="lang === 'en' ? 'Download as text' : 'テキストをダウンロード'"
                    :title="lang === 'en' ? 'Download as text' : 'テキストをダウンロード'"
                    @click="ttsDownload('page', ttsPageChunks())"
                  >
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3v11m0 0l-4-4m4 4l4-4M5 21h14"/></svg>
                  </button>
                </h2>
              </div>
              <div class="herostats">
                <div class="hs" :class="{ acc: i === 1 }" v-for="([l, n], i) in heroStats" :key="i">
                  <div class="hn">{{ n }}</div>
                  <div class="hl">{{ l }}</div>
                </div>
              </div>
            </div>
            <div class="meta-line">{{ metaLine }}</div>
            <p v-if="headOverview" class="overview">{{ headOverview }}</p>
          </div>

          <!-- Venue -->
          <template v-if="activeTab === 'venues'">
            <section v-if="!venuesDoc?.venues?.length">
              <h3>Venue</h3>
              <div class="empty">
                <b>{{ lang === 'en' ? 'No data yet.' : 'まだデータはありません。' }}</b><br />
                {{
                  lang === 'en'
                    ? 'Planned: candidate venues and their important dates (only those verified against primary sources).'
                    : '集める予定の内容: 投稿先候補と Important Dates（一次資料で確認したもののみ）。'
                }}
              </div>
            </section>
            <template v-else>
              <section>
                <h3>
                  <span>{{ lang === 'en' ? 'Deadlines in the next 30 days' : '直近1か月の締切・日程' }}</span>
                  <button
                    type="button"
                    class="tts"
                    :class="{ on: ttsKey === 'venue-deadlines' && !ttsPaused }"
                    :aria-pressed="ttsKey === 'venue-deadlines' && !ttsPaused"
                    :aria-label="lang === 'en' ? 'Read this section aloud' : 'このセクションを読み上げ'"
                    :title="lang === 'en' ? 'Read this section aloud' : 'このセクションを読み上げ'"
                    @click="ttsToggle('venue-deadlines', [venueDeadlinesText()], lang === 'en' ? 'Reading this section' : 'このセクションを読み上げ中')"
                  >
                    <svg v-if="!(ttsKey === 'venue-deadlines' && !ttsPaused)" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 18v-6a9 9 0 0 1 18 0v6"/><path d="M21 19a2 2 0 0 1-2 2h-1a2 2 0 0 1-2-2v-3a2 2 0 0 1 2-2h3z"/><path d="M3 19a2 2 0 0 0 2 2h1a2 2 0 0 0 2-2v-3a2 2 0 0 0-2-2H3z"/></svg>
                    <svg v-else viewBox="0 0 24 24" fill="currentColor"><rect x="6" y="5" width="4" height="14" rx="1"/><rect x="14" y="5" width="4" height="14" rx="1"/></svg>
                  </button>
                  <button
                    type="button"
                    class="hxdl"
                    :aria-label="lang === 'en' ? 'Download as text' : 'テキストをダウンロード'"
                    :title="lang === 'en' ? 'Download as text' : 'テキストをダウンロード'"
                    @click="ttsDownload('venue-deadlines', [venueDeadlinesText()])"
                  >
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3v11m0 0l-4-4m4 4l4-4M5 21h14"/></svg>
                  </button>
                </h3>
                <div class="fgrid venue-upc-filters">
                  <label class="fsel">
                    <span>{{ lang === 'en' ? 'Kind' : '日程の種類' }}</span>
                    <select v-model="venueUpcKind">
                      <option value="all">{{ lang === 'en' ? 'All' : 'すべて' }}</option>
                      <option value="投稿期限">{{ lang === 'en' ? 'Submission deadline' : '投稿期限' }}</option>
                      <option value="本番">{{ lang === 'en' ? 'Event date' : '本番' }}</option>
                    </select>
                  </label>
                  <label class="fsel">
                    <span>{{ lang === 'en' ? 'Type' : '種別' }}</span>
                    <select v-model="venueUpcType">
                      <option value="all">{{ lang === 'en' ? 'All' : 'すべて' }}</option>
                      <option value="journal">{{ lang === 'en' ? 'Journal' : 'ジャーナル' }}</option>
                      <option value="conference">{{ lang === 'en' ? 'Conference' : 'カンファレンス' }}</option>
                    </select>
                  </label>
                  <div class="fsel fsel-check">
                    <span>&nbsp;</span>
                    <label class="chk"><input type="checkbox" v-model="venueUpcTargetOnly" />{{ lang === 'en' ? 'Target only' : 'ターゲットのみ' }}</label>
                  </div>
                  <div class="fsel fsel-check">
                    <span>&nbsp;</span>
                    <label class="chk"><input type="checkbox" v-model="venueUpcStarredOnly" />{{ lang === 'en' ? 'Starred only' : 'スターのみ' }}</label>
                  </div>
                  <button v-if="venueUpcFilterCount" type="button" class="freset" @click="venueUpcResetFilters">{{ lang === 'en' ? 'Show all' : 'すべて表示' }}</button>
                </div>
                <div v-if="venueUpcomingFiltered.length" class="tbl">
                  <table>
                    <thead>
                      <tr>
                        <th>{{ lang === 'en' ? 'Date' : '日付' }}</th>
                        <th>{{ lang === 'en' ? 'Left' : '残り' }}</th>
                        <th>Venue</th>
                        <th>{{ lang === 'en' ? 'Item' : '内容' }}</th>
                        <th>{{ lang === 'en' ? 'Check' : '確認' }}</th>
                      </tr>
                    </thead>
                    <tbody>
                      <tr v-for="(row, i) in venueUpcomingFiltered" :key="i">
                        <td class="date">{{ row.date.date }}</td>
                        <td class="date"><b :class="{ soon: row.left <= 7 }">{{ daysLeftText(row.left) }}</b></td>
                        <td>
                          <button type="button" class="venuelink" @click="scrollToVenue(row.venue)">
                            <b>{{ row.venue.short || row.venue.name }}</b>
                          </button>
                        </td>
                        <td>{{ dateLabel(row.date) }}</td>
                        <td>
                          <a v-if="row.date.url" :href="row.date.url" target="_blank" rel="noopener">
                            <span class="st" :class="row.date.verified ? 'ok' : 'warn'">
                              {{ row.date.verified ? (lang === 'en' ? 'Primary source' : '一次資料') : (lang === 'en' ? 'Unverified' : '要確認') }}
                            </span>
                          </a>
                          <span v-else class="st warn">{{ lang === 'en' ? 'Unverified' : '要確認' }}</span>
                        </td>
                      </tr>
                    </tbody>
                  </table>
                </div>
                <div v-else class="empty">{{ venueUpcoming.length ? (lang === 'en' ? 'No deadlines match this filter.' : 'この条件に当てはまる日程はありません。') : (lang === 'en' ? 'Nothing in the next 30 days.' : '30日以内に該当する日程はありません。') }}</div>
              </section>

              <section>
                <h3>
                  <span>{{ lang === 'en' ? 'All venues' : '投稿先一覧' }}</span>
                  <button
                    type="button"
                    class="tts"
                    :class="{ on: ttsKey === 'venue-list' && !ttsPaused }"
                    :aria-pressed="ttsKey === 'venue-list' && !ttsPaused"
                    :aria-label="lang === 'en' ? 'Read this section aloud' : 'このセクションを読み上げ'"
                    :title="lang === 'en' ? 'Read this section aloud' : 'このセクションを読み上げ'"
                    @click="ttsToggle('venue-list', [venueListText()], lang === 'en' ? 'Reading this section' : 'このセクションを読み上げ中')"
                  >
                    <svg v-if="!(ttsKey === 'venue-list' && !ttsPaused)" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 18v-6a9 9 0 0 1 18 0v6"/><path d="M21 19a2 2 0 0 1-2 2h-1a2 2 0 0 1-2-2v-3a2 2 0 0 1 2-2h3z"/><path d="M3 19a2 2 0 0 0 2 2h1a2 2 0 0 0 2-2v-3a2 2 0 0 0-2-2H3z"/></svg>
                    <svg v-else viewBox="0 0 24 24" fill="currentColor"><rect x="6" y="5" width="4" height="14" rx="1"/><rect x="14" y="5" width="4" height="14" rx="1"/></svg>
                  </button>
                  <button
                    type="button"
                    class="hxdl"
                    :aria-label="lang === 'en' ? 'Download as text' : 'テキストをダウンロード'"
                    :title="lang === 'en' ? 'Download as text' : 'テキストをダウンロード'"
                    @click="ttsDownload('venue-list', [venueListText()])"
                  >
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3v11m0 0l-4-4m4 4l4-4M5 21h14"/></svg>
                  </button>
                </h3>
                <!-- Search / filter / sort panel (aix-search-filter-sort-panel pattern) -->
                <button
                  type="button"
                  class="fbtn"
                  :aria-expanded="venuePanelOpen"
                  :aria-label="lang === 'en' ? 'Search, filter and sort' : '検索・絞り込み・並べ替え'"
                  :title="lang === 'en' ? 'Search, filter and sort' : '検索・絞り込み・並べ替え'"
                  @click="venuePanelOpen = !venuePanelOpen"
                >
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="7"/><path d="m21 21-4.3-4.3"/></svg>
                  <i v-if="venueFilterCount" class="fdot">{{ venueFilterCount }}</i>
                </button>
                <div class="fband" :class="{ on: venuePanelOpen }">
                  <div v-if="venuePanelOpen" class="fpanel">
                    <form role="search" class="fsearch" @submit.prevent>
                      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="7"/><path d="m21 21-4.3-4.3"/></svg>
                      <input
                        v-model="venueQuery"
                        type="search"
                        :placeholder="lang === 'en' ? 'Search by name, location or topic' : '名前・開催地・分野で検索'"
                      />
                    </form>
                    <div class="fgrid">
                      <label class="fsel">
                        <span>{{ lang === 'en' ? 'Sort' : '並べ替え' }}</span>
                        <select v-model="venueSort">
                          <option value="deadline">{{ lang === 'en' ? 'Nearest deadline' : '締切が近い順' }}</option>
                          <option value="name">{{ lang === 'en' ? 'Name' : '名前順' }}</option>
                          <option value="fee">{{ lang === 'en' ? 'Highest cost' : '費用が高い順' }}</option>
                          <option value="feeAsc">{{ lang === 'en' ? 'Lowest cost' : '費用が安い順' }}</option>
                        </select>
                      </label>
                      <label class="fsel">
                        <span>{{ lang === 'en' ? 'Status' : '状態' }}</span>
                        <select v-model="venueStatus">
                          <option value="open">{{ lang === 'en' ? 'Open for submission' : '投稿締切前' }}</option>
                          <option value="upcoming">{{ lang === 'en' ? 'Upcoming' : '開催予定' }}</option>
                          <option value="all">{{ lang === 'en' ? 'All' : 'すべて' }}</option>
                        </select>
                      </label>
                      <label v-if="venueDifficultyOptions.length" class="fsel">
                        <span>{{ lang === 'en' ? 'Difficulty' : '難易度' }}</span>
                        <select v-model="venueDifficulty">
                          <option value="all">{{ lang === 'en' ? 'All' : 'すべて' }}</option>
                          <option v-for="o in venueDifficultyOptions" :key="o.key" :value="o.key">{{ o.key }}（{{ o.count }}）</option>
                        </select>
                      </label>
                      <div class="fsel fsel-check">
                        <span>&nbsp;</span>
                        <label class="chk"><input type="checkbox" v-model="venueStarredOnly" />{{ lang === 'en' ? 'Starred only' : 'スターのみ' }}</label>
                      </div>
                      <button type="button" class="freset" @click="venueResetFilters">{{ lang === 'en' ? 'Show all' : 'すべて表示' }}</button>
                    </div>
                    <p class="fnote">
                      {{ lang === 'en'
                        ? 'Deadlines are shown exactly as the source states them; no date is guessed where the source gives none.'
                        : '締切・日程は一次資料の記載どおりに表示しています。記載のない日付は推定していません。' }}
                    </p>
                  </div>
                  <div class="fstat">
                    <span class="fcond">
                      {{ venueFilterCount ? [venueQuery && `「${venueQuery}」`, venueStatus !== 'open' && (venueStatus === 'all' ? (lang === 'en' ? 'All' : 'すべて') : (lang === 'en' ? 'Upcoming' : '開催予定')), venueDifficulty !== 'all' && venueDifficulty, venueStarredOnly && (lang === 'en' ? 'Starred' : 'スター済み')].filter(Boolean).join(' · ') : (lang === 'en' ? 'Showing all' : 'すべてを表示中') }}
                    </span>
                    <span class="num">{{ venueList.length }} / {{ venueFilteredCount }}{{ lang === 'en' ? '' : '件' }}</span>
                    <button v-if="venueFilterCount" type="button" class="fclr" @click="venueResetFilters">{{ lang === 'en' ? 'Clear' : '解除' }}</button>
                    <button type="button" class="fcopy" :title="lang === 'en' ? 'Copy results' : '結果をコピー'" @click="copyVenueList">
                      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg>
                    </button>
                    <span v-if="venueCopyStatus" class="copied">{{ venueCopyStatus }}</span>
                  </div>
                </div>
                <div v-if="venueList.length" class="vgrid">
                  <div class="card vcard" :id="venueAnchorId(v)" v-for="v in venueList" :key="v.id ?? v.name">
                    <div class="vhead">
                      <span class="tag" :class="{ ai: v.type === 'conference' }">
                        {{ v.type === 'journal' ? (lang === 'en' ? 'Journal' : 'ジャーナル') : (lang === 'en' ? 'Conference' : '会議') }}
                      </span>
                      <a v-if="v.url" class="t" :href="v.url" target="_blank" rel="noopener">
                        {{ v.name }}<template v-if="v.short && v.short !== v.name"> ({{ v.short }})</template>
                      </a>
                      <span v-else class="t">{{ v.name }}</span>
                      <button
                        v-if="v.id"
                        type="button"
                        class="star"
                        :class="{ on: isVenueStarred(v) }"
                        :aria-pressed="isVenueStarred(v)"
                        :title="isVenueStarred(v) ? (lang === 'en' ? 'Unstar' : 'スターを外す') : (lang === 'en' ? 'Star' : 'スターする')"
                        @click="toggleVenueStar(v)"
                      >
                        <svg viewBox="0 0 24 24" :fill="isVenueStarred(v) ? 'currentColor' : 'none'" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 1 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z"/></svg>
                      </button>
                      <button
                        v-if="v.id && isAdmin"
                        type="button"
                        class="target"
                        :class="{ on: venueTarget(v) }"
                        :aria-pressed="venueTarget(v)"
                        :title="venueTarget(v) ? (lang === 'en' ? 'Unset as AIx target' : 'AIxのターゲットを外す') : (lang === 'en' ? 'Set as AIx target' : 'AIxのターゲットにする')"
                        @click="toggleVenueTarget(v)"
                      >
                        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/><circle cx="12" cy="12" r="1"/></svg>
                      </button>
                      <span v-else-if="venueTarget(v)" class="target-badge" :title="lang === 'en' ? 'AIx target' : 'AIxのターゲット'">
                        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/><circle cx="12" cy="12" r="1"/></svg>
                      </span>
                    </div>
                    <div v-if="venueEdition(v) || v.location" class="meta-line">
                      <template v-if="venueEdition(v)">{{ venueEdition(v) }}</template>
                      <template v-if="venueEdition(v) && v.location"> ・ </template>
                      <a v-if="v.location" :href="mapsUrl(v.location)" target="_blank" rel="noopener">{{ v.location }}</a>
                    </div>
                    <div v-if="v.dates?.length" class="vdates">
                      <span v-for="(d, j) in v.dates" :key="j" :class="{ past: (daysUntil(d.date, today) ?? 1) < 0 }">
                        {{ dateLabel(d) }} <b>{{ d.date }}</b>
                        <template v-if="(daysUntil(d.date, today) ?? -1) >= 0"> ({{ daysLeftText(daysUntil(d.date, today) ?? 0) }})</template>
                      </span>
                    </div>
                    <div v-if="v.submissionNote && v.submissionNote !== v.dates?.[0]?.date" class="s">
                      <b>{{ lang === 'en' ? 'Submission (as stated)' : '投稿期限（原文）' }}:</b> {{ v.submissionNote }}
                    </div>
                    <div v-if="venueFeeMax(v)" class="s"><b>{{ lang === 'en' ? 'Fee' : '費用' }}:</b> {{ venueFeeMax(v) }}</div>
                    <div v-if="venueTopics(v)" class="s"><b>{{ lang === 'en' ? 'Topics' : '分野' }}:</b> {{ venueTopics(v) }}</div>
                    <details v-if="venueScope(v) || v.difficulty?.level || v.core || v.scopus || isAixMember">
                      <summary>{{ lang === 'en' ? 'Scope, difficulty, metrics' : 'スコープ・難易度・指標' }}</summary>
                      <div v-if="venueScope(v)" class="s"><b>{{ lang === 'en' ? 'Scope' : 'スコープ概要' }}:</b> {{ venueScope(v) }}</div>
                      <div v-if="v.difficulty?.level" class="s">
                        <b>{{ lang === 'en' ? 'Difficulty' : '難易度' }}:</b> {{ lang === 'en' ? (v.difficulty.level_en || v.difficulty.level) : v.difficulty.level }}
                      </div>
                      <div v-if="v.core" class="s"><b>CORE:</b> {{ v.core }}<template v-if="v.h5index"> ・ h5-index {{ v.h5index }}</template></div>
                      <div v-if="v.scopus" class="s"><b>Scopus:</b> {{ v.scopus }}<template v-if="v.sjr && v.sjr !== '—'"> ・ SJR {{ v.sjr }}</template></div>
                      <div v-if="v.metricsSource" class="meta-line">{{ lang === 'en' ? 'Metrics source' : '指標の出典' }}: {{ v.metricsSource }}</div>
                      <template v-if="isAixMember && (venueNote(v) || venueSubmitters(v))">
                        <div v-if="venueNote(v)" class="s aixnote"><b>{{ lang === 'en' ? 'AIx judgment (members only)' : 'AIxの判断（メンバー限定）' }}:</b> {{ venueNote(v) }}</div>
                        <div v-if="venueSubmitters(v)" class="s aixnote"><b>{{ lang === 'en' ? 'Submitting' : '投稿(予定)者' }}:</b> {{ venueSubmitters(v) }}</div>
                      </template>
                    </details>
                    <div class="meta-line">{{ lang === 'en' ? 'Checked' : '確認日' }}: {{ v.checkedAt || '' }}</div>
                  </div>
                </div>
                <div v-else class="empty">{{ lang === 'en' ? 'No venues for this filter.' : 'この条件に当てはまる投稿先はありません。' }}</div>
              </section>
            </template>
          </template>

          <!-- Grant -->
          <template v-else-if="activeTab === 'grants'">
            <section v-if="!grantsDoc?.grants?.length">
              <h3>Grant</h3>
              <div class="empty">
                <b>{{ lang === 'en' ? 'No data yet.' : 'まだデータはありません。' }}</b><br />
                {{
                  lang === 'en'
                    ? 'Planned: research grant calls and deadlines (only those verified against the official call).'
                    : '集める予定の内容: 研究助成の公募と締切（公式の募集要項で確認したもののみ）。'
                }}
              </div>
            </section>
            <template v-else>
              <section>
                <h3>
                  <span>{{ lang === 'en' ? 'Upcoming deadlines' : '今後の締切' }}</span>
                  <button
                    type="button"
                    class="tts"
                    :class="{ on: ttsKey === 'grant-deadlines' && !ttsPaused }"
                    :aria-pressed="ttsKey === 'grant-deadlines' && !ttsPaused"
                    :aria-label="lang === 'en' ? 'Read this section aloud' : 'このセクションを読み上げ'"
                    :title="lang === 'en' ? 'Read this section aloud' : 'このセクションを読み上げ'"
                    @click="ttsToggle('grant-deadlines', [grantDeadlinesText()], lang === 'en' ? 'Reading this section' : 'このセクションを読み上げ中')"
                  >
                    <svg v-if="!(ttsKey === 'grant-deadlines' && !ttsPaused)" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 18v-6a9 9 0 0 1 18 0v6"/><path d="M21 19a2 2 0 0 1-2 2h-1a2 2 0 0 1-2-2v-3a2 2 0 0 1 2-2h3z"/><path d="M3 19a2 2 0 0 0 2 2h1a2 2 0 0 0 2-2v-3a2 2 0 0 0-2-2H3z"/></svg>
                    <svg v-else viewBox="0 0 24 24" fill="currentColor"><rect x="6" y="5" width="4" height="14" rx="1"/><rect x="14" y="5" width="4" height="14" rx="1"/></svg>
                  </button>
                  <button
                    type="button"
                    class="hxdl"
                    :aria-label="lang === 'en' ? 'Download as text' : 'テキストをダウンロード'"
                    :title="lang === 'en' ? 'Download as text' : 'テキストをダウンロード'"
                    @click="ttsDownload('grant-deadlines', [grantDeadlinesText()])"
                  >
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3v11m0 0l-4-4m4 4l4-4M5 21h14"/></svg>
                  </button>
                </h3>
                <div v-if="grantUpcoming.length" class="tbl">
                  <table>
                    <thead>
                      <tr>
                        <th>{{ lang === 'en' ? 'Date' : '日付' }}</th>
                        <th>{{ lang === 'en' ? 'Left' : '残り' }}</th>
                        <th>{{ lang === 'en' ? 'Grant' : '助成' }}</th>
                        <th>{{ lang === 'en' ? 'Item' : '内容' }}</th>
                        <th>{{ lang === 'en' ? 'Check' : '確認' }}</th>
                      </tr>
                    </thead>
                    <tbody>
                      <tr v-for="(row, i) in grantUpcoming" :key="i">
                        <td class="date">{{ row.date.date }}</td>
                        <td class="date"><b :class="{ soon: row.left <= 7 }">{{ daysLeftText(row.left) }}</b></td>
                        <td><b>{{ grantName(row.grant) }}</b><div class="meta-line">{{ grantFunder(row.grant) }}</div></td>
                        <td>{{ dateLabel(row.date) }}</td>
                        <td>
                          <a v-if="row.date.url" :href="row.date.url" target="_blank" rel="noopener">
                            <span class="st" :class="row.date.verified ? 'ok' : 'warn'">
                              {{ row.date.verified ? (lang === 'en' ? 'Primary source' : '一次資料') : (lang === 'en' ? 'Unverified' : '要確認') }}
                            </span>
                          </a>
                          <span v-else class="st warn">{{ lang === 'en' ? 'Unverified' : '要確認' }}</span>
                        </td>
                      </tr>
                    </tbody>
                  </table>
                </div>
                <div v-else class="empty">{{ lang === 'en' ? 'No upcoming deadlines.' : '今後の締切はありません。' }}</div>
              </section>

              <section>
                <h3>
                  <span>{{ lang === 'en' ? 'All grants' : '助成の一覧' }}</span>
                  <button
                    type="button"
                    class="tts"
                    :class="{ on: ttsKey === 'grant-list' && !ttsPaused }"
                    :aria-pressed="ttsKey === 'grant-list' && !ttsPaused"
                    :aria-label="lang === 'en' ? 'Read this section aloud' : 'このセクションを読み上げ'"
                    :title="lang === 'en' ? 'Read this section aloud' : 'このセクションを読み上げ'"
                    @click="ttsToggle('grant-list', [grantListText()], lang === 'en' ? 'Reading this section' : 'このセクションを読み上げ中')"
                  >
                    <svg v-if="!(ttsKey === 'grant-list' && !ttsPaused)" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 18v-6a9 9 0 0 1 18 0v6"/><path d="M21 19a2 2 0 0 1-2 2h-1a2 2 0 0 1-2-2v-3a2 2 0 0 1 2-2h3z"/><path d="M3 19a2 2 0 0 0 2 2h1a2 2 0 0 0 2-2v-3a2 2 0 0 0-2-2H3z"/></svg>
                    <svg v-else viewBox="0 0 24 24" fill="currentColor"><rect x="6" y="5" width="4" height="14" rx="1"/><rect x="14" y="5" width="4" height="14" rx="1"/></svg>
                  </button>
                  <button
                    type="button"
                    class="hxdl"
                    :aria-label="lang === 'en' ? 'Download as text' : 'テキストをダウンロード'"
                    :title="lang === 'en' ? 'Download as text' : 'テキストをダウンロード'"
                    @click="ttsDownload('grant-list', [grantListText()])"
                  >
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3v11m0 0l-4-4m4 4l4-4M5 21h14"/></svg>
                  </button>
                </h3>
                <div class="controls">
                  <button type="button" :aria-pressed="grantStatus === 'open'" @click="grantStatus = 'open'">{{ lang === 'en' ? 'Open' : '募集中' }}</button>
                  <button type="button" :aria-pressed="grantStatus === 'all'" @click="grantStatus = 'all'">{{ lang === 'en' ? 'All' : 'すべて' }}</button>
                </div>
                <div v-if="grantList.length" class="vgrid">
                  <div class="card vcard" v-for="(g, i) in grantList" :key="i">
                    <div class="vhead">
                      <span class="tag ai">{{ lang === 'en' ? 'Grant' : '研究助成' }}</span>
                      <a v-if="g.url" class="t" :href="g.url" target="_blank" rel="noopener">{{ grantName(g) }}</a>
                      <span v-else class="t">{{ grantName(g) }}</span>
                    </div>
                    <div class="meta-line">{{ grantFunder(g) }}</div>
                    <div v-if="grantAmount(g)" class="s"><b>{{ lang === 'en' ? 'Amount' : '金額' }}:</b> {{ grantAmount(g) }}</div>
                    <div v-if="grantPeriod(g)" class="s"><b>{{ lang === 'en' ? 'Period' : '期間' }}:</b> {{ grantPeriod(g) }}</div>
                    <div v-if="grantEligibility(g)" class="s"><b>{{ lang === 'en' ? 'Eligibility' : '応募資格' }}:</b> {{ grantEligibility(g) }}</div>
                    <div v-if="grantTopics(g)" class="s"><b>{{ lang === 'en' ? 'Topics' : '対象分野' }}:</b> {{ grantTopics(g) }}</div>
                    <div v-if="g.recurring" class="s"><b>{{ lang === 'en' ? 'Cycle' : '周期' }}:</b> {{ lang === 'en' ? 'Known to recur (e.g. annually)' : '定期的に実施されている（例：毎年）ことが確認済み' }}</div>
                    <div v-if="grantCheckNote(g)" class="fnote">{{ grantCheckNote(g) }}</div>
                    <template v-if="isAixMember">
                      <div v-if="grantInternalStatus(g)" class="disc"><b>{{ lang === 'en' ? 'Status' : '状況' }}:</b> {{ grantInternalStatus(g) }}</div>
                      <div v-if="grantInternalNote(g)" class="aixnote"><b>{{ lang === 'en' ? 'AIx notes' : 'AIxメモ' }}:</b> {{ grantInternalNote(g) }}</div>
                      <div v-if="grantParticipants(g)" class="s"><b>{{ lang === 'en' ? 'Participants' : '関係者' }}:</b> {{ grantParticipants(g) }}</div>
                    </template>
                    <div v-else-if="grantFit(g)" class="disc"><b>{{ lang === 'en' ? 'Fit for AIx' : 'AIx との相性' }}:</b> {{ grantFit(g) }}</div>
                    <div v-if="g.dates?.length" class="vdates">
                      <span v-for="(d, j) in g.dates" :key="j" :class="{ past: (daysUntil(d.date, today) ?? 1) < 0 }">
                        {{ dateLabel(d) }} <b>{{ d.date }}</b>
                      </span>
                    </div>
                    <div class="meta-line">{{ lang === 'en' ? 'Checked' : '確認日' }}: {{ g.checkedAt || '' }}</div>
                  </div>
                </div>
                <div v-else class="empty">{{ lang === 'en' ? 'No grants for this filter.' : 'この条件に当てはまる助成はありません。' }}</div>
              </section>
            </template>
          </template>

          <!-- Analysis -->
          <template v-else-if="activeTab === 'analysis'">
            <section class="analysis">
              <div class="controls">
                <span class="sortlbl">{{ lang === 'en' ? 'Trend period' : '期間' }}</span>
                <button
                  v-for="p in TREND_PERIODS"
                  :key="p.key"
                  type="button"
                  :aria-pressed="trendPeriod === p.key"
                  @click="trendPeriod = p.key"
                >
                  {{ lang === 'en' ? p.en : p.ja }}
                </button>
                <button
                  v-if="trendPeriod === 'all'"
                  type="button"
                  class="trend-play"
                  :aria-pressed="trendPlaying"
                  @click="trendTogglePlay"
                >
                  {{ trendPlaying ? (lang === 'en' ? '⏸ Pause' : '⏸ 一時停止') : (lang === 'en' ? '▶ Play' : '▶ 再生') }}
                </button>
                <span v-if="trendPeriod === 'all' && trendPlayMonth" class="trend-month">{{ trendPlayMonth }}</span>
              </div>

              <div class="wcbox">
                <canvas ref="trendWcCanvas" class="wccanvas"></canvas>
              </div>

              <h3 class="subhead">{{ lang === 'en' ? 'Map' : '地図' }}</h3>
              <div class="mapwrap" ref="mapWrapEl">
                <svg ref="mapSvgEl" role="img" :aria-label="lang === 'en' ? 'World map' : '世界地図'"></svg>
                <div class="mapbtns">
                  <button type="button" @click="mapZoom(1.4)" :aria-label="lang === 'en' ? 'Zoom in' : '拡大'">+</button>
                  <button type="button" @click="mapZoom(1 / 1.4)" :aria-label="lang === 'en' ? 'Zoom out' : '縮小'">−</button>
                  <button type="button" @click="mapZoomReset" :aria-label="lang === 'en' ? 'Reset view' : '全体表示'">⟲</button>
                </div>
                <div class="maptip" v-if="mapTip" :style="{ left: mapTip.x + 'px', top: mapTip.y + 'px' }">{{ mapTip.text }}</div>
              </div>
              <p class="muted small">
                {{
                  lang === 'en'
                    ? 'This map is a single all-time snapshot (not stored per day yet), so it is not filtered to the period above.'
                    : 'この地図は現状、日付ごとの蓄積がない全件スナップショットです。上で選んだ期間では絞り込んでいません。'
                }}
              </p>

              <p class="overview">{{ trendOverview }}</p>
              <p v-if="trendLoading" class="muted">{{ lang === 'en' ? 'Loading…' : '読み込み中…' }}</p>

              <p class="muted small">
                {{
                  lang === 'en'
                    ? 'More analysis views will be added here over time.'
                    : '今後、ここに分析の種類を追加していきます。'
                }}
              </p>
            </section>
          </template>

          <!-- Map -->
          <template v-else>
            <section>
              <div class="controls">
                <span class="sortlbl">{{ lang === 'en' ? 'Period' : '期間' }}</span>
                <button v-for="opt in mapSpanOptions" :key="opt.v" type="button" :aria-pressed="mapSpan === opt.v" @click="mapSpan = opt.v">
                  {{ lang === 'en' ? opt.en : opt.ja }}
                </button>
              </div>
              <div class="controls">
                <span class="sortlbl">{{ lang === 'en' ? 'Type' : '種類' }}</span>
                <button type="button" :aria-pressed="mapType === 'all'" @click="mapType = 'all'">{{ lang === 'en' ? 'All' : 'すべて' }}</button>
                <button v-for="t in mapTypeOptions" :key="t.v" type="button" :aria-pressed="mapType === t.v" @click="mapType = t.v">
                  {{ lang === 'en' ? t.en : t.ja }}
                </button>
              </div>
              <div class="mapwrap" ref="mapWrapEl">
                <svg ref="mapSvgEl" role="img" :aria-label="lang === 'en' ? 'World map' : '世界地図'"></svg>
                <div class="mapbtns">
                  <button type="button" @click="mapZoom(1.4)" :aria-label="lang === 'en' ? 'Zoom in' : '拡大'">+</button>
                  <button type="button" @click="mapZoom(1 / 1.4)" :aria-label="lang === 'en' ? 'Zoom out' : '縮小'">−</button>
                  <button type="button" @click="mapZoomReset" :aria-label="lang === 'en' ? 'Reset view' : '全体表示'">⟲</button>
                </div>
                <div class="maptip" v-if="mapTip" :style="{ left: mapTip.x + 'px', top: mapTip.y + 'px' }">{{ mapTip.text }}</div>
              </div>
              <div class="maplegend">
                <span v-for="t in mapTypeOptions" :key="t.v"><i :style="{ background: mapTypeColor(t.v) }"></i>{{ lang === 'en' ? t.en : t.ja }}</span>
                <span>{{ lang === 'en' ? 'Circle size = mentions; shade = total mentions in that country.' : '円の大きさ＝言及の数。国の濃さ＝その国への言及の合計。' }}</span>
              </div>
              <div v-if="!mapRows.length" class="empty" style="margin-top: 12px">
                {{
                  Object.keys(geo).length
                    ? (lang === 'en' ? 'No points match. Try a wider period or type.' : 'この条件に当てはまる地点はありません。期間や種類を広げてください。')
                    : (lang === 'en' ? 'No geocoded data yet. The daily task will add it.' : 'まだジオコーディングされたデータがありません。毎朝の定期タスクで追加されます。')
                }}
              </div>
            </section>
            <div class="mapgrid">
              <section>
                <h3>
                  <span>{{ lang === 'en' ? 'By country or region' : '国・地域別' }}</span>
                  <button
                    type="button"
                    class="tts"
                    :class="{ on: ttsKey === 'map-countries' && !ttsPaused }"
                    :aria-pressed="ttsKey === 'map-countries' && !ttsPaused"
                    :aria-label="lang === 'en' ? 'Read this section aloud' : 'このセクションを読み上げ'"
                    :title="lang === 'en' ? 'Read this section aloud' : 'このセクションを読み上げ'"
                    @click="ttsToggle('map-countries', [mapCountriesText()], lang === 'en' ? 'Reading this section' : 'このセクションを読み上げ中')"
                  >
                    <svg v-if="!(ttsKey === 'map-countries' && !ttsPaused)" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 18v-6a9 9 0 0 1 18 0v6"/><path d="M21 19a2 2 0 0 1-2 2h-1a2 2 0 0 1-2-2v-3a2 2 0 0 1 2-2h3z"/><path d="M3 19a2 2 0 0 0 2 2h1a2 2 0 0 0 2-2v-3a2 2 0 0 0-2-2H3z"/></svg>
                    <svg v-else viewBox="0 0 24 24" fill="currentColor"><rect x="6" y="5" width="4" height="14" rx="1"/><rect x="14" y="5" width="4" height="14" rx="1"/></svg>
                  </button>
                  <button
                    type="button"
                    class="hxdl"
                    :aria-label="lang === 'en' ? 'Download as text' : 'テキストをダウンロード'"
                    :title="lang === 'en' ? 'Download as text' : 'テキストをダウンロード'"
                    @click="ttsDownload('map-countries', [mapCountriesText()])"
                  >
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3v11m0 0l-4-4m4 4l4-4M5 21h14"/></svg>
                  </button>
                </h3>
                <ul v-if="mapCountries.length" class="ctylist">
                  <li v-for="c in mapCountries.slice(0, 20)" :key="c.key">
                    <span class="t">{{ c.name }}</span>
                    <span class="num">{{ c.n }}</span>
                    <div class="bar"><span :style="{ width: Math.round((c.n / mapCountries[0].n) * 100) + '%' }"></span></div>
                    <div class="ents">{{ c.entityNames.slice(0, 5).join('、') }}</div>
                  </li>
                </ul>
                <div v-else class="empty">—</div>
              </section>
              <section>
                <h3>{{ lang === 'en' ? 'Selected point' : '選んだ地点' }}</h3>
                <div v-if="mapSelected">
                  <b>{{ mapSelected.name }}</b>
                  <div class="meta-line">{{ mapSelected.countryName }}</div>
                  <div class="s">{{ lang === 'en' ? 'Mentions' : '言及' }}: {{ mapSelected.mentions.length }}</div>
                </div>
                <div v-else class="empty">{{ lang === 'en' ? 'Click a circle on the map or a country name.' : '地図の円か、国名をクリックしてください。' }}</div>
              </section>
            </div>
            <div class="watch">
              {{
                lang === 'en'
                  ? "Each location is a place named in the article, an organization's headquarters, or a person's public affiliation. Private whereabouts are never recorded."
                  : '位置は、記事に書かれた場所、組織の本拠地、人物の公開された所属先のいずれかです。人物の自宅などの私的な所在地は扱いません。'
              }}
            </div>
          </template>
        </template>

        <!-- Home / digest tabs: gated on the selected day's digest state -->
        <template v-else>
          <div v-if="feedState === 'loading'" class="empty">読み込み中…</div>
          <div v-else-if="feedState === 'empty'" class="empty">
            まだ日次データがありません。クローラーの初回実行後に、ここへ表示されるようになります。
          </div>
          <div v-else-if="feedState === 'error'" class="empty">読み込みに失敗しました。期間をおいて再度お試しください。</div>
          <template v-else-if="feedState === 'ready'">
            <div class="dayhead">
              <div class="titlerow">
                <div class="tr-l" style="grid-column: 1 / -1">
                  <h2>{{ headTitle }}</h2>
                  <div class="tr-k">
                    <button type="button" class="navbtn daynav" aria-label="前の日" title="前の日" @click="stepDay(-1)">‹</button>
                    <button
                      type="button"
                      class="navbtn daynav"
                      aria-label="次の日"
                      title="次の日"
                      :disabled="!canStepDayForward"
                      @click="stepDay(1)"
                    >
                      ›
                    </button>
                    <button
                      type="button"
                      class="tts"
                      :class="{ on: ttsKey === 'page' && !ttsPaused }"
                      :aria-pressed="ttsKey === 'page' && !ttsPaused"
                      :aria-label="lang === 'en' ? 'Read the whole page aloud' : 'ページ全体を読み上げ'"
                      :title="lang === 'en' ? 'Read the whole page aloud' : 'ページ全体を読み上げ'"
                      @click="ttsToggle('page', ttsPageChunks(), lang === 'en' ? 'Reading the whole page' : 'ページ全体を読み上げ中')"
                    >
                      <svg v-if="!(ttsKey === 'page' && !ttsPaused)" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 18v-6a9 9 0 0 1 18 0v6"/><path d="M21 19a2 2 0 0 1-2 2h-1a2 2 0 0 1-2-2v-3a2 2 0 0 1 2-2h3z"/><path d="M3 19a2 2 0 0 0 2 2h1a2 2 0 0 0 2-2v-3a2 2 0 0 0-2-2H3z"/></svg>
                      <svg v-else viewBox="0 0 24 24" fill="currentColor"><rect x="6" y="5" width="4" height="14" rx="1"/><rect x="14" y="5" width="4" height="14" rx="1"/></svg>
                    </button>
                    <div class="dlwrap">
                      <button
                        type="button"
                        class="hxdl"
                        :aria-label="lang === 'en' ? 'Save this page (Markdown, images)' : 'このページを保存（Markdown・画像）'"
                        :title="lang === 'en' ? 'Save this page (Markdown, images)' : 'このページを保存（Markdown・画像）'"
                        aria-haspopup="menu"
                        :aria-expanded="dlMenuOpen"
                        @click.stop="toggleDlMenu"
                      >
                        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3v11m0 0l-4-4m4 4l4-4M5 21h14"/></svg>
                      </button>
                      <div v-if="dlMenuOpen" class="dlmenu" role="menu" @click.stop>
                        <button type="button" role="menuitem" @click="onDlDownloadText">
                          <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linejoin="round"><path d="M3.5 1.8h6l3 3v9.4h-9z"/><path d="M9.5 1.8v3h3M5.8 8.2h4.4M5.8 10.6h4.4"/></svg>
                          <span>{{ lang === 'en' ? 'Save as Markdown' : 'Markdownで保存' }}</span>
                        </button>
                        <template v-if="wcRects.length">
                          <div class="hx-h">{{ lang === 'en' ? 'Save image (SVG)' : '画像を保存（SVG）' }}</div>
                          <button type="button" role="menuitem" @click="onDlDownloadWcSvg">
                            <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linejoin="round"><rect x="2" y="2.8" width="12" height="10.4" rx="1"/><circle cx="5.7" cy="6.3" r="1.2"/><path d="m2.4 12 3.8-3.6 2.6 2.4 2-1.7 2.8 2.6"/></svg>
                            <span>{{ lang === 'en' ? 'Topic word cloud' : 'トピックのワードクラウド' }}</span>
                          </button>
                        </template>
                      </div>
                    </div>
                  </div>
                </div>
              </div>
              <div class="wcbox">
                <canvas ref="wcCanvas" class="wccanvas" @click="onWcCanvasClick"></canvas>
                <button
                  v-if="wcSelected"
                  type="button"
                  class="wcclear"
                  :aria-label="lang === 'en' ? `Clear selection “${wcSelected}”` : `「${wcSelected}」の選択を解除`"
                  @click="clearWcSelection"
                >
                  <span>{{ lang === 'en' ? `Clear “${wcSelected}”` : `「${wcSelected}」の選択を解除` }}</span>
                  <b aria-hidden="true">×</b>
                </button>
              </div>
              <div v-if="wcSelected" class="hits">
                <div class="hhead">
                  <span>{{ lang === 'en' ? `Articles mentioning “${wcSelected}” (${wcHits.length})` : `「${wcSelected}」を含む記事（${wcHits.length}件）` }}</span>
                  <button type="button" class="hclr" @click="clearWcSelection">{{ lang === 'en' ? 'Clear' : '解除' }}</button>
                </div>
                <ul v-if="wcHits.length">
                  <li v-for="(it, i) in wcHits" :key="i">
                    <span
                      class="tag"
                      v-if="activeTab === 'home'"
                      :style="{ color: SOURCE_COLOR[it.__source], borderColor: SOURCE_COLOR[it.__source] }"
                    >{{ SOURCE_LABELS[it.__source] }}</span>
                    <a v-if="it.url" :href="it.url" target="_blank" rel="noopener">{{ title(it) }}</a>
                    <span v-else>{{ title(it) }}</span>
                  </li>
                </ul>
                <p v-else class="empty-hits">{{ lang === 'en' ? 'No articles mention this word.' : 'この語を含む記事はありません。' }}</p>
              </div>
              <div class="meta-line">{{ metaLine }}</div>
              <p v-if="headOverview" class="overview">{{ headOverview }}</p>
              <div class="herostats">
                <div class="hs" :class="{ acc: i === 1 }" v-for="([l, n], i) in heroStats" :key="i">
                  <div class="hn">{{ n }}</div>
                  <div class="hl">{{ l }}</div>
                </div>
              </div>
            </div>

            <!-- Home tab: an overview card per source -->
            <section v-if="activeTab === 'home'" class="homegrid">
              <div class="homemain">
                <h3>
                  <span>情報源ごとの概要</span>
                  <button
                    type="button"
                    class="tts"
                    :class="{ on: ttsKey === 'home-cards' && !ttsPaused }"
                    :aria-pressed="ttsKey === 'home-cards' && !ttsPaused"
                    :aria-label="lang === 'en' ? 'Read this section aloud' : 'このセクションを読み上げ'"
                    :title="lang === 'en' ? 'Read this section aloud' : 'このセクションを読み上げ'"
                    @click="ttsToggle('home-cards', [homeCardsText()], lang === 'en' ? 'Reading this section' : 'このセクションを読み上げ中')"
                  >
                    <svg v-if="!(ttsKey === 'home-cards' && !ttsPaused)" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 18v-6a9 9 0 0 1 18 0v6"/><path d="M21 19a2 2 0 0 1-2 2h-1a2 2 0 0 1-2-2v-3a2 2 0 0 1 2-2h3z"/><path d="M3 19a2 2 0 0 0 2 2h1a2 2 0 0 0 2-2v-3a2 2 0 0 0-2-2H3z"/></svg>
                    <svg v-else viewBox="0 0 24 24" fill="currentColor"><rect x="6" y="5" width="4" height="14" rx="1"/><rect x="14" y="5" width="4" height="14" rx="1"/></svg>
                  </button>
                  <button
                    type="button"
                    class="hxdl"
                    :aria-label="lang === 'en' ? 'Download as text' : 'テキストをダウンロード'"
                    :title="lang === 'en' ? 'Download as text' : 'テキストをダウンロード'"
                    @click="ttsDownload('home', [homeCardsText()])"
                  >
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3v11m0 0l-4-4m4 4l4-4M5 21h14"/></svg>
                  </button>
                </h3>
                <div class="srccards">
                  <button
                    v-for="s in SOURCE_ORDER"
                    :key="s"
                    type="button"
                    class="srccard"
                    :disabled="!sources[s]"
                    @click="activeTab = s"
                  >
                    <b :style="{ color: SOURCE_COLOR[s] }">{{ SOURCE_LABELS[s] }}</b>
                    <span class="ov">{{ sources[s] ? overview(sources[s]) || 'この日のダイジェストはありません' : 'この日のダイジェストはありません' }}</span>
                  </button>
                </div>
              </div>
              <aside class="box statrow">
                <h4>{{ statsBoxLabel }}</h4>
                <div class="stats">
                  <div class="stat" v-for="([l, n], i) in stats" :key="i">
                    <div class="n">{{ n }}</div>
                    <div class="l">{{ l }}</div>
                  </div>
                </div>
                <div class="meta-line" style="margin-top: 10px">{{ statsNote }}</div>
              </aside>
            </section>

            <!-- Single-source tab: the day's items as a card grid -->
            <section v-else>
              <h3>
                <span>{{ SOURCE_LABELS[activeTab as DigestSource] }}</span>
                <button
                  type="button"
                  class="tts"
                  :class="{ on: ttsKey === 'digest-items' && !ttsPaused }"
                  :aria-pressed="ttsKey === 'digest-items' && !ttsPaused"
                  :aria-label="lang === 'en' ? 'Read this section aloud' : 'このセクションを読み上げ'"
                  :title="lang === 'en' ? 'Read this section aloud' : 'このセクションを読み上げ'"
                  @click="ttsToggle('digest-items', [digestItemsText()], lang === 'en' ? 'Reading this section' : 'このセクションを読み上げ中')"
                >
                  <svg v-if="!(ttsKey === 'digest-items' && !ttsPaused)" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 18v-6a9 9 0 0 1 18 0v6"/><path d="M21 19a2 2 0 0 1-2 2h-1a2 2 0 0 1-2-2v-3a2 2 0 0 1 2-2h3z"/><path d="M3 19a2 2 0 0 0 2 2h1a2 2 0 0 0 2-2v-3a2 2 0 0 0-2-2H3z"/></svg>
                  <svg v-else viewBox="0 0 24 24" fill="currentColor"><rect x="6" y="5" width="4" height="14" rx="1"/><rect x="14" y="5" width="4" height="14" rx="1"/></svg>
                </button>
                <button
                  type="button"
                  class="hxdl"
                  :aria-label="lang === 'en' ? 'Download as text' : 'テキストをダウンロード'"
                  :title="lang === 'en' ? 'Download as text' : 'テキストをダウンロード'"
                  @click="ttsDownload('digest-items', [digestItemsText()])"
                >
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3v11m0 0l-4-4m4 4l4-4M5 21h14"/></svg>
                </button>
              </h3>
              <!-- Literature tab only: theme filter buttons ported from the
                   old artifact's #litf, filtering by each item's theme. -->
              <div v-if="activeTab === 'lit' && litThemesPresent.length" class="controls litf">
                <button type="button" :aria-pressed="litThemeFilter === 'all'" @click="litThemeFilter = 'all'">
                  {{ lang === 'en' ? 'All' : 'すべて' }} {{ sources.lit?.items?.length ?? 0 }}
                </button>
                <button
                  v-for="k in litThemesPresent"
                  :key="k"
                  type="button"
                  :aria-pressed="litThemeFilter === k"
                  @click="litThemeFilter = k"
                >
                  {{ litThemeLabel(k) }} {{ (sources.lit?.items || []).filter((i) => i.theme === k).length }}
                </button>
              </div>
              <div
                v-if="(activeTab === 'lit' ? litFilteredItems : sources[activeTab as DigestSource]?.items)?.length"
                class="hot"
              >
                <div
                  class="card"
                  v-for="(item, i) in activeTab === 'lit' ? litFilteredItems : sources[activeTab as DigestSource]?.items"
                  :key="i"
                >
                  <div class="vhead">
                    <a v-if="item.url" :href="item.url" target="_blank" rel="noopener" class="t">{{ title(item) }}</a>
                    <span v-else class="t">{{ title(item) }}</span>
                    <button
                      v-if="item.url && profile"
                      type="button"
                      class="star"
                      :class="{ on: isItemStarred(item.url) }"
                      :aria-pressed="isItemStarred(item.url)"
                      :title="isItemStarred(item.url) ? (lang === 'en' ? 'Unstar' : 'スターを外す') : (lang === 'en' ? 'Star' : 'スターする')"
                      @click="toggleItemStar(item, activeTab as DigestSource)"
                    >
                      <svg viewBox="0 0 24 24" :fill="isItemStarred(item.url) ? 'currentColor' : 'none'" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 1 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z"/></svg>
                    </button>
                  </div>
                  <p v-if="summary(item)" class="s">{{ summary(item) }}</p>
                </div>
              </div>
              <div v-else class="empty">この日の「{{ SOURCE_LABELS[activeTab as DigestSource] }}」のデータはありません。</div>
            </section>
          </template>
        </template>
      </main>
    </div>

    <div v-if="ttsActive" class="ttsbar">
      <span class="ttsbar-label">{{ ttsLabel }}</span>
      <div class="ttsbar-ctrl">
        <button
          type="button"
          @click="ttsTogglePause"
          :aria-label="ttsPaused ? (lang === 'en' ? 'Resume' : '続きを再生') : (lang === 'en' ? 'Pause' : '一時停止')"
        >
          <svg v-if="ttsPaused" viewBox="0 0 24 24" fill="currentColor" width="14" height="14"><path d="M8 5v14l11-7z" /></svg>
          <svg v-else viewBox="0 0 24 24" fill="currentColor" width="14" height="14">
            <rect x="6" y="5" width="4" height="14" />
            <rect x="14" y="5" width="4" height="14" />
          </svg>
        </button>
        <button type="button" @click="ttsNext" :aria-label="lang === 'en' ? 'Next section' : '次のセクション'">
          <svg viewBox="0 0 24 24" fill="currentColor" width="14" height="14"><path d="M5 5v14l9-7zM17 5v14h2V5z" /></svg>
        </button>
        <select
          v-if="ttsVoicesForLang.length > 1"
          class="voice"
          :value="ttsSelectedVoiceURI ?? ''"
          :aria-label="lang === 'en' ? 'Reading voice' : '読み上げの声'"
          @change="ttsSetVoice(($event.target as HTMLSelectElement).value)"
        >
          <option v-for="v in ttsVoicesForLang" :key="v.voiceURI" :value="v.voiceURI">{{ v.name }}</option>
        </select>
        <button type="button" class="rate" @click="ttsSpeedCycle" :aria-label="lang === 'en' ? 'Change reading speed' : '読み上げの速さを変える'">
          {{ ttsRate.toFixed(2) }}x
        </button>
        <button type="button" @click="ttsStop" :aria-label="lang === 'en' ? 'Stop reading' : '読み上げを終了'">✕</button>
      </div>
    </div>
  </template>

  <!-- Signed in, awaiting admin approval: short notice, same marketing below. -->
  <section v-else-if="!loading && user && profile && !profile.approved && !forcePublic" class="hero-wrap">
    <v-container style="max-width: 880px" class="py-10">
      <p class="kicker mb-2">承認待ち</p>
      <h1 class="headline mb-4">ご登録ありがとうございます</h1>
      <p class="lede mb-0">
        管理者の承認が完了しますと、日次更新まもなくこの画面に表示されます。承認までしばらくお待ちください
      </p>
    </v-container>
    <v-divider class="mt-10" />
    <v-container style="max-width: 880px" class="py-10">
      <v-row>
        <v-col v-for="f in features" :key="f.label" cols="12" sm="4">
          <div class="feature-card">
            <span class="kicker">{{ f.label }}</span>
            <h3 class="feature-title">{{ f.title }}</h3>
            <p class="feature-body">{{ f.body }}</p>
          </div>
        </v-col>
      </v-row>
    </v-container>
  </section>

  <!-- Signed out (or still onboarding): the public landing page. -->
  <div v-else class="hero-wrap">
    <v-container style="max-width: 880px" class="py-12 py-md-16">
      <p class="kicker mb-3">AIx{ } Project — Daily Intelligence</p>
      <h1 class="headline mb-5">
        AI研究の「いま」を、<br class="d-none d-sm-block" />
        日次で可視化します。
      </h1>
      <p class="lede mb-8">
        AIx Daily は、AI研究・スタートアップ等に関する公開情報のメタデータを収集・集計・分析し、研究目的で日次可視化するウェブサービスです。
        本文は保存せず、出典リンクを明記したうえで要約します。
      </p>

      <div class="d-flex flex-wrap ga-3 mb-2">
        <v-btn
          v-if="!loading && !user"
          to="/signup"
          size="large"
          variant="flat"
          rounded="0"
          class="mono btn-primary"
        >
          電話番号でサインアップする（無料）
        </v-btn>
        <v-btn v-if="!loading && user && !profile" to="/onboarding" size="large" variant="flat" rounded="0" class="mono btn-primary">
          登録を完了する
        </v-btn>
        <v-btn to="/terms" variant="text" rounded="0" class="mono text-medium-emphasis"> 利用規約を読む </v-btn>
      </div>
    </v-container>

    <v-divider />

    <v-container style="max-width: 880px" class="py-10">
      <v-row>
        <v-col v-for="f in features" :key="f.label" cols="12" sm="4">
          <div class="feature-card">
            <span class="kicker">{{ f.label }}</span>
            <h3 class="feature-title">{{ f.title }}</h3>
            <p class="feature-body">{{ f.body }}</p>
          </div>
        </v-col>
      </v-row>
    </v-container>
  </div>
</template>

<style scoped>
.hero-wrap {
  background: var(--bg);
  color: var(--ink);
}
.headline {
  font-size: clamp(1.9rem, 4vw, 2.75rem);
  font-weight: 700;
  line-height: 1.3;
  letter-spacing: -0.01em;
}
.lede {
  max-width: 640px;
  font-size: 1.05rem;
  line-height: 1.9;
  color: var(--muted);
}
.feature-card {
  border: 1px solid var(--line);
  padding: 20px;
  height: 100%;
}
.feature-title {
  margin: 10px 0 8px;
  font-size: 1rem;
  font-weight: 700;
}
.feature-body {
  margin: 0;
  font-size: 0.9rem;
  line-height: 1.8;
  color: var(--muted);
}
.btn-primary {
  background: var(--ink) !important;
  color: var(--bg) !important;
}

/* ===== AIx Daily feed — reproduces the AIx Daily Radar (claude.ai artifact)
   drawer(tabs+stats+calendar) / dayhead / card-grid layout, in a
   "Swiss Minimal" theme (Geist/Geist Mono, near-invisible rules, one blue
   accent). Token/cost display is intentionally omitted throughout. The
   masthead itself now lives in App.vue (same token set, duplicated there). */
.drawer,
.tabsbar,
.ttsbar,
.page {
  --bg: #ffffff;
  --panel: #ffffff;
  --fbg: #f4f4f5;
  --ink: #0a0a0a;
  --muted: #8a8a8a;
  --line: #f0f0f0;
  --accent: #0071c2;
  --accent-soft: #eaf3fb;
  --urgent: #c62828;
  --ai-accent: #bc18f2;
  --ai-accent-soft: #f7e6fd;
  /* Per-source brand colors (see SOURCE_COLOR in useDigests.ts) — a
     narrow cool-to-mid family (slate/teal/blue/indigo/violet) so the 5
     sources are tellable apart without looking like a rainbow. */
  --c-hn: #27272a;
  --c-hf: #52525b;
  --c-people: #0284c7;
  --c-startup: #0e7490;
  --c-lit: #4f46e5;
  --f-display: 'Geist', 'Noto Sans JP', 'Hiragino Sans', system-ui, sans-serif;
  --f-body: 'Geist', 'Noto Sans JP', 'Hiragino Sans', system-ui, sans-serif;
  --f-mono: 'Geist Mono', ui-monospace, SFMono-Regular, Menlo, monospace;
  --gut: 64px;
}
@media (prefers-color-scheme: dark) {
  .drawer:not([data-theme='light']),
  .tabsbar:not([data-theme='light']),
  .ttsbar:not([data-theme='light']),
  .page:not([data-theme='light']) {
    --bg: #0a0a0a;
    --panel: #0a0a0a;
    --fbg: #18181a;
    --ink: #f2f2f2;
    --muted: #8a8a8a;
    --line: #1c1c1c;
    --accent: #4aa3e8;
    --accent-soft: #10263a;
    --urgent: #e05555;
    --ai-accent: #d85cf5;
    --ai-accent-soft: #2a1530;
    --c-hn: #a1a1aa;
    --c-hf: #d4d4d8;
    --c-people: #38bdf8;
    --c-startup: #22d3ee;
    --c-lit: #818cf8;
  }
}
@media (max-width: 760px) {
  .drawer,
  .tabsbar,
  .ttsbar,
  .page {
    --gut: 16px;
  }
}
.drawer,
.tabsbar,
.ttsbar,
.page {
  background: var(--bg);
  color: var(--ink);
  font-family: var(--f-body);
}
.wrap {
  max-width: 1280px;
  margin: 0 auto;
  padding-left: var(--gut);
  padding-right: var(--gut);
}
a {
  color: inherit;
}
a:hover {
  color: var(--accent);
}
/* drawer: tabs + stats/calendar boxes */
.drawer {
  background: #f5f5f5;
}
@media (prefers-color-scheme: dark) {
  .drawer:not([data-theme='light']) {
    background: #151515;
  }
}
.drawer .wrap {
  padding-block: 24px;
  display: flex;
  flex-direction: column;
  gap: 24px;
}
nav.tabs {
  display: flex;
  gap: 28px;
  overflow-x: auto;
  scrollbar-width: none;
  border-bottom: 1px solid #e6e6e6;
}
nav.tabs button {
  font: inherit;
  font-size: 14px;
  font-weight: 400;
  background: none;
  border: 0;
  border-bottom: 1px solid transparent;
  margin-bottom: -1px;
  color: var(--muted);
  padding: 12px 0;
  cursor: pointer;
  white-space: nowrap;
}
nav.tabs button[aria-selected='true'] {
  color: var(--ink);
  font-weight: 500;
  border-bottom-color: var(--ink);
}
@media (max-width: 860px) {
  nav.tabs {
    flex-wrap: wrap;
    overflow-x: visible;
    column-gap: 20px;
    row-gap: 0;
  }
}

/* ===== Always-visible tabs bar (replaces the old collapsible drawer; the
   calendar that used to live beside the tabs now lives in App.vue's
   masthead popover). ===== */
.tabsbar {
  background: #f5f5f5;
  border-bottom: 1px solid var(--line);
  position: sticky;
  top: 72px;
  z-index: 49;
  transition: top 0.15s ease;
}
.tabsbar.shrink {
  top: 52px;
}
@media (prefers-color-scheme: dark) {
  .tabsbar:not([data-theme='light']) {
    background: #151515;
  }
}
.tabsbar .wrap {
  padding-block: 0;
  display: flex;
  flex-direction: column;
  gap: 0;
}
.tabsbar nav.tabs {
  border-bottom: 0;
  transition: padding 0.15s ease;
}
.tabsbar.shrink nav.tabs button {
  padding: 8px 0;
  font-size: 13px;
}
/* ===== Home tab: source-overview cards on the left, the day's stats
   breakdown ("この日の内訳") as a sidebar on the right. ===== */
.homegrid {
  display: grid;
  grid-template-columns: minmax(0, 1fr) 260px;
  gap: 32px;
  align-items: start;
}
@media (max-width: 860px) {
  .homegrid {
    grid-template-columns: minmax(0, 1fr);
  }
}
.homemain {
  min-width: 0;
}
.statrow {
  border-top: 1px solid #e6e6e6;
  padding: 0 0 18px;
}
@media (max-width: 860px) {
  .statrow {
    border-top: 0;
    padding-top: 18px;
    border-bottom: 1px solid #e6e6e6;
  }
}
.statrow h4 {
  margin: 0 0 10px;
  font-size: 12px;
  font-weight: 400;
  color: var(--muted);
}
.statrow .stats {
  display: flex;
  flex-direction: column;
  gap: 14px;
}
.statrow .stat .n {
  font-family: var(--f-mono);
  font-weight: 500;
  font-size: 22px;
  letter-spacing: -0.03em;
  font-variant-numeric: tabular-nums;
}
.statrow .stat .l {
  font-size: 12px;
  color: var(--muted);
}

/* ===== Day-nav arrows next to the date heading =====
   Overrides .navbtn's block `display:flex` (unchanged elsewhere), which
   breaks the inline flow when nested inside the giant <h2> text. */
h2 .daynav {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  font: inherit;
  font-size: 16px;
  width: 26px;
  height: 26px;
  border: 0;
  background: none;
  color: var(--muted);
  cursor: pointer;
  vertical-align: 3px;
  margin-left: 6px;
}
h2 .daynav:first-of-type {
  margin-left: 14px;
}
h2 .daynav:hover {
  color: var(--accent);
}
h2 .daynav:disabled {
  opacity: 0.35;
  cursor: default;
}
h2 .daynav:hover:disabled {
  color: var(--muted);
}

/* ===== Read-aloud (TTS): headphone icon beside the page heading and each
   section heading, plus a persistent bottom playback bar. ===== */
section h3 {
  display: flex;
  align-items: center;
  gap: 10px;
}
section h3::after {
  content: '';
  flex: 1;
  height: 1px;
  background: var(--line);
  order: 1;
}
.tts {
  order: 2;
  flex: 0 0 auto;
  width: 24px;
  height: 24px;
  border: 0;
  background: none;
  color: var(--muted);
  cursor: pointer;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  padding: 0;
  vertical-align: 2px;
  margin-left: 6px;
}
h2 .tts {
  width: 32px;
  height: 32px;
  vertical-align: -3px;
}
h2 .tts svg {
  width: 19px;
  height: 19px;
}
.tts svg {
  width: 15px;
  height: 15px;
  display: block;
}
.tts:hover,
.tts.on {
  color: var(--accent);
}
.hxdl {
  order: 3;
  flex: 0 0 auto;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 24px;
  height: 24px;
  border: 0;
  background: none;
  color: var(--muted);
  cursor: pointer;
  padding: 0;
  margin-left: -2px;
  vertical-align: 2px;
}
h2 .hxdl {
  width: 32px;
  height: 32px;
  vertical-align: -3px;
}
.hxdl svg {
  width: 15px;
  height: 15px;
  display: block;
}
h2 .hxdl svg {
  width: 19px;
  height: 19px;
}
.hxdl:hover {
  color: var(--accent);
}
.hxdl[aria-expanded='true'] {
  color: var(--accent);
}
.dlwrap {
  position: relative;
  display: inline-flex;
}
.dlmenu {
  position: absolute;
  z-index: 60;
  top: 100%;
  right: 0;
  margin-top: 6px;
  width: max-content;
  max-width: min(300px, calc(100vw - 24px));
  background: var(--panel);
  border: 1px solid var(--line);
  border-radius: 4px;
  box-shadow: 0 8px 32px rgba(0, 0, 0, 0.08);
  padding: 6px;
  display: flex;
  flex-direction: column;
}
.dlmenu button {
  display: flex;
  align-items: center;
  gap: 10px;
  font: inherit;
  font-size: 14px;
  text-align: left;
  background: none;
  border: 0;
  border-radius: 4px;
  padding: 9px 10px;
  color: var(--ink);
  cursor: pointer;
  min-width: 0;
}
.dlmenu button span {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  min-width: 0;
}
.dlmenu button:hover,
.dlmenu button:focus-visible {
  background: var(--accent-soft, rgba(0, 113, 194, 0.08));
  color: var(--accent);
}
.dlmenu button svg {
  width: 14px;
  height: 14px;
  color: var(--accent);
  flex: 0 0 auto;
}
.dlmenu .hx-h {
  font-size: 11px;
  color: var(--muted);
  padding: 8px 10px 2px;
  border-top: 1px solid var(--line);
  margin-top: 4px;
}
.ttsbar {
  position: fixed;
  left: 0;
  right: 0;
  bottom: 0;
  z-index: 40;
  background: var(--ink);
  color: var(--bg);
  border-top: 1px solid var(--line);
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
  padding: 10px var(--gut);
  font-size: 13px;
  font-family: var(--f-mono);
}
.ttsbar-label {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.ttsbar-ctrl {
  display: flex;
  align-items: center;
  gap: 10px;
  flex: 0 0 auto;
}
.ttsbar-ctrl button {
  background: none;
  border: 1px solid rgba(255, 255, 255, 0.3);
  color: var(--bg);
  border-radius: 2px;
  width: 30px;
  height: 30px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
  font: inherit;
  font-size: 12px;
}
.ttsbar-ctrl button.rate {
  width: auto;
  padding: 0 8px;
}
.ttsbar-ctrl button:hover {
  border-color: var(--bg);
}
.ttsbar-ctrl select.voice {
  background: none;
  border: 1px solid rgba(255, 255, 255, 0.3);
  color: var(--bg);
  border-radius: 2px;
  height: 30px;
  max-width: 140px;
  padding: 0 6px;
  font: inherit;
  font-size: 11px;
  cursor: pointer;
}
.ttsbar-ctrl select.voice:hover {
  border-color: var(--bg);
}
.ttsbar-ctrl select.voice option {
  color: var(--ink);
  background: var(--panel);
}
@media (max-width: 640px) {
  .ttsbar-label {
    display: none;
  }
  .ttsbar-ctrl select.voice {
    max-width: 96px;
  }
}
.page.tts-pad {
  padding-bottom: 60px;
}
.drow {
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(0, 1.2fr) 290px;
  gap: 24px;
  align-items: stretch;
}
@media (max-width: 860px) {
  .drow {
    grid-template-columns: minmax(0, 1fr);
  }
  .drow .calbox {
    order: -1;
  }
}
.drow .box {
  border-top: 1px solid #e6e6e6;
  padding: 16px 0 0;
  min-width: 0;
}
.drow .box h4 {
  margin: 0 0 8px;
  font-size: 12px;
  font-weight: 400;
  color: var(--muted);
}
.stats {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 12px;
}
.stat .n {
  font-family: var(--f-mono);
  font-weight: 500;
  font-size: 22px;
  letter-spacing: -0.03em;
  font-variant-numeric: tabular-nums;
}
.stat .l {
  font-size: 12px;
  color: var(--muted);
}
.meta-line {
  font-size: 12px;
  color: var(--muted);
}
.cal-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 10px;
}
.cal-head b {
  font-family: var(--f-mono);
  font-size: 15px;
}
.cal-head button {
  font: inherit;
  background: none;
  border: 1px solid var(--line);
  color: var(--ink);
  border-radius: 2px;
  width: 30px;
  height: 30px;
  cursor: pointer;
}
.cal-head button:disabled {
  opacity: 0.4;
  cursor: default;
}
.cal {
  display: grid;
  grid-template-columns: repeat(7, 1fr);
  gap: 3px;
  text-align: center;
}
.cal .dow {
  font-size: 11px;
  color: var(--muted);
  padding-bottom: 4px;
}
.cal button {
  font-family: var(--f-mono);
  font-size: 13px;
  aspect-ratio: 1;
  border: 1px solid transparent;
  border-radius: 2px;
  background: none;
  color: var(--muted);
  cursor: default;
  position: relative;
  padding: 0;
}
.cal button.has {
  color: var(--ink);
  cursor: pointer;
}
.cal button.has::after {
  content: '';
  position: absolute;
  left: 50%;
  bottom: 4px;
  width: 4px;
  height: 4px;
  margin-left: -2px;
  border-radius: 50%;
  background: var(--accent);
}
.cal button.sel {
  background: var(--ink);
  color: var(--bg);
  border-color: var(--ink);
}
.cal button.sel::after {
  background: var(--bg);
}
.legend {
  font-size: 12px;
  color: var(--muted);
  margin-top: 10px;
}
/* page: day head */
.page {
  padding-block: 40px 96px;
}
main {
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 48px;
}
.dayhead {
  display: grid;
  grid-template-columns: repeat(12, minmax(0, 1fr));
  column-gap: 24px;
}
.titlerow {
  grid-column: 1 / -1;
  display: grid;
  grid-template-columns: repeat(12, minmax(0, 1fr));
  column-gap: 24px;
  align-items: end;
  margin-bottom: 32px;
}
.tr-l {
  grid-column: span 7;
  min-width: 0;
}
.tr-k {
  display: flex;
  align-items: center;
  gap: 16px;
  font: 400 13px var(--f-mono);
  color: var(--muted);
  margin-top: 10px;
}
.srcnav {
  display: flex;
  align-items: center;
  gap: 0;
}
.srcname {
  font: 400 13px var(--f-mono);
  color: var(--muted);
  padding: 0 2px;
}
.navbtn {
  width: 24px;
  height: 24px;
  border: 0;
  background: none;
  color: var(--muted);
  font-size: 16px;
  line-height: 1;
  cursor: pointer;
  padding: 0;
  display: flex;
  align-items: center;
  justify-content: center;
}
.navbtn:hover {
  color: var(--accent);
}
.dayhead h2 {
  margin: 8px 0 0;
  font-family: var(--f-display);
  font-size: clamp(34px, 5.2vw, 56px);
  font-weight: 600;
  letter-spacing: -0.04em;
  line-height: 1.05;
}
.herostats {
  grid-column: span 5;
  display: flex;
  flex-direction: column;
  align-items: flex-end;
  gap: 6px;
  text-align: right;
}
.hs .hn {
  font: 500 28px var(--f-mono);
  letter-spacing: -0.03em;
  line-height: 1.2;
}
.hs.acc .hn {
  color: var(--accent);
}
.hs .hl {
  font-size: 12px;
  color: var(--muted);
}
.dayhead > .meta-line {
  grid-column: 1 / span 9;
  margin-top: 4px;
}
.dayhead > .overview {
  /* Left column: 75% width, aligned with meta-line above it. */
  grid-column: 1 / span 9;
}
.dayhead > .herostats {
  /* Right sidebar: 25% width, beside meta-line/overview, mirroring the
     artifact's .dayhead > .usage{grid-column:9/span4} pattern. */
  grid-column: 10 / span 3;
}
.overview {
  font-size: 16px;
  line-height: 1.85;
  margin: 16px 0 0;
}
.dayhead > .wcbox {
  /* Full width, not the 8/12 split .meta-line/.overview use — ported from
     the claude.ai artifact's `.dayhead > .wcsec{grid-column:1/-1}`: the
     cloud itself (and the hits panel below it) span the whole row so the
     spiral-placement canvas has room to actually place all the words. */
  grid-column: 1 / -1;
}
.dayhead > .hits {
  grid-column: 1 / -1;
}
.wcbox {
  /* Flat hairline row, not a boxed panel — matches the artifact's current
     ruleset: .card,.srccard,...,.wcbox,...{background:none;border:0;
     border-top:1px solid var(--line);border-radius:0;box-shadow:none}
     plus its own .wcbox{padding:12px 0 0}. position:relative is kept only
     for .wcclear's absolute positioning. */
  position: relative;
  margin-top: 16px;
  background: none;
  border: 0;
  border-top: 1px solid var(--line);
  border-radius: 0;
  padding: 12px 0 0;
}
.wccanvas {
  display: block;
  width: 100%;
  cursor: pointer;
}
.wcclear {
  /* Matches the artifact's current override: .wcclear{background:var(--ink);
     color:var(--bg);box-shadow:none;border-radius:2px} — a quiet square
     ink/bg button, not a filled accent pill. */
  position: absolute;
  top: 8px;
  right: 8px;
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font: inherit;
  font-size: 12px;
  font-weight: 700;
  background: var(--ink);
  color: var(--bg, #fff);
  border: 0;
  border-radius: 2px;
  padding: 5px 12px;
  cursor: pointer;
  box-shadow: none;
}
.wcclear:hover {
  filter: brightness(1.08);
}
.wcclear b {
  font-size: 14px;
  line-height: 1;
}
.hits {
  /* Flat hairline row (not a boxed panel) — same current-ruleset override
     as .wcbox above; the artifact keeps .hits's own 12px/16px padding, it
     only flattens background/border/radius. */
  margin-top: 12px;
  background: none;
  border: 0;
  border-top: 1px solid var(--line);
  border-radius: 0;
  padding: 12px 16px;
}
.hits .hhead {
  display: flex;
  flex-wrap: wrap;
  gap: 6px 12px;
  align-items: baseline;
  justify-content: space-between;
  font-size: 13px;
}
.hits .hclr {
  font: inherit;
  font-size: 12px;
  background: none;
  border: 1px solid var(--line, #e3e3e6);
  color: var(--muted);
  padding: 2px 10px;
  cursor: pointer;
}
.hits .hclr:hover {
  color: var(--accent);
  border-color: var(--accent);
}
.hits ul {
  margin: 8px 0 0;
  padding: 0;
  list-style: none;
  display: flex;
  flex-direction: column;
  gap: 6px;
}
.hits li {
  font-size: 14px;
}
.hits .tag {
  display: inline-block;
  font-size: 11px;
  font-weight: 600;
  color: var(--muted);
  border: 1px solid var(--line, #e3e3e6);
  border-radius: 3px;
  padding: 1px 6px;
  margin-right: 8px;
}
.hits .empty-hits {
  margin: 8px 0 0;
  font-size: 13px;
  color: var(--muted);
}
.analysis .controls {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
  margin-bottom: 12px;
}
.trend-play[aria-pressed='true'] {
  color: var(--accent);
  border-color: var(--accent);
}
.trend-month {
  font: 500 12px monospace;
  color: var(--muted);
}
.analysis .subhead {
  margin: 24px 0 6px;
  font-size: 15px;
}
.analysis .muted.small {
  font-size: 12.5px;
  color: var(--muted);
  margin: 2px 0 10px;
}
.link-btn {
  background: none;
  border: 1px solid var(--line, #e3e3e6);
  padding: 6px 12px;
  font: inherit;
  cursor: pointer;
}
@media (max-width: 860px) {
  .titlerow {
    grid-template-columns: minmax(0, 1fr);
  }
  .tr-l,
  .herostats {
    grid-column: 1 / -1;
  }
  .herostats {
    /* Below the abstract (its DOM position in .dayhead already puts it
       there), left-aligned, and the number/label pairs laid out
       side-by-side instead of stacked — the desktop sidebar's
       column/flex-end/right-align only makes sense next to the
       abstract, not underneath it. */
    flex-direction: row;
    flex-wrap: wrap;
    align-items: flex-start;
    justify-content: flex-start;
    text-align: left;
    gap: 20px;
    margin-top: 20px;
  }
  .hs {
    align-items: flex-start;
    text-align: left;
  }
  .dayhead {
    grid-template-columns: minmax(0, 1fr);
  }
  .dayhead > .meta-line,
  .dayhead > .overview,
  .dayhead > .wcbox,
  .dayhead > .hits,
  .dayhead > .herostats {
    grid-column: 1 / -1;
  }
}
/* sections */
section {
  grid-column: 1 / -1;
}
section h3 {
  font-family: var(--f-body);
  font-size: 12px;
  font-weight: 400;
  color: var(--muted);
  margin: 0 0 12px;
  display: flex;
  gap: 10px;
  align-items: center;
}
section h3::after {
  content: '';
  flex: 1;
  height: 1px;
  background: var(--line);
}
.hot,
.srccards {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(240px, 1fr));
  column-gap: 24px;
  row-gap: 24px;
}
.card,
.srccard {
  border-top: 1px solid var(--line);
  padding: 18px 0 0;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 6px;
}
.srccard {
  font: inherit;
  text-align: left;
  background: none;
  color: var(--ink);
  cursor: pointer;
}
.srccard:disabled {
  cursor: default;
  opacity: 0.6;
}
.card .t,
.srccard b {
  font-weight: 500;
  color: var(--ink);
  text-decoration: none;
}
a.t:hover {
  text-decoration: underline;
}
.card .s,
.srccard .ov {
  font-size: 13.5px;
  line-height: 1.6;
  color: var(--ink);
  opacity: 0.9;
  margin: 0;
}
.empty {
  grid-column: 1 / -1;
  padding: 24px 0;
  color: var(--muted);
  max-width: 68ch;
}

/* Venue / Grant: controls, tables, card grid */
.controls {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
  margin-bottom: 14px;
}
.sortlbl {
  font-size: 11px;
  font-family: var(--f-mono);
  text-transform: uppercase;
  letter-spacing: 0.06em;
  color: var(--muted);
  margin-right: 2px;
}
.controls button {
  font: inherit;
  font-size: 12.5px;
  background: none;
  border: 1px solid var(--line);
  color: var(--muted);
  padding: 6px 12px;
  cursor: pointer;
  border-radius: 2px;
}
.controls button[aria-pressed='true'] {
  color: var(--ink);
  border-color: var(--ink);
  font-weight: 500;
}
.tbl {
  overflow-x: auto;
  margin-bottom: 8px;
}
.tbl table {
  width: 100%;
  border-collapse: collapse;
  font-size: 13px;
}
.tbl th {
  text-align: left;
  font-size: 11px;
  font-weight: 400;
  color: var(--muted);
  padding: 0 10px 8px 0;
  border-bottom: 1px solid var(--line);
  white-space: nowrap;
}
.tbl td {
  padding: 10px 10px 10px 0;
  border-bottom: 1px solid var(--line);
  vertical-align: top;
}
.tbl td.date {
  font-family: var(--f-mono);
  white-space: nowrap;
}
.tbl td b.soon {
  color: var(--urgent, #c62828);
}
.venue-upc-filters {
  margin-bottom: 14px;
}
.venuelink {
  background: none;
  border: 0;
  padding: 0;
  font: inherit;
  color: var(--ink);
  cursor: pointer;
  text-align: left;
}
.venuelink:hover b {
  color: var(--accent);
  text-decoration: underline;
}
.st {
  display: inline-block;
  font-size: 11px;
  font-family: var(--f-mono);
  padding: 2px 8px;
  border: 1px solid var(--line);
  border-radius: 2px;
  color: var(--muted);
}
.st.ok {
  color: var(--accent);
  border-color: var(--accent);
}
.st.warn {
  color: #b35c00;
  border-color: #e6c38a;
}
.vgrid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(280px, 1fr));
  gap: 20px;
}
.vcard {
  border: 1px solid var(--line);
  padding: 16px;
  gap: 8px;
}
.vhead {
  display: flex;
  align-items: baseline;
  gap: 8px;
  flex-wrap: wrap;
}
.tag {
  font-family: var(--f-mono);
  font-size: 10.5px;
  text-transform: uppercase;
  letter-spacing: 0.04em;
  color: var(--muted);
  border: 1px solid var(--line);
  padding: 1px 6px;
  border-radius: 2px;
}
.tag.ai {
  color: var(--accent);
  border-color: var(--accent);
}
.vcard .s {
  font-size: 13px;
  line-height: 1.6;
}
.vcard .disc {
  font-size: 13px;
  line-height: 1.6;
  padding-top: 4px;
  border-top: 1px solid var(--line);
}
.vcard details {
  font-size: 13px;
}
.vcard summary {
  cursor: pointer;
  color: var(--muted);
  font-size: 12px;
}
.vdates {
  display: flex;
  flex-wrap: wrap;
  gap: 6px 14px;
  font-size: 12px;
  color: var(--muted);
  font-family: var(--f-mono);
}
.vdates span.past {
  text-decoration: line-through;
  opacity: 0.5;
}
.vdates b {
  color: var(--ink);
}

/* Venue search/filter/sort panel (aix-search-filter-sort-panel pattern) */
.fbtn {
  width: 36px;
  height: 36px;
  border: 1px solid var(--line);
  background: none;
  color: var(--ink);
  position: relative;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
  margin-bottom: 14px;
}
.fbtn svg {
  width: 16px;
  height: 16px;
}
.fbtn:hover,
.fbtn[aria-expanded='true'] {
  border-color: var(--ink);
}
.fdot {
  position: absolute;
  top: -6px;
  right: -6px;
  min-width: 16px;
  height: 16px;
  padding: 0 3px;
  background: var(--accent);
  color: #fff;
  font: 600 10px/16px var(--f-mono);
  text-align: center;
  border-radius: 8px;
}
.fband {
  display: flex;
  flex-direction: column;
  gap: 0;
  margin-bottom: 16px;
}
.fband.on {
  background: var(--fbg, var(--panel));
  box-shadow: 0 0 0 100vmax var(--fbg, var(--panel));
  clip-path: inset(0 -100vmax);
}
.fband.on .fpanel {
  padding-top: 20px;
  padding-bottom: 16px;
}
.fband .fstat {
  padding: 10px 0;
}
.fpanel {
  display: flex;
  flex-direction: column;
  gap: 12px;
}
.fsearch {
  display: flex;
  align-items: center;
  gap: 10px;
  height: 42px;
  border: 1px solid var(--line);
  background: var(--panel);
  padding: 0 12px;
  color: var(--muted);
}
.fsearch svg {
  width: 15px;
  height: 15px;
  flex: 0 0 auto;
}
.fsearch input {
  flex: 1;
  border: 0;
  background: none;
  font: inherit;
  font-size: 13px;
  color: var(--ink);
  outline: none;
}
.fgrid {
  display: flex;
  flex-wrap: wrap;
  gap: 10px;
  align-items: flex-end;
}
.fsel {
  display: flex;
  flex-direction: column;
  gap: 3px;
}
.fsel span {
  font: 500 10.5px var(--f-mono);
  text-transform: uppercase;
  letter-spacing: 0.06em;
  color: var(--muted);
}
.fsel select {
  font: inherit;
  font-size: 12.5px;
  height: 34px;
  border: 1px solid var(--line);
  background: var(--panel);
  color: var(--ink);
  padding: 0 8px;
}
.fsel-check {
  justify-content: flex-end;
}
.chk {
  display: flex;
  align-items: center;
  gap: 6px;
  font-size: 12.5px;
  height: 34px;
  cursor: pointer;
  white-space: nowrap;
}
.freset {
  font: inherit;
  font-size: 12.5px;
  background: none;
  border: 1px solid var(--line);
  color: var(--muted);
  padding: 0 12px;
  height: 34px;
  cursor: pointer;
}
.freset:hover {
  color: var(--ink);
  border-color: var(--ink);
}
.fnote {
  font-size: 11.5px;
  color: var(--muted);
  max-width: 68ch;
  line-height: 1.6;
}
.fstat {
  display: flex;
  align-items: center;
  gap: 10px;
  flex-wrap: wrap;
  font: 500 12px var(--f-mono);
  color: var(--muted);
}
.fstat .num {
  color: var(--ink);
}
.fclr {
  font: inherit;
  font-size: 11.5px;
  background: none;
  border: 0;
  color: var(--accent);
  cursor: pointer;
  text-decoration: underline;
  padding: 0;
}
.fcopy {
  margin-left: auto;
  width: 26px;
  height: 26px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  background: none;
  border: 1px solid var(--line);
  color: var(--muted);
  cursor: pointer;
}
.fcopy svg {
  width: 13px;
  height: 13px;
}
.fcopy:hover {
  color: var(--ink);
  border-color: var(--ink);
}
.copied {
  font-size: 11.5px;
  color: var(--accent);
}
@media (max-width: 640px) {
  .fsel {
    flex: 1 1 calc(50% - 10px);
  }
  .freset {
    flex: 1 1 100%;
  }
}

/* Venue card: star / target / AIx-only note */
.vhead .star,
.vhead .target {
  margin-left: auto;
  width: 26px;
  height: 26px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  background: none;
  border: 0;
  color: var(--muted);
  cursor: pointer;
  flex: 0 0 auto;
}
.vhead .target {
  margin-left: 2px;
}
.vhead .star svg,
.vhead .target svg,
.target-badge svg {
  width: 16px;
  height: 16px;
}
.vhead .star.on {
  color: #d6a400;
}
.vhead .target.on {
  color: var(--accent);
}
.target-badge {
  margin-left: auto;
  color: var(--accent);
  display: inline-flex;
  align-items: center;
}
.aixnote {
  background: var(--ai-accent-soft);
  border-left: 2px solid var(--ai-accent);
  padding: 8px 10px;
  margin: 0 -10px;
}
.aixnote b {
  color: var(--ai-accent);
}

/* Map */
.mapwrap {
  position: relative;
  border: 1px solid var(--line);
  background: var(--panel);
}
.mapwrap svg {
  width: 100%;
  height: auto;
  display: block;
}
.mapbtns {
  position: absolute;
  top: 10px;
  right: 10px;
  display: flex;
  flex-direction: column;
  gap: 4px;
}
.mapbtns button {
  width: 28px;
  height: 28px;
  border: 1px solid var(--line);
  background: var(--panel);
  color: var(--ink);
  cursor: pointer;
  border-radius: 2px;
}
.maptip {
  position: absolute;
  pointer-events: none;
  background: var(--ink);
  color: var(--bg);
  font-size: 12px;
  padding: 4px 8px;
  border-radius: 2px;
  transform: translate(-50%, -130%);
  white-space: nowrap;
}
.maplegend {
  display: flex;
  flex-wrap: wrap;
  gap: 16px;
  align-items: center;
  font-size: 12px;
  color: var(--muted);
  margin-top: 10px;
}
.maplegend i {
  display: inline-block;
  width: 8px;
  height: 8px;
  border-radius: 50%;
  margin-right: 5px;
  vertical-align: middle;
}
.mapgrid {
  display: grid;
  grid-template-columns: 1.4fr 1fr;
  gap: 24px;
  margin-top: 24px;
}
@media (max-width: 860px) {
  .mapgrid {
    grid-template-columns: 1fr;
  }
}
.ctylist {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: 10px;
}
.ctylist li {
  font-size: 13px;
}
.ctylist .t {
  font-weight: 500;
}
.ctylist .num {
  font-family: var(--f-mono);
  color: var(--muted);
  margin-left: 8px;
}
.ctylist .bar {
  height: 3px;
  background: var(--line);
  margin: 4px 0;
}
.ctylist .bar span {
  display: block;
  height: 100%;
  background: var(--accent);
}
.ctylist .ents {
  font-size: 12px;
  color: var(--muted);
}
.watch {
  font-size: 12px;
  color: var(--muted);
  line-height: 1.7;
  margin-top: 8px;
}
</style>
