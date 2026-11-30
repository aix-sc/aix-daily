<script setup lang="ts">
/**
 * Admin-only: today's (and trailing-week) Gemini token usage and ESTIMATED
 * cost, aggregated from each digest doc's `usage` field (written by the
 * crawler Cloud Functions — see functions/src/lib/gemini.ts / pricing.ts).
 *
 * This is NOT a real GCP billing figure. It's token-count × a hardcoded
 * price table that can go stale (see functions/src/lib/pricing.ts for the
 * source/date and the 2027-01-01 rate change). Actual GCP billing data
 * would need Cloud Billing export to BigQuery, which isn't set up — see
 * the "実費用(GCP請求)" section below.
 *
 * Per the user's explicit instruction, cost figures are NEVER shown
 * anywhere outside pages gated by isAdmin — do not reuse this component's
 * data or formatting on a public-facing page.
 */
import { ref, computed, onMounted } from 'vue'
import { collection, getDocs, query, where } from 'firebase/firestore'
import { contentDb } from '@/firebase'
import { useAuth } from '@/composables/useAuth'

const { isAdmin, loading } = useAuth()

const SOURCES = ['hf', 'hn', 'lit', 'people', 'startup', 'home'] as const

interface UsageRow {
  docId: string
  source: string
  date: string
  model: string | null
  inputTokens: number
  outputTokens: number
  totalTokens: number
  estimatedCostUsd: number | null
  migrated: boolean
}

const rows = ref<UsageRow[]>([])
const fetching = ref(false)
const fetchError = ref('')
const daysBack = ref(7)

function todayJst(): string {
  const now = new Date()
  const jst = new Date(now.getTime() + 9 * 60 * 60 * 1000)
  return jst.toISOString().slice(0, 10)
}

function dateNDaysAgoJst(n: number): string {
  const now = new Date()
  const jst = new Date(now.getTime() + 9 * 60 * 60 * 1000 - n * 24 * 60 * 60 * 1000)
  return jst.toISOString().slice(0, 10)
}

async function fetchUsage() {
  fetching.value = true
  fetchError.value = ''
  rows.value = []
  try {
    // digests/{source}_{date} doc ids are predictable, so just targeted-get
    // the (sources × days) grid rather than a collection scan — far fewer
    // reads and no composite index needed.
    const dates: string[] = []
    for (let i = 0; i < daysBack.value; i++) dates.push(dateNDaysAgoJst(i))

    const { doc, getDoc } = await import('firebase/firestore')
    const results = await Promise.all(
      dates.flatMap((date) =>
        SOURCES.map(async (source) => {
          const docId = `${source}_${date}`
          const snap = await getDoc(doc(contentDb, 'digests', docId))
          if (!snap.exists()) return null
          const data = snap.data() as Record<string, unknown>
          const usage = data.usage as
            | { model?: string; inputTokens?: number; outputTokens?: number; totalTokens?: number; estimatedCostUsd?: number | null }
            | undefined
          if (!usage) return null // migrated old docs or a run with no usage recorded
          const row: UsageRow = {
            docId,
            source,
            date,
            model: usage.model ?? null,
            inputTokens: usage.inputTokens ?? 0,
            outputTokens: usage.outputTokens ?? 0,
            totalTokens: usage.totalTokens ?? 0,
            estimatedCostUsd: usage.estimatedCostUsd ?? null,
            migrated: data.migratedFrom === 'claude-artifact',
          }
          return row
        })
      )
    )
    rows.value = results.filter((r): r is UsageRow => r !== null).sort((a, b) => b.date.localeCompare(a.date) || a.source.localeCompare(b.source))
  } catch (err) {
    fetchError.value = err instanceof Error ? err.message : String(err)
  } finally {
    fetching.value = false
  }
}

const today = computed(() => todayJst())
const todayRows = computed(() => rows.value.filter((r) => r.date === today.value))

function sumTokens(list: UsageRow[]) {
  return list.reduce((acc, r) => acc + r.totalTokens, 0)
}
function sumCost(list: UsageRow[]): number | null {
  const withCost = list.filter((r) => r.estimatedCostUsd !== null)
  if (withCost.length === 0) return list.length === 0 ? 0 : null
  return withCost.reduce((acc, r) => acc + (r.estimatedCostUsd ?? 0), 0)
}

