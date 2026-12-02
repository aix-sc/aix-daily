<script setup lang="ts">
import { ref, computed, onMounted, onUnmounted, onErrorCaptured } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { useAuth, toggleItemMark } from '@/composables/useAuth'
import { signOut } from '@/firebase'
import { lang } from '@/composables/useLang'
import { scrolled } from '@/composables/useScrolled'
import { SOURCE_LABELS, type DigestSource } from '@/composables/useDigests'
import {
  calendarOpen,
  hasCalendar,
  calMonth,
  calAvail,
  calLoading,
  calMonthLabel,
  calDow,
  daysInMonth,
  calPrevMonth,
  calNextMonth,
  calNextDisabled,
  selectCalDate,
  selectedDate,
  onGoHome,
} from '@/composables/useCalendar'

const { user, profile, isAdmin, loading } = useAuth()
const route = useRoute()
const router = useRouter()

// Brand logo (signed-in) and the news icon both want "today's Home, reset
// to the Home tab" — if we're already on '/' that's a no-op route change,
// so ask Home.vue (via onGoHome) to reset its own activeTab/date instead of
// relying on a navigation that wouldn't remount it.
function goToTodayHome() {
  if (route.path === '/' && route.query.public !== '1') {
    onGoHome?.()
  } else {
    void router.push('/')
  }
}
function onBrandClick(e: MouseEvent) {
  if (!user.value) return // signed out: let the plain router-link go to '/' (already the public page)
  e.preventDefault()
  goToTodayHome()
}

// Close the calendar popover on any click outside it; selecting a date no
// longer closes it (see useCalendar.ts), so this is the only way it closes.
const calWrapEl = ref<HTMLElement | null>(null)
// Combined star/target panel — digest articles a user has personally
// saved (see Home.vue's per-card star button + useAuth.ts's
// toggleItemMark). Venue stars/targets stay on the Venue tab itself
// (they already have their own star/target UI there); this list is for
// the items that have nowhere else to live once you leave the day they
// appeared on.
const starWrapEl = ref<HTMLElement | null>(null)
const starPanelOpen = ref(false)
const starredItems = computed(() => profile.value?.starredItems ?? [])
function onDocClick(e: MouseEvent) {
  if (calendarOpen.value && calWrapEl.value && !calWrapEl.value.contains(e.target as Node)) {
    calendarOpen.value = false
  }
  if (starPanelOpen.value && starWrapEl.value && !starWrapEl.value.contains(e.target as Node)) {
    starPanelOpen.value = false
  }
}
onMounted(() => document.addEventListener('click', onDocClick, true))
onUnmounted(() => document.removeEventListener('click', onDocClick, true))

// ---- Render-error recovery: a crash inside the routed page (e.g. a bad
// tab) used to go to a blank screen with no way back. Catch it here, at
// the app's root, and show a small recoverable notice instead — "Back to
// Home" always works because it's a plain navigation, outside whatever
// just threw.
const crashed = ref<string | null>(null)
onErrorCaptured((err) => {
  console.error('[app-error]', err)
  crashed.value = err instanceof Error ? err.message : String(err)
  return false // stop propagation; we render the fallback below instead
})
function recoverHome() {
  crashed.value = null
  void router.push('/')
}
</script>

