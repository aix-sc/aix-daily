<script setup lang="ts">
import { computed, ref, watch, onMounted } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { useAuth, fetchProfileOnce } from '@/composables/useAuth'
import {
  sendPhoneCode,
  signInWithGoogle,
  completeEmailLinkIfPresent,
  sendEmailLink,
} from '@/firebase'
import { COUNTRIES, maskPhone, toE164, type Country } from '@/lib/phone'

const { user } = useAuth()
const route = useRoute()
const router = useRouter()

/** One component for /signup and /signin (route meta.mode) — the phone flow is identical, only the copy/consent text differs. */
const mode = computed<'up' | 'in'>(() => (route.meta.mode === 'signin' ? 'in' : 'up'))
const other = computed(() => ({ path: mode.value === 'up' ? '/signin' : '/signup', query: route.query }))

type Method = 'phone' | 'email' | 'google' | null
const method = ref<Method>(mode.value === 'up' ? 'phone' : null)
watch(mode, () => {
  method.value = mode.value === 'up' ? 'phone' : null
  step.value = 'enter'
  code.value = ''
  msg.value = null
})

const phone = ref('')
const country = ref<Country>(COUNTRIES[0])
const example = computed(() => country.value.example)
const code = ref('')
const e164 = ref<string | null>(null)
const confirmation = ref<import('firebase/auth').ConfirmationResult | null>(null)
const step = ref<'enter' | 'code'>('enter')
const busy = ref(false)
const msg = ref<string | null>(null)
const emailInput = ref('')
const emailSent = ref(false)

async function goNext() {
  const u = user.value
  if (!u) return
  const profile = await fetchProfileOnce(u.uid)
  await router.replace(profile ? String(route.query.next || '/home') : '/onboarding')
}

function explain(e: unknown): string {
  const err = e as { code?: string; message?: string }
  const code = err.code ?? ''
  console.error('[auth]', code, err.message)
  const known: Record<string, string> = {
    'auth/invalid-phone-number': '電話番号の形式をご確認ください。',
    'auth/too-many-requests': '試行が多すぎます。しばらくしてからお試しください。',
    'auth/invalid-verification-code': '確認コードが違います。',
    'auth/code-expired': '確認コードの有効期限が切れました。もう一度送信してください。',
    'auth/popup-closed-by-user': 'ウィンドウが閉じられました。もう一度お試しください。',
    'auth/network-request-failed': '通信に失敗しました。接続を確認して、もう一度お試しください。',
    'auth/invalid-credential': 'リンクが無効か、有効期限が切れています。もう一度お試しください。',
  }
  if (code === 'auth/internal-error' && (err.message ?? '').includes('PHONE_SIGNUP_REQUIRED')) {
    return 'このアカウント（Google / メール）はまだ登録されていません。はじめての方は、まず電話番号でサインアップしてください。'
  }
  return known[code] ?? `うまくいきませんでした。時間をおいて再度お試しください。(${code || 'unknown'})`
}

async function sendPhone() {
  msg.value = null
  e164.value = toE164(phone.value, country.value.dial)
  if (!e164.value) {
    msg.value = '電話番号の形式をご確認ください。'
    return
  }
  busy.value = true
  try {
    confirmation.value = await sendPhoneCode(e164.value, 'recaptcha-container')
    step.value = 'code'
  } catch (e) {
    msg.value = explain(e)
  } finally {
    busy.value = false
  }
}

async function confirmPhone() {
  msg.value = null
  if (!/^\d{6}$/.test(code.value.trim()) || !confirmation.value) {
    msg.value = '6 桁の確認コードを入力してください。'
    return
  }
  busy.value = true
  try {
    await confirmation.value.confirm(code.value.trim())
    await goNext()
  } catch (e) {
    msg.value = explain(e)
  } finally {
    busy.value = false
  }
}

async function google() {
  msg.value = null
  busy.value = true
  try {
    await signInWithGoogle()
    await goNext()
  } catch (e) {
    msg.value = explain(e)
  } finally {
    busy.value = false
  }
}

async function sendEmail() {
  msg.value = null
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(emailInput.value)) {
    msg.value = 'メールアドレスの形式をご確認ください。'
    return
  }
  busy.value = true
  try {
    await sendEmailLink(emailInput.value.trim())
    emailSent.value = true
  } catch (e) {
    msg.value = explain(e)
  } finally {
    busy.value = false
  }
}

// If this page was opened from an email sign-in link, redeem it immediately.
onMounted(async () => {
  try {
    const email = await completeEmailLinkIfPresent()
    if (email) await goNext()
  } catch (e) {
    msg.value = explain(e)
  }
})
</script>

