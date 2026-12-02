import { ref, computed } from 'vue'
import { lang } from './useLang'

// A simplified port of the original AIx Daily Radar artifact's Web Speech
// API read-aloud system: a headphone icon beside the page heading and each
// section heading toggles play/pause for that scope, and a persistent
// bottom bar offers pause/resume, skip-to-next-segment, a voice picker, a
// speed cycle and stop. Not ported from the original: the export/download
// menu beside the headphone and the auto-advance-across-tabs "read
// everything" mode.
//
// Voice and speed are kept separately per language (ja/en), persisted to
// localStorage, and editable from both the bottom TTS bar (affects the
// language currently playing) and the Settings page (affects either
// language, playing or not) — the two are the same underlying state, so a
// change made in one place is immediately reflected in the other.

export type TtsLangCode = 'ja' | 'en'

export const ttsKey = ref<string | null>(null)
export const ttsLabel = ref('')
export const ttsPaused = ref(false)
export const ttsActive = computed(() => ttsKey.value !== null)

function currentLangCode(): TtsLangCode {
  return lang.value === 'en' ? 'en' : 'ja'
}

// All voices the browser offers, refreshed whenever the browser (re)loads
// its voice list (it can arrive asynchronously, hence the 'voiceschanged'
// listener below).
export const ttsAllVoices = ref<SpeechSynthesisVoice[]>([])
const ttsVoiceURI = ref<Record<TtsLangCode, string | null>>({ ja: null, en: null })
const ttsRateByLang = ref<Record<TtsLangCode, number>>({ ja: 1.25, en: 1.25 })

// When the person hasn't picked a voice explicitly, prefer these by name
// (matched case-insensitively against whatever the platform calls them)
// before falling back to "first voice for this language". Kyoko and Karen
// are the requested ja/en defaults.
const DEFAULT_VOICE_NAME: Record<TtsLangCode, string> = { ja: 'Kyoko', en: 'Karen' }

const VOICE_PREF_KEY = 'aix-daily-tts-voice'
const RATE_PREF_KEY = 'aix-daily-tts-rate'

function loadVoicePrefs() {
  if (typeof window === 'undefined') return
  try {
    const raw = window.localStorage.getItem(VOICE_PREF_KEY)
    if (raw) {
      const parsed = JSON.parse(raw)
      if (parsed && typeof parsed === 'object') {
        ttsVoiceURI.value = { ja: parsed.ja ?? null, en: parsed.en ?? null }
      }
    }
  } catch {
    // ignore: localStorage can throw (private mode, blocked) — fall back
    // to the automatic pick below
  }
}
function saveVoicePrefs() {
  if (typeof window === 'undefined') return
  try {
    window.localStorage.setItem(VOICE_PREF_KEY, JSON.stringify(ttsVoiceURI.value))
  } catch {
    // ignore
  }
}
function loadRatePrefs() {
  if (typeof window === 'undefined') return
  try {
    const raw = window.localStorage.getItem(RATE_PREF_KEY)
    if (raw) {
      const parsed = JSON.parse(raw)
      if (parsed && typeof parsed === 'object') {
        ttsRateByLang.value = {
          ja: typeof parsed.ja === 'number' ? parsed.ja : 1.25,
          en: typeof parsed.en === 'number' ? parsed.en : 1.25,
        }
      }
    }
  } catch {
    // ignore
  }
}
function saveRatePrefs() {
  if (typeof window === 'undefined') return
  try {
    window.localStorage.setItem(RATE_PREF_KEY, JSON.stringify(ttsRateByLang.value))
  } catch {
    // ignore
  }
}
loadVoicePrefs()
loadRatePrefs()

let queue: string[] = []
let qi = 0

function supported(): boolean {
  return typeof window !== 'undefined' && 'speechSynthesis' in window
}

function refreshVoices() {
  if (!supported()) return
  const v = window.speechSynthesis.getVoices()
  if (v.length) ttsAllVoices.value = v
}
if (supported()) {
  refreshVoices()
  window.speechSynthesis.addEventListener('voiceschanged', refreshVoices)
}

/** The voices worth offering for a given language: same language prefix.
 *  Falls back to all voices if none match (rare, but keeps the picker from
 *  going empty on an odd platform/browser). */
export function ttsVoicesForLangCode(code: TtsLangCode): SpeechSynthesisVoice[] {
  const matching = ttsAllVoices.value.filter((v) => v.lang.toLowerCase().startsWith(code))
  return matching.length ? matching : ttsAllVoices.value
}

/** The voices worth offering for the language currently playing/displayed —
 *  kept for callers (the TTS bar) that only ever care about "now". */
export const ttsVoicesForLang = computed(() => ttsVoicesForLangCode(currentLangCode()))

function autoPickVoiceURI(code: TtsLangCode): string | null {
  const pool = ttsVoicesForLangCode(code)
  const wantName = DEFAULT_VOICE_NAME[code].toLowerCase()
  const byName = pool.find((v) => v.name.toLowerCase().includes(wantName))
  if (byName) return byName.voiceURI
  return pool[0]?.voiceURI ?? ttsAllVoices.value[0]?.voiceURI ?? null
}