const todayTotalTokens = computed(() => sumTokens(todayRows.value))
const todayTotalCost = computed(() => sumCost(todayRows.value))
const periodTotalTokens = computed(() => sumTokens(rows.value))
const periodTotalCost = computed(() => sumCost(rows.value))

function fmtUsd(v: number | null): string {
  if (v === null) return '—'
  return `$${v.toFixed(4)}`
}

onMounted(() => {
  if (!loading.value && isAdmin.value) fetchUsage()
})
</script>

<template>
  <v-container v-if="!loading" style="max-width: 820px" class="py-8">
    <template v-if="isAdmin">
      <h1 class="text-h5 mb-1">Admin — トークン使用量・推定費用</h1>
      <p class="text-caption text-medium-emphasis mb-4">
        Geminiのトークン数 × functions/src/lib/pricing.ts の単価表から計算した<strong>推定値</strong>です。
        GCPの実際の請求額ではありません(下部「実費用」を参照)。
      </p>

      <v-alert v-if="fetchError" type="error" variant="tonal" class="mb-4" density="comfortable">
        {{ fetchError }}
      </v-alert>

      <v-row class="mb-4">
        <v-col cols="6" sm="3">
          <div class="text-caption mono text-medium-emphasis">今日のトークン数</div>
          <div class="text-h6 mono">{{ todayTotalTokens.toLocaleString() }}</div>
        </v-col>
        <v-col cols="6" sm="3">
          <div class="text-caption mono text-medium-emphasis">今日の推定費用</div>
          <div class="text-h6 mono">{{ fmtUsd(todayTotalCost) }}</div>
        </v-col>
        <v-col cols="6" sm="3">
          <div class="text-caption mono text-medium-emphasis">直近{{ daysBack }}日 トークン数</div>
          <div class="text-h6 mono">{{ periodTotalTokens.toLocaleString() }}</div>
        </v-col>
        <v-col cols="6" sm="3">
          <div class="text-caption mono text-medium-emphasis">直近{{ daysBack }}日 推定費用</div>
          <div class="text-h6 mono">{{ fmtUsd(periodTotalCost) }}</div>
        </v-col>
      </v-row>

      <div class="d-flex align-center mb-2" style="gap: 12px">
        <v-select
          v-model="daysBack"
          :items="[1, 3, 7, 14, 30]"
          label="表示期間(日)"
          density="compact"
          variant="outlined"
          style="max-width: 160px"
          hide-details
        />
        <v-btn :loading="fetching" variant="outlined" rounded="0" @click="fetchUsage">更新</v-btn>
      </div>

      <v-table density="compact">
        <thead>
          <tr>
            <th>日付</th>
            <th>ソース</th>
            <th>モデル</th>
            <th class="text-right">入力トークン</th>
            <th class="text-right">出力トークン</th>
            <th class="text-right">合計</th>
            <th class="text-right">推定費用</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="r in rows" :key="r.docId">
            <td class="mono">{{ r.date }}</td>
            <td class="mono">{{ r.source }}</td>
            <td class="mono">{{ r.model ?? '—' }}</td>
            <td class="text-right mono">{{ r.inputTokens.toLocaleString() }}</td>
            <td class="text-right mono">{{ r.outputTokens.toLocaleString() }}</td>
            <td class="text-right mono">{{ r.totalTokens.toLocaleString() }}</td>
            <td class="text-right mono">{{ fmtUsd(r.estimatedCostUsd) }}</td>
          </tr>
          <tr v-if="!fetching && rows.length === 0">
            <td colspan="7" class="text-center text-medium-emphasis py-4">
              この期間に usage 情報を持つダイジェストはありません(移植データには usage がないか、まだ新規生成が走っていません)。
            </td>
          </tr>
        </tbody>
      </v-table>

      <v-divider class="my-6" />

      <h2 class="text-subtitle-1 mb-2">実費用(GCP請求)</h2>
      <p class="text-body-2 text-medium-emphasis">
        現時点では未設定です。Cloud Billingの請求データをBigQueryへエクスポートする設定(GCPコンソール側、請求先アカウントの管理者権限が必要)を行えば、
        実際の請求額をここに表示するよう拡張できます。必要になったら教えてください。
      </p>
    </template>
    <v-alert v-else type="warning" variant="tonal">このページは管理者のみ閲覧できます。</v-alert>
  </v-container>
</template>
