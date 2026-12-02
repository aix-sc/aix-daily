<script setup lang="ts">
import { ref, onMounted, computed } from 'vue'
import { collection, getDocs, doc, updateDoc, serverTimestamp } from 'firebase/firestore'
import { db } from '@/firebase'
import { useAuth } from '@/composables/useAuth'
import { ATTRIBUTE_ITEMS } from '@/content/attributes'

const { user, isAdmin, loading } = useAuth()

interface Row {
  uid: string
  attribute: string
  affiliation: string
  dob: string
  howHeard: string
  email: string
  emailVia: string
  isMinor: boolean
  approved: boolean
  aixMember?: boolean
}

const rows = ref<Row[]>([])
const fetching = ref(true)
const status = ref('')

const attributeLabel = (v: string) => ATTRIBUTE_ITEMS.find((a) => a.value === v)?.title ?? v

async function fetchRows() {
  fetching.value = true
  const snap = await getDocs(collection(db, 'users'))
  rows.value = snap.docs.map((d) => ({ uid: d.id, ...(d.data() as Omit<Row, 'uid'>) }))
  fetching.value = false
}

const pending = computed(() => rows.value.filter((r) => !r.approved))
const approved = computed(() => rows.value.filter((r) => r.approved))

async function decide(uid: string, approve: boolean) {
  await updateDoc(doc(db, 'users', uid), {
    approved: approve,
    decidedAt: serverTimestamp(),
    decidedBy: user.value?.email ?? user.value?.uid,
  })
  status.value = approve ? `${uid} を承認しました。` : `${uid} を却下しました。`
  await fetchRows()
}

/** AIx member flag — separate from `approved` (general beta access): this
 *  one controls visibility of AIx's internal editorial notes/targets
 *  (e.g. the Venue tab's judgment text), see firestore.rules isAixMember(). */
async function setAixMember(uid: string, aixMember: boolean) {
  await updateDoc(doc(db, 'users', uid), { aixMember })
  status.value = aixMember ? `${uid} をAIxメンバーに設定しました。` : `${uid} のAIxメンバー設定を外しました。`
  await fetchRows()
}

onMounted(() => {
  if (!loading.value && isAdmin.value) fetchRows()
})
</script>

<template>
  <v-container v-if="!loading" style="max-width: 760px" class="py-8">
    <template v-if="isAdmin">
      <div class="d-flex align-center justify-space-between mb-4">
        <h1 class="text-h5">Admin — ベータ承認</h1>
        <v-btn to="/admin/usage" variant="outlined" rounded="0" size="small">トークン使用量・推定費用</v-btn>
      </div>
      <v-alert v-if="status" type="success" variant="tonal" class="mb-4" density="comfortable">{{ status }}</v-alert>

      <h2 class="text-subtitle-1 mb-2">承認待ち（{{ pending.length }}）</h2>
      <v-alert v-if="!fetching && pending.length === 0" type="info" variant="tonal" density="comfortable" class="mb-6">
        承認待ちの申し込みはありません。
      </v-alert>
      <v-card v-for="r in pending" :key="r.uid" variant="outlined" rounded="0" class="mb-3 pa-4">
        <div class="d-flex flex-wrap justify-space-between align-start ga-2">
          <div>
            <p class="mb-1"><strong>{{ r.email || '（メール未確認）' }}</strong> <span class="text-caption text-medium-emphasis">（{{ r.emailVia === 'google' ? 'Google' : 'メールリンク' }}）</span></p>
            <p class="text-caption text-medium-emphasis mb-1">
              属性：{{ attributeLabel(r.attribute) }}／所属：{{ r.affiliation || '（未記入）' }}／生年月日：{{ r.dob }}<span v-if="r.isMinor"> ・未成年（保護者同意の表明あり）</span>
            </p>
            <p class="text-caption text-medium-emphasis">どこで知ったか：{{ r.howHeard || '（未記入）' }}</p>
          </div>
          <div class="d-flex ga-2">
            <v-btn color="primary" rounded="0" size="small" @click="decide(r.uid, true)">承認</v-btn>
            <v-btn variant="outlined" rounded="0" size="small" @click="decide(r.uid, false)">却下</v-btn>
          </div>
        </div>
      </v-card>

      <h2 class="text-subtitle-1 mt-8 mb-2">承認済み（{{ approved.length }}）</h2>
      <v-card v-for="r in approved" :key="r.uid" variant="outlined" rounded="0" class="mb-3 pa-4">
        <div class="d-flex flex-wrap justify-space-between align-center ga-2">
          <div class="d-flex align-center ga-2">
            <p class="mb-0">{{ r.email || '（メール未確認）' }} — {{ attributeLabel(r.attribute) }}</p>
            <v-chip v-if="r.aixMember" size="small" variant="tonal" color="primary">AIxメンバー</v-chip>
          </div>
          <div class="d-flex ga-2">
            <v-btn
              variant="outlined"
              rounded="0"
              size="small"
              @click="setAixMember(r.uid, !r.aixMember)"
            >
              {{ r.aixMember ? 'AIxメンバーを外す' : 'AIxメンバーにする' }}
            </v-btn>
            <v-btn variant="outlined" rounded="0" size="small" @click="decide(r.uid, false)">取り消す</v-btn>
          </div>
        </div>
      </v-card>

      <p class="text-caption text-medium-emphasis mt-6">
        取り消し・承認は、Firebase コンソールの Firestore（<code>users/&lt;uid&gt;</code> の <code>approved</code>）からも行えます。「AIxメンバー」は同じドキュメントの
        <code>aixMember</code> を指し、Venueタブなど一部ページの内部メモ・ターゲット表示を切り替えます（一般の承認とは別扱いです）。
      </p>
    </template>
    <v-alert v-else type="warning" variant="tonal">このページは管理者のみ閲覧できます。</v-alert>
  </v-container>
</template>
