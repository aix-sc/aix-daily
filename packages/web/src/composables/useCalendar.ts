import { ref, computed } from 'vue'
import { lang } from './useLang'
import { dayHasData, todayJst } from './useDigests'

// The calendar now lives in the global masthead (App.vue) as a popover
// anchored to its own calendar-icon button, while the data it needs (which
// days have a digest, which month is showing) is driven by Home.vue, the
// only page that has a calendar to open. `hasCalendar` tells the masthead
// whether to even show the icon; `onSelectDate` is Home.vue's callback for
// "the user picked this day" (it loads that day's feed).

export const calendarOpen = ref(false)
export const hasCalendar = ref(false)

export const calMonth = ref('') // 'YYYY-MM'
export const calAvail = ref<Record<string, boolean>>({})
export const calLoading = ref(false)
export const selectedDate = ref<string | null>(null)

export let onSelectDate: ((d: string) => void) | null = null
export function setOnSelectDate(fn: ((d: string) => void) | null) {
  onSelectDate = fn
}

// Home.vue's callback for "go back to today's Home tab" — used by the
// masthead's brand logo and news icon (App.vue) so clicking them while
// already on '/' resets the open tab/date without a full remount.
export let onGoHome: (() => void) | null = null
export function setOnGoHome(fn: (() => void) | null) {
  onGoHome = fn
}

const WD_JA = ['日', '月', '火', '水', '木', '金', '土']
const WD_EN = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
const MON_EN = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

export const calMonthLabel = computed(() => {
  if (!calMonth.value) return ''
  const [y, m] = calMonth.value.split('-').map(Number)
  return lang.value === 'en' ? `${MON_EN[m - 1]} ${y}` : `${y}年 ${m}月`
})
export const calDow = computed(() => (lang.value === 'en' ? WD_EN.map((w) => w.slice(0, 2)) : WD_JA))

export function monthOf(d: string): string {
  return d.slice(0, 7)
}

export function daysInMonth(month: string): (string | null)[] {
  if (!month) return []
  const [y, m] = month.split('-').map(Number)
  const first = new Date(Date.UTC(y, m - 1, 1))
  const startDow = first.getUTCDay()
  const lastDate = new Date(Date.UTC(y, m, 0)).getUTCDate()
  const cells: (string | null)[] = Array(startDow).fill(null)
  for (let day = 1; day <= lastDate; day++) {
    cells.push(`${month}-${String(day).padStart(2, '0')}`)
  }
  return cells
}

export async function loadMonthAvailability(month: string) {
  calLoading.value = true
  try {
    const days = daysInMonth(month).filter((d): d is string => !!d && d <= todayJst() && !(d in calAvail.value))
    if (days.length) {
      const results = await Promise.all(days.map(async (d) => [d, await dayHasData(d)] as const))
      const next = { ...calAvail.value }
      for (const [d, ok] of results) next[d] = ok
      calAvail.value = next
    }
  } finally {
    calLoading.value = false
  }
}

function shiftMonth(month: string, delta: number): string {
  const [y, m] = month.split('-').map(Number)
  const d = new Date(Date.UTC(y, m - 1 + delta, 1))
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`
}
export function calPrevMonth() {
  calMonth.value = shiftMonth(calMonth.value, -1)
  void loadMonthAvailability(calMonth.value)
}
export function calNextMonth() {
  if (calMonth.value >= monthOf(todayJst())) return
  calMonth.value = shiftMonth(calMonth.value, 1)
  void loadMonthAvailability(calMonth.value)
}
export const calNextDisabled = computed(() => calMonth.value >= monthOf(todayJst()))

export function ensureCalMonth(d: string) {
  if (!calMonth.value) {
    calMonth.value = monthOf(d)
    void loadMonthAvailability(calMonth.value)
  }
  selectedDate.value = d
}

export function selectCalDate(d: string) {
  if (!calAvail.value[d]) return
  // Stay open after picking a date — only a click outside the popover
  // (handled in App.vue) closes it, so the user can keep stepping through
  // days without reopening the calendar each time.
  onSelectDate?.(d)
}
