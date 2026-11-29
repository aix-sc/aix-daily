<script setup lang="ts">
import { computed } from 'vue'
import { marked } from 'marked'

const props = defineProps<{ content: string }>()
const html = computed(() => marked.parse(props.content, { async: false }) as string)
</script>

<template>
  <div class="markdown-body" v-html="html" />
</template>

<style scoped>
.markdown-body :deep(h1) {
  font-size: 1.75rem;
  font-weight: 700;
  margin: 0 0 1.25rem;
}
.markdown-body :deep(h2) {
  font-size: 1.2rem;
  font-weight: 700;
  margin: 2rem 0 0.75rem;
}
.markdown-body :deep(h3) {
  font-size: 1.05rem;
  font-weight: 700;
  margin: 1.5rem 0 0.5rem;
}
.markdown-body :deep(p) {
  margin: 0 0 1rem;
  line-height: 1.9;
}
.markdown-body :deep(ul) {
  margin: 0 0 1rem 1.25rem;
  padding: 0;
}
.markdown-body :deep(li) {
  margin-bottom: 0.4rem;
  line-height: 1.8;
}
.markdown-body :deep(strong) {
  font-weight: 700;
}
</style>