<template>
  <v-app class="aix-app">
    <header class="mast" :class="{ shrink: scrolled }">
      <div class="wrap">
        <div class="brand">
          <router-link to="/" class="brand-link" @click="onBrandClick">
            <svg class="logo" viewBox="0 0 300 300" role="img" aria-label="AIx{ }" xmlns="http://www.w3.org/2000/svg">
              <title>AIx{ }</title>
              <rect width="300" height="300" fill="url(#aixg)" />
              <path
                d="M79 170.1H52.8L46.6 186H31.1L60.5 108.6H71.9L100.5 186H84.8L79 170.1ZM74.9 158.1L65.5 130.7H65.3L57 158.1H74.9ZM119.678 110.6V186H104.978V110.6H119.678ZM174.069 138.9C175.802 140.633 176.902 142.167 177.369 143.5C177.902 144.833 177.869 146.133 177.269 147.4C176.735 148.667 175.669 150.1 174.069 151.7L142.169 183.9C140.635 185.433 139.235 186.467 137.969 187C136.702 187.6 135.402 187.633 134.069 187.1C132.802 186.567 131.302 185.5 129.569 183.9C127.902 182.167 126.802 180.633 126.269 179.3C125.802 177.967 125.869 176.667 126.469 175.4C127.069 174.067 128.102 172.667 129.569 171.2L161.469 138.9C163.935 136.567 166.035 135.367 167.769 135.3C169.502 135.167 171.602 136.367 174.069 138.9ZM129.569 138.9C131.235 137.233 132.702 136.167 133.969 135.7C135.302 135.167 136.602 135.167 137.869 135.7C139.202 136.233 140.635 137.3 142.169 138.9L174.069 171.2C175.602 172.733 176.669 174.133 177.269 175.4C177.869 176.667 177.935 177.967 177.469 179.3C177.002 180.633 175.869 182.167 174.069 183.9C172.335 185.567 170.835 186.633 169.569 187.1C168.302 187.633 167.035 187.6 165.769 187C164.569 186.467 163.135 185.433 161.469 183.9L129.569 151.7C128.035 150.167 126.969 148.767 126.369 147.5C125.835 146.233 125.802 144.933 126.269 143.6C126.802 142.2 127.902 140.633 129.569 138.9Z"
                fill="white"
                fill-opacity="0.85"
              />
              <path
                d="M179.35 162.7L180.85 153.1C191.65 149.95 193.9 142.15 196 129.1L200.35 101.05C202.3 88.9 211.9 80.8 216.4 80.8H227.35L225.55 91.9H219.55C214.15 91.9 213.4 96.4 212.35 103.3L207.85 131.65C205.15 149.2 194.5 156.7 192.25 157.9C194.05 159.1 202.3 166.6 199.6 184.3L195.1 212.5C193.9 219.4 193.3 223.9 198.7 223.9H204.7L202.9 235H191.95C187.45 235 180.55 226.9 182.35 214.75L186.85 186.85C188.95 173.65 189.1 165.85 179.35 162.7ZM266.89 153.1L265.39 162.7C254.74 165.85 252.49 173.65 250.39 186.85L245.89 214.75C244.09 226.9 234.49 235 229.99 235H219.04L220.84 223.9H226.84C232.24 223.9 232.84 219.4 234.04 212.5L238.54 184.3C241.24 166.6 251.89 159.1 253.99 157.9C252.34 156.7 244.09 149.2 246.79 131.65L251.29 103.3C252.34 96.4 253.09 91.9 247.69 91.9H241.69L243.49 80.8H254.44C258.94 80.8 265.84 88.9 263.89 101.05L259.54 129.1C257.44 142.15 257.29 149.95 266.89 153.1Z"
                fill="white"
                fill-opacity="0.85"
              />
              <defs>
                <linearGradient id="aixg" x1="-48" y1="275" x2="361" y2="81" gradientUnits="userSpaceOnUse">
                  <stop offset="0.145317" stop-color="#0085C7" />
                  <stop offset="0.644729" stop-color="#A80A56" />
                  <stop offset="1" stop-color="#BC18F2" />
                </linearGradient>
              </defs>
            </svg>
            <div class="titles">
              <h1>AIx Daily</h1>
              <span class="sub">AI動向を毎日1回把握</span>
            </div>
          </router-link>
          <div class="hctrl">
            <router-link
              :to="{ path: '/', query: { public: '1' } }"
              class="homebtn"
              :aria-label="lang === 'en' ? 'Home (signed-out top page)' : 'ホーム（サインアウト状態のトップ）'"
              :title="lang === 'en' ? 'Home (signed-out top page)' : 'ホーム（サインアウト状態のトップ）'"
            >
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                <path d="M3 11.5 12 4l9 7.5" />
                <path d="M5 10v9a1 1 0 0 0 1 1h4v-6h4v6h4a1 1 0 0 0 1-1v-9" />
              </svg>
            </router-link>

            <router-link
              v-if="!loading && user && profile?.approved"
              to="/"
              class="homebtn newsbtn"
              :aria-label="lang === 'en' ? 'Home (today)' : '本日のHome'"
              :title="lang === 'en' ? 'Home (today)' : '本日のHome'"
              @click.prevent="goToTodayHome"
            >
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                <path d="M4 5h12v14H4z" />
                <path d="M8 5v14M4 9h4M4 13h4M12 9h4M12 13h4M12 17h4" />
              </svg>
            </router-link>

            <button
              type="button"
              class="langbtn"
              :aria-label="lang === 'ja' ? 'Switch to English' : '日本語に切り替え'"
              :title="lang === 'ja' ? 'Switch to English' : '日本語に切り替え'"
              @click="lang = lang === 'ja' ? 'en' : 'ja'"
            >
              <span class="flag">{{ lang === 'ja' ? '🇯🇵' : '🇺🇸' }}</span>
            </button>

            <template v-if="!loading">
              <v-btn v-if="!user" to="/signin" variant="outlined" rounded="0" size="small">サインイン</v-btn>
              <template v-else>
                <v-chip v-if="profile && !profile.approved" size="small" variant="tonal" class="mono">承認待ち</v-chip>
                <v-btn v-else-if="!profile" to="/onboarding" variant="outlined" rounded="0" size="small">
                  登録を完了する
                </v-btn>
              </template>
            </template>

            <div v-if="!loading && user && profile?.approved" ref="starWrapEl" class="calwrap">
              <button
                type="button"
                class="menu calbtn"
                :aria-expanded="starPanelOpen"
                :aria-label="lang === 'en' ? 'Starred & targets' : 'スター・ターゲット'"
                :title="lang === 'en' ? 'Starred & targets' : 'スター・ターゲット'"
                @click="starPanelOpen = !starPanelOpen"
              >
                <svg viewBox="0 0 24 24" :fill="starredItems.length ? 'currentColor' : 'none'" stroke="currentColor" stroke-width="2" stroke-linejoin="round"><path d="m12 2 3.09 6.26L22 9.27l-5 4.87 1.18 6.88L12 17.77l-6.18 3.25L7 14.14 2 9.27l6.91-1.01z"/></svg>
                <i v-if="starredItems.length" class="fdot">{{ starredItems.length }}</i>
              </button>
              <div v-if="starPanelOpen" class="calpop starpop" role="dialog" :aria-label="lang === 'en' ? 'Starred & targets' : 'スター・ターゲット'">
                <div v-if="!starredItems.length" class="legend">
                  {{ lang === 'en' ? 'Nothing starred yet — star an article from any tab.' : 'まだ何も保存していません。各タブの記事にある☆から保存できます。' }}
                </div>
                <ul v-else class="starlist">
                  <li v-for="it in starredItems" :key="it.id">
                    <a :href="it.url" target="_blank" rel="noopener">{{ lang === 'en' ? (it.title_en || it.title) : it.title }}</a>
                    <span class="src">{{ SOURCE_LABELS[it.source as DigestSource] ?? it.source }}</span>
                    <div class="marks">
                      <button
                        type="button"
                        class="mk"
                        :class="{ on: it.kind === 'star' || it.kind === 'both' }"
                        :title="lang === 'en' ? 'Star' : 'スター'"
                        @click="toggleItemMark(it, 'star')"
                      >
                        <svg viewBox="0 0 24 24" fill="currentColor" width="13" height="13"><path d="m12 2 3.09 6.26L22 9.27l-5 4.87 1.18 6.88L12 17.77l-6.18 3.25L7 14.14 2 9.27l6.91-1.01z"/></svg>
                      </button>
                      <button
                        type="button"
                        class="mk"
                        :class="{ on: it.kind === 'target' || it.kind === 'both' }"
                        :title="lang === 'en' ? 'Target' : 'ターゲット'"
                        @click="toggleItemMark(it, 'target')"
                      >
                        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="13" height="13"><circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/><circle cx="12" cy="12" r="1"/></svg>
                      </button>
                    </div>
                  </li>
                </ul>
              </div>
            </div>

            <div v-if="hasCalendar" ref="calWrapEl" class="calwrap">
              <button
                type="button"
                class="menu calbtn"
                :aria-expanded="calendarOpen"
                :aria-label="calendarOpen ? 'カレンダーを閉じる' : 'カレンダーを開く'"
                :title="lang === 'en' ? 'Calendar' : 'カレンダー'"
                @click="calendarOpen = !calendarOpen"
              >
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                  <rect x="3" y="5" width="18" height="16" rx="2" />
                  <path d="M3 10h18M8 3v4M16 3v4" />
                </svg>
              </button>
              <div v-if="calendarOpen" class="calpop" role="dialog" aria-label="カレンダー">
                <div class="cal-head">
                  <button type="button" aria-label="前の月" @click="calPrevMonth">‹</button>
                  <b>{{ calMonthLabel }}</b>
                  <button type="button" aria-label="次の月" :disabled="calNextDisabled" @click="calNextMonth">›</button>
                </div>
                <div class="cal">
                  <span v-for="w in calDow" :key="w" class="dow">{{ w }}</span>
                  <template v-for="(d, i) in daysInMonth(calMonth)" :key="i">
                    <span v-if="!d"></span>
                    <button
                      v-else
                      type="button"
                      :class="{ has: calAvail[d], sel: d === selectedDate }"
                      :disabled="!calAvail[d]"
                      @click="selectCalDate(d)"
                    >
                      {{ Number(d.slice(8)) }}
                    </button>
                  </template>
                </div>
                <div v-if="calLoading" class="legend">読み込み中…</div>
              </div>
            </div>

            <v-menu v-if="!loading && user">
              <template #activator="{ props }">
                <v-avatar
                  v-bind="props"
                  :image="user.photoURL ?? undefined"
                  size="32"
                  style="cursor: pointer"
                  :title="user.displayName || (lang === 'en' ? 'Account menu' : 'アカウントメニュー')"
                />
              </template>
              <v-list>
                <v-list-item :title="user.displayName || user.email || user.phoneNumber || ''" :subtitle="profile?.email ?? ''" />
                <v-divider />
                <v-list-item :title="lang === 'en' ? 'Settings' : '設定'" to="/settings" />
                <v-list-item v-if="isAdmin" title="Admin" to="/admin" />
                <v-list-item title="ログアウト" @click="signOut" />
              </v-list>
            </v-menu>
          </div>
        </div>
      </div>
    </header>

    <v-main>
      <div v-if="crashed" class="crash-box">
        <p>{{ lang === 'en' ? 'Something went wrong showing this page.' : 'このページの表示でエラーが発生しました。' }}</p>
        <button type="button" @click="recoverHome">{{ lang === 'en' ? '← Back to Home' : '← ホームに戻る' }}</button>
      </div>
      <router-view v-else />
    </v-main>

    <v-footer border color="transparent" class="d-flex justify-center flex-wrap text-caption mono">
      <router-link to="/terms" class="mx-2">利用規約</router-link>
      <router-link to="/privacy" class="mx-2">プライバシーポリシー</router-link>
      <router-link to="/tokushoho" class="mx-2">特定商取引法に基づく表記</router-link>
      <span class="mx-2">AIx Project</span>
    </v-footer>
  </v-app>
