<script setup lang="ts">
import { computed, onMounted, reactive, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import { useAuth, completeOnboarding, type AttributeKey } from '@/composables/useAuth'
import { linkGoogle, sendEmailLink, completeEmailLinkIfPresent } from '@/firebase'
import { ATTRIBUTE_ITEMS } from '@/content/attributes'

const { user, profile } = useAuth()
const router = useRouter()

const form = reactive({
  attribute: null as AttributeKey | null,
  affiliation: '',
  dob: '',
  howHeard: '',
})

// Persist the in-progress form across the email-confirmation round trip
// (clicking the link in Mail is a real page reload, so component state would
// otherwise be lost). Cleared once the onboarding submission succeeds.
const DRAFT_KEY = 'aix-daily-onboarding-draft'
function restoreDraft() {
  try {
    const raw = window.sessionStorage.getItem(DRAFT_KEY)
    if (!raw) return
    const saved = JSON.parse(raw) as Partial<typeof form>
    if (saved.attribute) form.attribute = saved.attribute
    if (saved.affiliation) form.affiliation = saved.affiliation
    if (saved.dob) form.dob = saved.dob
    if (saved.howHeard) form.howHeard = saved.howHeard
  } catch {
    // ignore malformed/unavailable storage
  }
}
function clearDraft() {
  try {
    window.sessionStorage.removeItem(DRAFT_KEY)
  } catch {
    // ignore
  }
}
watch(
  form,
  (v) => {
    try {
      window.sessionStorage.setItem(DRAFT_KEY, JSON.stringify(v))
    } catch {
      // ignore (private browsing, storage disabled, etc.)
    }
  },
  { deep: true },
)

type EmailStep = 'choose' | 'await-link' | 'done'
const emailStep = ref<EmailStep>('choose')
const emailInput = ref('')
const contactEmail = ref('')
const contactVia = ref<'google' | 'link' | ''>('')
const busy = ref(false)
const msg = ref<string | null>(null)
const submitting = ref(false)
const done = ref(false)

onMounted(async () => {
  restoreDraft()
  // Returning from the email confirmation link while mid-onboarding.
  try {
    const email = await completeEmailLinkIfPresent()
    if (email) {
      contactEmail.value = email
      contactVia.value = 'link'
      emailStep.value = 'done'
    }
  } catch (e) {
    msg.value = explain(e)
  }
  // Already linked Google from a previous attempt? Pick up its email.
  const googleEmail = user.value?.providerData.find((p) => p.providerId === 'google.com')?.email
  if (googleEmail && !contactEmail.value) {
    contactEmail.value = googleEmail
    contactVia.value = 'google'
    emailStep.value = 'done'
  }
})

function explain(e: unknown): string {
  const err = e as { code?: string; message?: string }
  console.error('[onboarding]', err.code, err.message)
  const known: Record<string, string> = {
    'auth/credential-already-in-use': 'このメールアドレス（または Google アカウント）は、別のアカウントで既に使われています。',
    'auth/popup-closed-by-user': 'ウィンドウが閉じられました。もう一度お試しください。',
  }
  return known[err.code ?? ''] ?? 'うまくいきませんでした。時間をおいて再度お試しください。'
}

async function connectGoogle() {
  msg.value = null
  busy.value = true
  try {
    const cred = await linkGoogle()
    contactEmail.value = cred.user.email ?? ''
    contactVia.value = 'google'
    emailStep.value = 'done'
  } catch (e) {
    msg.value = explain(e)
  } finally {
    busy.value = false
  }
}

async function sendConfirmLink() {
  msg.value = null
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(emailInput.value)) {
    msg.value = 'メールアドレスの形式をご確認ください。'
    return
  }
  busy.value = true
  try {
    await sendEmailLink(emailInput.value.trim(), '/onboarding')
    emailStep.value = 'await-link'
  } catch (e) {
    msg.value = explain(e)
  } finally {
    busy.value = false
  }
}

const canSubmit = computed(
  () => !!form.attribute && !!form.dob && emailStep.value === 'done' && !!contactEmail.value,
)

async function submit() {
  msg.value = null
  if (!canSubmit.value) {
    msg.value = '属性・生年月日・メールアドレス（または Google 接続）は必須です。'
    return
  }
  submitting.value = true
  try {
    await completeOnboarding({
      attribute: form.attribute!,
      affiliation: form.affiliation.trim(),
      dob: form.dob,
      howHeard: form.howHeard.trim(),
      email: contactEmail.value,
      emailVia: contactVia.value as 'google' | 'link',
    })
    clearDraft()
    done.value = true
  } catch (e) {
    msg.value = explain(e)
  } finally {
    submitting.value = false
  }
}

