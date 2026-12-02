<script setup lang="ts">
import { computed } from 'vue'
import { lang } from '@/composables/useLang'
import {
  ttsAllVoices,
  ttsVoicesForLangCode,
  ttsSelectedVoiceURIFor,
  ttsSetVoiceFor,
  ttsRateFor,
  ttsSetRateFor,
  type TtsLangCode,
} from '@/composables/useTts'

// Playback defaults for the read-aloud (TTS) feature, kept separately for
// Japanese and English. This page edits the same persisted state the
// bottom TTS bar's voice/speed controls use, so a change made here takes
// effect immediately, and a change made mid-playback from the bar shows up
// here too — there is only one copy of this state (useTts.ts), this page
// just exposes both languages at once regardless of which is playing.

const RATES = [0.75, 1, 1.25, 1.5, 2]

const langs: { code: TtsLangCode; title: string }[] = [
  { code: 'ja', title: '日本語' },
  { code: 'en', title: 'English' },
]

function voiceOptions(code: TtsLangCode) {
  return ttsVoicesForLangCode(code)
}

function selectedVoice(code: TtsLangCode) {
  return ttsSelectedVoiceURIFor(code) ?? ''
}

function onVoiceChange(code: TtsLangCode, e: Event) {
  const v = (e.target as HTMLSelectElement).value
  if (v) ttsSetVoiceFor(code, v)
}

function onRateChange(code: TtsLangCode, e: Event) {
  const v = Number((e.target as HTMLSelectElement).value)
  if (!Number.isNaN(v)) ttsSetRateFor(code, v)
}

const noVoicesYet = computed(() => ttsAllVoices.value.length === 0)
</script>

<template>
  <v-container style="max-width: 640px" class="py-8">
    <h1 class="text-h5 mb-1">{{ lang === 'en' ? 'Settings' : '設定' }}</h1>
    <p class="text-caption text-medium-emphasis mb-6">
      {{
        lang === 'en'
          ? 'These apply on this browser/device. They take effect immediately and also update if you change voice or speed from the read-aloud bar while something is playing.'
          : 'この端末・ブラウザに保存されます。変更はすぐに反映され、再生中に下部バーで音声・速度を変えた場合もここに反映されます。'
      }}
    </p>

    <h2 class="text-subtitle-1 mb-3">{{ lang === 'en' ? 'Read-aloud (voice & speed)' : '読み上げ（音声と速度）' }}</h2>

    <v-alert v-if="noVoicesYet" type="info" variant="tonal" density="comfortable" class="mb-4">
      {{
        lang === 'en'
          ? 'Loading the voices your browser offers… if this stays empty, your browser may not support read-aloud.'
          : 'ブラウザが提供する音声を読み込んでいます…このまま出ない場合、お使いのブラウザは読み上げに対応していない可能性があります。'
      }}
    </v-alert>

    <v-card v-for="l in langs" :key="l.code" variant="outlined" rounded="0" class="mb-4 pa-4">
      <h3 class="text-subtitle-2 mb-3">{{ l.title }}</h3>
      <div class="d-flex flex-wrap ga-4">
        <div style="min-width: 220px; flex: 1 1 260px">
          <label class="text-caption text-medium-emphasis d-block mb-1">{{ lang === 'en' ? 'Voice' : '音声' }}</label>
          <select
            class="setsel"
            :value="selectedVoice(l.code)"
            :disabled="voiceOptions(l.code).length === 0"
            @change="onVoiceChange(l.code, $event)"
          >
            <option v-for="v in voiceOptions(l.code)" :key="v.voiceURI" :value="v.voiceURI">{{ v.name }}</option>
          </select>
        </div>
        <div style="min-width: 140px">
          <label class="text-caption text-medium-emphasis d-block mb-1">{{ lang === 'en' ? 'Speed' : '速度' }}</label>
          <select class="setsel" :value="ttsRateFor(l.code)" @change="onRateChange(l.code, $event)">
            <option v-for="r in RATES" :key="r" :value="r">{{ r.toFixed(2) }}x</option>
          </select>
        </div>
      </div>
    </v-card>
  </v-container>
</template>

<style scoped>
.setsel {
  width: 100%;
  height: 40px;
  border: 1px solid var(--line, #d4d4d8);
  background: var(--panel, #fff);
  color: var(--ink, #18181a);
  padding: 0 10px;
  font: inherit;
}
</style>
