<script setup lang="ts">
import { useAuth } from '@/composables/useAuth'
import { signInWithGoogle, signOut } from '@/firebase'

const { user, isAdmin, loading } = useAuth()
</script>

<template>
  <v-app class="aix-app">
    <v-app-bar flat border color="panel">
      <v-app-bar-title>
        <router-link to="/" class="text-decoration-none text-high-emphasis brand-mark">
          <img src="/favicon.svg" alt="" width="30" height="30" class="mr-3 brand-logo" />
          <span class="brand-text">AIx<i>{ }</i> Daily</span>
        </router-link>
      </v-app-bar-title>

      <v-spacer />

      <v-btn v-if="isAdmin" to="/admin" variant="text" rounded="0">Admin</v-btn>

      <template v-if="!loading">
        <v-btn v-if="!user" variant="outlined" rounded="0" @click="signInWithGoogle">Google でログイン</v-btn>
        <v-menu v-else>
          <template #activator="{ props }">
            <v-avatar v-bind="props" :image="user.photoURL ?? undefined" size="32" class="mr-4" style="cursor: pointer" />
          </template>
          <v-list>
            <v-list-item :title="user.displayName ?? ''" :subtitle="user.email ?? ''" />
            <v-divider />
            <v-list-item title="ログアウト" @click="signOut" />
          </v-list>
        </v-menu>
      </template>
    </v-app-bar>

    <v-main>
      <router-view />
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
:deep(.v-app-bar.bg-panel) {
  background: var(--bg) !important;
  border-color: var(--line) !important;
}
.brand-mark {
  display: inline-flex;
  align-items: center;
  color: var(--ink);
  font-weight: 600;
}
.brand-logo {
  border-radius: 7px;
  display: block;
  flex: 0 0 auto;
}
.brand-text {
  font-size: 1.05rem;
  font-weight: 700;
  letter-spacing: 0.01em;
}
.brand-text i {
  color: var(--accent);
  font-style: italic;
}
:deep(.v-footer a) {
  color: var(--muted);
  text-decoration: none;
}
:deep(.v-footer a:hover) {
  color: var(--ink);
}
</style>