</template>

<style scoped>
.aix-app {
  background: var(--bg);
  color: var(--ink);
}
.crash-box {
  max-width: 480px;
  margin: 80px auto;
  padding: 24px;
  text-align: center;
  border: 1px solid var(--line, #e3e3e6);
}
.crash-box p {
  margin: 0 0 16px;
}
.crash-box button {
  border: 1px solid var(--line, #e3e3e6);
  background: none;
  padding: 8px 16px;
  font: inherit;
  cursor: pointer;
}
:deep(.v-footer) {
  background: var(--bg) !important;
  border-color: var(--line) !important;
}
:deep(.v-footer a) {
  color: var(--muted);
  text-decoration: none;
}
:deep(.v-footer a:hover) {
  color: var(--ink);
}

/* ===== Global masthead — the AIx Daily Radar reproduction's header,
   promoted to the app's one and only top bar. Same "Swiss Minimal" theme
   tokens as Home.vue's drawer/page (duplicated here since this header now
   lives outside that component). */
.mast {
  --bg: #ffffff;
  --panel: #ffffff;
  --ink: #0a0a0a;
  --muted: #8a8a8a;
  --line: #f0f0f0;
  --accent: #0071c2;
  --accent-soft: #eaf3fb;
  --ai-accent: #bc18f2;
  --f-display: 'Geist', 'Noto Sans JP', 'Hiragino Sans', system-ui, sans-serif;
  --f-body: 'Geist', 'Noto Sans JP', 'Hiragino Sans', system-ui, sans-serif;
  --f-mono: 'Geist Mono', ui-monospace, SFMono-Regular, Menlo, monospace;
  --gut: 64px;
}
@media (prefers-color-scheme: dark) {
  .mast:not([data-theme='light']) {
    --bg: #0a0a0a;
    --panel: #0a0a0a;
    --ink: #f2f2f2;
    --muted: #8a8a8a;
    --line: #1c1c1c;
    --accent: #4aa3e8;
    --accent-soft: #10263a;
    --ai-accent: #d85cf5;
  }
}
@media (max-width: 760px) {
  .mast {
    --gut: 16px;
  }
}
.mast {
  background: var(--bg);
  color: var(--ink);
  font-family: var(--f-body);
  border-bottom: 1px solid var(--line);
  position: sticky;
  top: 0;
  z-index: 50;
}
.mast .wrap {
  max-width: 1280px;
  margin: 0 auto;
  padding-left: var(--gut);
  padding-right: var(--gut);
  padding-block: 0;
  min-height: 72px;
  display: flex;
  align-items: center;
  transition: min-height 0.15s ease;
}
.mast.shrink .wrap {
  min-height: 52px;
}
.mast.shrink .logo {
  width: 19px;
  height: 19px;
  flex-basis: 19px;
}
.mast.shrink .titles h1 {
  font-size: 13px;
}
.mast.shrink .titles .sub {
  display: none;
}
.mast a {
  color: inherit;
}
.brand {
  display: flex;
  align-items: center;
  gap: 14px;
  width: 100%;
}
.brand-link {
  display: flex;
  align-items: center;
  gap: 14px;
  text-decoration: none;
}
.logo {
  width: 24px;
  height: 24px;
  flex: 0 0 24px;
  border-radius: 6px;
}
.titles {
  display: flex;
  align-items: baseline;
  column-gap: 12px;
  row-gap: 2px;
  flex-wrap: wrap;
}
.titles h1 {
  font-family: var(--f-display);
  font-weight: 600;
  font-size: 15px;
  letter-spacing: -0.01em;
  margin: 0;
}
.titles .sub {
  font-size: 12px;
  color: var(--muted);
}
.hctrl {
  display: flex;
  align-items: center;
  gap: 8px;
  flex: 0 0 auto;
  margin-left: auto;
}
.homebtn {
  width: 36px;
  height: 36px;
  flex: 0 0 auto;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  color: var(--ink);
}
.homebtn:hover {
  color: var(--accent);
}
.homebtn svg {
  width: 19px;
  height: 19px;
}
.langbtn {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  height: 36px;
  font: inherit;
  font-size: 13px;
  font-weight: 500;
  background: none;
  color: var(--ink);
  border: 0;
  padding: 0 6px;
  cursor: pointer;
}
.langbtn:hover {
  color: var(--accent);
}
.flag {
  font-size: 16px;
  line-height: 1;
}
.menu {
  width: 36px;
  height: 36px;
  border: 0;
  background: none;
  cursor: pointer;
  display: flex;
  flex-direction: column;
  justify-content: center;
  align-items: center;
  gap: 4px;
  padding: 0;
}
.menu span {
  display: block;
  width: 18px;
  height: 2px;
  background: var(--ink);
}
.menu[aria-expanded='true'] span {
  background: var(--accent);
}
.calwrap {
  position: relative;
}
.calbtn {
  flex-direction: row;
  color: var(--ink);
  position: relative;
}
.calbtn svg {
  width: 20px;
  height: 20px;
}
.calbtn[aria-expanded='true'] {
  color: var(--accent);
}
/* Right-anchored popover sized to the calendar's own intrinsic width —
   never the full browser width. */
.calpop {
  position: absolute;
  top: calc(100% + 8px);
  right: 0;
  z-index: 30;
  width: max-content;
  min-width: 260px;
  background: var(--panel);
  border: 1px solid var(--line);
  box-shadow: 0 8px 24px rgba(0, 0, 0, 0.12);
  padding: 14px 16px 16px;
}
.calpop .cal-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  margin-bottom: 10px;
}
.calpop .cal-head b {
  font-family: var(--f-mono);
  font-size: 14px;
  white-space: nowrap;
}
.calpop .cal-head button {
  font: inherit;
  background: none;
  border: 1px solid var(--line);
  color: var(--ink);
  border-radius: 2px;
  width: 26px;
  height: 26px;
  cursor: pointer;
  flex: 0 0 auto;
}
.calpop .cal-head button:disabled {
  opacity: 0.4;
  cursor: default;
}
.calpop .cal {
  display: grid;
  grid-template-columns: repeat(7, 28px);
  gap: 3px;
  text-align: center;
}
.calpop .cal .dow {
  font-size: 11px;
  color: var(--muted);
  padding-bottom: 4px;
}
.calpop .cal button {
  font-family: var(--f-mono);
  font-size: 12px;
  aspect-ratio: 1;
  border: 1px solid transparent;
  border-radius: 2px;
  background: none;
  color: var(--muted);
  cursor: default;
  position: relative;
  padding: 0;
}
.calpop .cal button.has {
  color: var(--ink);
  cursor: pointer;
}
.calpop .cal button.has::after {
  content: '';
  position: absolute;
  left: 50%;
  bottom: 3px;
  width: 4px;
  height: 4px;
  margin-left: -2px;
  border-radius: 50%;
  background: var(--accent);
}
.calpop .cal button.sel.has::after {
  background: var(--bg);
}
.calpop .cal button.has:hover {
  border-color: var(--accent);
}
.calpop .cal button.sel {
  background: var(--ink);
  color: var(--bg);
}
.calpop .legend {
  margin-top: 10px;
  font-size: 11px;
  color: var(--muted);
}
@media (max-width: 480px) {
  .calpop {
    right: -16px;
  }
}

/* Header star/target panel — badge on the toggle button, popover list
   below it, same visual family as the calendar popover next to it. */
.fdot {
  position: absolute;
  top: 2px;
  right: 2px;
  min-width: 14px;
  height: 14px;
  padding: 0 3px;
  border-radius: 7px;
  background: var(--ai-accent, #bc18f2);
  color: #fff;
  font: 600 9.5px/14px var(--f-mono);
  text-align: center;
}
.starpop {
  width: 320px;
  max-width: calc(100vw - 32px);
}
.starpop .legend {
  margin: 0;
}
.starlist {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: 10px;
  max-height: 60vh;
  overflow-y: auto;
}
.starlist li {
  display: flex;
  align-items: center;
  gap: 8px;
}
.starlist a {
  flex: 1 1 auto;
  min-width: 0;
  font-size: 13px;
  text-decoration: none;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.starlist a:hover {
  text-decoration: underline;
}
.starlist .src {
  font-size: 10.5px;
  font-family: var(--f-mono);
  color: var(--muted);
  flex: 0 0 auto;
}
.starlist .marks {
  display: flex;
  gap: 2px;
  flex: 0 0 auto;
}
.starlist .mk {
  width: 24px;
  height: 24px;
  border: 1px solid var(--line);
  background: none;
  color: var(--muted);
  cursor: pointer;
  display: inline-flex;
  align-items: center;
  justify-content: center;
}
.starlist .mk.on {
  color: var(--ai-accent, #bc18f2);
  border-color: var(--ai-accent, #bc18f2);
}
</style>