<template>
  <section class="hero-wrap">
    <v-container style="max-width: 560px" class="py-10 py-md-16">
      <p class="kicker mb-2">{{ mode === 'up' ? 'sign up' : 'sign in' }}</p>
      <h1 class="headline mb-6">{{ mode === 'up' ? 'サインアップ' : 'サインイン' }}</h1>

      <template v-if="mode === 'up'">
        <form class="form-grid" @submit.prevent="step === 'enter' ? sendPhone() : confirmPhone()">
          <template v-if="step === 'enter'">
            <div class="phone-row">
              <v-select
                v-model="country"
                :items="COUNTRIES"
                item-title="dial"
                return-object
                label="国・地域"
                class="cc"
                hide-details
              />
              <v-text-field v-model="phone" label="電話番号" type="tel" :placeholder="example" hide-details class="num" />
            </div>
            <button type="submit" class="btn-solid mono" :disabled="busy">
              {{ busy ? '送信中…' : '電話番号でサインアップする（無料）' }}
            </button>
            <p class="fine">
              「サインアップ」を押すと、<router-link to="/terms" target="_blank">利用規約</router-link>と<router-link to="/privacy" target="_blank">個人情報保護方針</router-link>（アクセス解析を含む）に同意したものとみなします。すでにアカウントをお持ちの方は、<router-link :to="other">こちらからサインイン</router-link>してください。電話番号は、本人確認と、ベータ期間中のご意見の伺い（お電話でのヒアリングを含む）のためのご連絡にのみ使用します。SMS の受信に通信料がかかる場合があります。
            </p>
          </template>
          <template v-else>
            <p class="note">{{ maskPhone(e164 || '') }} に確認コードを送りました。</p>
            <v-text-field v-model="code" label="確認コード（6 桁）" inputmode="numeric" maxlength="6" />
            <div class="row-btns">
              <button type="submit" class="btn-solid mono" :disabled="busy">{{ busy ? '確認中…' : '確認して登録する' }}</button>
              <button type="button" class="btn-line mono" :disabled="busy" @click="step = 'enter'; code = ''">番号を変える</button>
            </div>
          </template>
        </form>
      </template>

      <template v-else>
        <p class="lead mb-6">はじめての方は、<router-link :to="other">こちらからサインアップ</router-link>してください。</p>

        <div class="methods">
          <div class="method-card">
            <button type="button" class="method-head mono" @click="method = method === 'phone' ? null : 'phone'">電話番号でサインイン</button>
            <div v-if="method === 'phone'" class="method-body">
              <form @submit.prevent="step === 'enter' ? sendPhone() : confirmPhone()">
                <template v-if="step === 'enter'">
                  <div class="phone-row">
                    <v-select v-model="country" :items="COUNTRIES" item-title="dial" return-object label="国・地域" class="cc" hide-details />
                    <v-text-field v-model="phone" label="電話番号" type="tel" :placeholder="example" hide-details class="num" />
                  </div>
                  <button type="submit" class="btn-solid mono mt-3" :disabled="busy">{{ busy ? '送信中…' : '確認コードを送る' }}</button>
                </template>
                <template v-else>
                  <p class="note">{{ maskPhone(e164 || '') }} に確認コードを送りました。</p>
                  <v-text-field v-model="code" label="確認コード（6 桁）" inputmode="numeric" maxlength="6" />
                  <div class="row-btns">
                    <button type="submit" class="btn-solid mono" :disabled="busy">{{ busy ? '確認中…' : 'サインインする' }}</button>
                    <button type="button" class="btn-line mono" :disabled="busy" @click="step = 'enter'; code = ''">番号を変える</button>
                  </div>
                </template>
              </form>
            </div>
          </div>

          <div class="method-card">
            <button type="button" class="method-head mono" @click="method = method === 'email' ? null : 'email'">メールアドレスでサインイン</button>
            <div v-if="method === 'email'" class="method-body">
              <template v-if="!emailSent">
                <v-text-field v-model="emailInput" label="メールアドレス" type="email" hide-details />
                <button type="button" class="btn-solid mono mt-3" :disabled="busy" @click="sendEmail">{{ busy ? '送信中…' : '確認リンクを送る' }}</button>
                <p class="fine mt-2">オンボーディングでメールアドレスを登録済みの方のみサインインできます。確認リンクをメールで送りますので、受信したメール内のリンクを開いてください。</p>
              </template>
              <p v-else class="note">{{ emailInput }} 宛に確認リンクを送りました。メールを開いてリンクをクリックしてください。</p>
            </div>
          </div>

          <div class="method-card">
            <button type="button" class="method-head mono" @click="google">Google でサインイン</button>
            <p class="fine mt-2">オンボーディングで Google を接続した方のみ使えます。</p>
          </div>
        </div>
      </template>

      <p v-if="msg" class="err">{{ msg }}</p>
      <div id="recaptcha-container"></div>
    </v-container>
  </section>
</template>

<style scoped>
.hero-wrap { background: var(--bg); color: var(--ink); }
.headline { font-size: clamp(1.6rem, 3.4vw, 2.1rem); font-weight: 700; letter-spacing: -0.01em; }
.lead { color: var(--muted); font-size: 0.95rem; }
.form-grid { display: flex; flex-direction: column; gap: 14px; }
.phone-row { display: flex; gap: 10px; align-items: flex-start; }
.cc { flex: 0 0 120px; }
.num { flex: 1 1 auto; min-width: 0; }
.btn-solid { background: var(--ink); color: var(--bg); border: 1px solid var(--ink); padding: 14px 18px; cursor: pointer; }
.btn-solid:disabled { opacity: 0.5; cursor: default; }
.btn-line { background: none; color: var(--ink); border: 1px solid var(--line); padding: 14px 18px; cursor: pointer; }
.row-btns { display: flex; gap: 10px; flex-wrap: wrap; }
.fine { margin: 6px 0 0; font-size: 11px; color: var(--muted); line-height: 1.7; max-width: 520px; }
.fine a, .fine .router-link-active { color: inherit; text-decoration: underline; }
.note { margin: 0; font-size: 13px; color: var(--muted); }
.err { color: #c0392b; font-size: 13px; margin-top: 14px; }
.methods { display: flex; flex-direction: column; gap: 10px; }
.method-card { border: 1px solid var(--line); }
.method-head { display: block; width: 100%; text-align: left; background: none; border: 0; padding: 16px; font-size: 0.9rem; cursor: pointer; color: var(--ink); }
.method-body { padding: 0 16px 16px; display: flex; flex-direction: column; gap: 10px; }
</style>
