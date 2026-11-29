<script setup lang="ts">
import { useAuth } from '@/composables/useAuth'
import { signInWithGoogle } from '@/firebase'

const { user, loading } = useAuth()

const features = [
  {
    label: '収集',
    title: '公開情報を毎日収集',
    body: 'AI・研究・スタートアップ等の公開メタデータ（タイトル・リンク・要約等）を、毎日自動で収集します。',
  },
  {
    label: '可視化',
    title: '研究目的で集計・可視化',
    body: '収集したメタデータを集計・分析し、傾向や重要な動きを研究目的で見やすく可視化します。',
  },
  {
    label: '出典',
    title: '出典を明記',
    body: '本文は保存せず、リンクと出典を明記した要約のみを扱います。詳細はプライバシーポリシーを参照してください。',
  },
]
</script>

<template>
  <div class="hero-wrap">
    <v-container style="max-width: 880px" class="py-12 py-md-16">
      <p class="kicker mb-3">AIx{ } Project — Daily Intelligence</p>
      <h1 class="headline mb-5">
        AI・研究の「いま」を、<br class="d-none d-sm-block" />
        日次で可視化する。
      </h1>
      <p class="lede mb-8">
        AIx Daily は、AI・研究・スタートアップ等に関する公開情報のメタデータを収集・集計・分析し、研究目的で日次可視化するウェブサイトです。
        本文は保存せず、出典へのリンクを明記したうえで要約します。
      </p>

      <div class="d-flex flex-wrap ga-3 mb-2">
        <v-btn
          v-if="!loading && !user"
          size="large"
          variant="flat"
          rounded="0"
          class="mono btn-primary"
          @click="signInWithGoogle"
        >
          Google でログインして始める
        </v-btn>
        <v-btn to="/terms" variant="text" rounded="0" class="mono text-medium-emphasis">
          利用規約を読む
        </v-btn>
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

    <v-divider />

    <v-container style="max-width: 880px" class="py-8">
      <p class="text-caption mono" style="color: var(--muted)">
        本サイトは現在準備中です。詳細は
        <router-link to="/terms">利用規約</router-link>
        および
        <router-link to="/privacy">プライバシーポリシー</router-link>
        をご覧ください。
      </p>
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
</style>