/** The voice that will actually be used for `code`: the person's explicit
 *  pick if it still exists among the available voices, else the Kyoko/Karen
 *  default, else just the first voice for that language. */
export function ttsSelectedVoiceURIFor(code: TtsLangCode): string | null {
  const chosen = ttsVoiceURI.value[code]
  const pool = ttsVoicesForLangCode(code)
  if (chosen && pool.some((v) => v.voiceURI === chosen)) return chosen
  return autoPickVoiceURI(code) ?? pool[0]?.voiceURI ?? null
}

export const ttsSelectedVoiceURI = computed(() => ttsSelectedVoiceURIFor(currentLangCode()))

/** Set the voice for a specific language (used by the Settings page, which
 *  can edit either language regardless of which is currently displayed or
 *  playing). Restarts the current segment only if that language is the one
 *  actually playing right now. */
export function ttsSetVoiceFor(code: TtsLangCode, voiceURI: string) {
  ttsVoiceURI.value = { ...ttsVoiceURI.value, [code]: voiceURI }
  saveVoicePrefs()
  if (ttsKey.value && currentLangCode() === code) {
    window.speechSynthesis.cancel()
    speakNext()
  }
}

/** The bottom bar's voice picker: switch voices mid-playback — always the
 *  language currently playing. */
export function ttsSetVoice(voiceURI: string) {
  ttsSetVoiceFor(currentLangCode(), voiceURI)
}

/** The playback rate for a specific language (defaults to 1.25). */
export function ttsRateFor(code: TtsLangCode): number {
  return ttsRateByLang.value[code] ?? 1.25
}

/** The rate for the language currently playing/displayed — kept for
 *  callers (the TTS bar's speed badge) that only ever care about "now". */
export const ttsRate = computed(() => ttsRateFor(currentLangCode()))

/** Set the rate for a specific language (used by the Settings page).
 *  Restarts the current segment only if that language is playing now. */
export function ttsSetRateFor(code: TtsLangCode, rate: number) {
  ttsRateByLang.value = { ...ttsRateByLang.value, [code]: rate }
  saveRatePrefs()
  if (ttsKey.value && currentLangCode() === code) {
    window.speechSynthesis.cancel()
    speakNext()
  }
}

function pickVoice(): SpeechSynthesisVoice | undefined {
  if (!supported()) return undefined
  const voices = ttsAllVoices.value.length ? ttsAllVoices.value : window.speechSynthesis.getVoices()
  const uri = ttsSelectedVoiceURI.value
  if (uri) {
    const byUri = voices.find((v) => v.voiceURI === uri)
    if (byUri) return byUri
  }
  const want = currentLangCode()
  return voices.find((v) => v.lang.toLowerCase().startsWith(want)) ?? voices[0]
}

function speakNext() {
  if (qi >= queue.length) {
    ttsStop()
    return
  }
  const text = queue[qi]
  const u = new SpeechSynthesisUtterance(text)
  u.rate = ttsRateFor(currentLangCode())
  u.lang = lang.value === 'en' ? 'en-US' : 'ja-JP'
  const v = pickVoice()
  if (v) u.voice = v
  u.onend = () => {
    if (ttsKey.value === null) return
    qi += 1
    speakNext()
  }
  window.speechSynthesis.speak(u)
}

/** Start reading a new scope (a page or a single section) from the top. */
export function ttsStart(key: string, chunks: string[], label: string) {
  if (!supported()) return
  const filtered = chunks.map((c) => c.trim()).filter(Boolean)
  if (!filtered.length) return
  window.speechSynthesis.cancel()
  ttsKey.value = key
  ttsLabel.value = label
  ttsPaused.value = false
  queue = filtered
  qi = 0
  speakNext()
}

/** The headphone button's click handler: toggle play/pause if this scope is
 *  already playing, otherwise switch to reading it from the top. */
export function ttsToggle(key: string, chunks: string[], label: string) {
  if (ttsKey.value === key) {
    ttsTogglePause()
  } else {
    ttsStart(key, chunks, label)
  }
}

export function ttsTogglePause() {
  if (!supported() || !ttsKey.value) return
  if (ttsPaused.value) {
    window.speechSynthesis.resume()
    ttsPaused.value = false
  } else {
    window.speechSynthesis.pause()
    ttsPaused.value = true
  }
}

/** Skip to the next queued segment (e.g. from the heading to the body, or
 *  from one section's text to the next). */
export function ttsNext() {
  if (!supported() || !ttsKey.value) return
  window.speechSynthesis.cancel()
  qi += 1
  speakNext()
}

export function ttsStop() {
  if (supported()) window.speechSynthesis.cancel()
  ttsKey.value = null
  ttsLabel.value = ''
  ttsPaused.value = false
  queue = []
  qi = 0
}

const RATES = [0.75, 1, 1.25, 1.5, 2]
export function ttsSpeedCycle() {
  const code = currentLangCode()
  const cur = ttsRateFor(code)
  const i = RATES.indexOf(cur)
  const next = RATES[(i < 0 ? 0 : i + 1) % RATES.length] ?? 1.25
  ttsSetRateFor(code, next)
}