function goHome() {
  router.replace('/home')
}
</script>

<template>
  <section class="hero-wrap">
    <v-container style="max-width: 560px" class="py-10 py-md-16">
      <template v-if="profile">
        <!-- Already onboarded (e.g. reached this page directly); nothing to do here. -->
        <p class="note">登録手続きは完了しています。</p>
        <button type="button" class="btn-line mono mt-3" @click="goHome">トップへ戻る</button>
      </template>

      <template v-else-if="done">
        <p class="kicker mb-2">submitted</p>
        <h1 class="headline mb-4">お申し込みを受け付けました</h1>
        <p class="lead">内容を確認のうえ、管理者（高橋）が承認するとベータ機能がご利用いただけます。承認までしばらくお待ちください。</p>
        <button type="button" class="btn-solid mono mt-6" @click="goHome">トップへ戻る</button>
      </template>

      <template v-else>
        <p class="kicker mb-2">onboarding</p>
        <h1 class="headline mb-6">登録情報のご入力</h1>

        <form class="form-grid" @submit.prevent="submit">
          <v-select
            v-model="form.attribute"
            :items="ATTRIBUTE_ITEMS"
            item-title="title"
            item-value="value"
            label="属性 *"
            hide-details
          />
          <v-text-field v-model="form.affiliation" label="所属（任意）" hide-details />
          <v-text-field v-model="form.dob" label="生年月日 *" type="date" hide-details />
          <v-text-field v-model="form.howHeard" label="どこで知ったか（任意）" hide-details />

          <div class="email-block">
            <p class="section-label mono">メールアドレス（もしくは Google を承認） *</p>
            <template v-if="emailStep === 'done'">
              <p class="note">確認済み：{{ contactEmail }}（{{ contactVia === 'google' ? 'Google' : 'メールリンク' }}）</p>
            </template>
            <template v-else-if="emailStep === 'await-link'">
              <p class="note">{{ emailInput }} 宛に確認リンクを送りました。メールを開いてリンクをクリックすると、このページに戻ります。</p>
            </template>
            <template v-else>
              <div class="d-flex flex-wrap ga-2 mb-2">
                <button type="button" class="btn-line mono" :disabled="busy" @click="connectGoogle">Google を承認する</button>
              </div>
              <div class="d-flex ga-2 align-center">
                <v-text-field v-model="emailInput" label="メールアドレス" type="email" hide-details class="flex-grow-1" />
                <button type="button" class="btn-line mono" :disabled="busy" @click="sendConfirmLink">確認リンクを送る</button>
              </div>
            </template>
          </div>

          <button type="submit" class="btn-solid mono" :disabled="submitting || !canSubmit">
            {{ submitting ? '送信中…' : '完了' }}
          </button>
          <p class="fine">
            コラボレーションをご希望の方は<a href="mailto:hey@aix.sc?subject=AIx%20Daily%E3%81%A8%E3%81%AE%E3%82%B3%E3%83%A9%E3%83%9C%E3%83%AC%E3%83%BC%E3%82%B7%E3%83%A7%E3%83%B3%E3%81%AB%E3%81%A4%E3%81%84%E3%81%A6" target="_blank" rel="noopener">こちら</a>からご連絡ください。
          </p>
          <p v-if="msg" class="err">{{ msg }}</p>
        </form>
      </template>
    </v-container>
  </section>
</template>

<style scoped>
.hero-wrap { background: var(--bg); color: var(--ink); }
.headline { font-size: clamp(1.6rem, 3.4vw, 2.1rem); font-weight: 700; letter-spacing: -0.01em; }
.lead { color: var(--muted); font-size: 0.95rem; line-height: 1.8; }
.form-grid { display: flex; flex-direction: column; gap: 16px; }
.section-label { font-size: 0.72rem; text-transform: uppercase; letter-spacing: 0.06em; color: var(--muted); margin: 0 0 8px; }
.email-block { border: 1px solid var(--line); padding: 14px; }
.btn-solid { background: var(--ink); color: var(--bg); border: 1px solid var(--ink); padding: 14px 18px; cursor: pointer; }
.btn-solid:disabled { opacity: 0.5; cursor: default; }
.btn-line { background: none; color: var(--ink); border: 1px solid var(--line); padding: 10px 14px; cursor: pointer; }
.note { margin: 0; font-size: 13px; color: var(--muted); }
.fine { margin: 0; font-size: 11px; color: var(--muted); line-height: 1.7; }
.fine a { color: inherit; text-decoration: underline; }
.err { color: #c0392b; font-size: 13px; margin: 0; }
</style>
