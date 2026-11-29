<script setup lang="ts">
import { useAuth } from '@/composables/useAuth'
import { signInWithGoogle, signOut } from '@/firebase'

const { user, isAdmin, loading } = useAuth()
</script>

<template>
  <v-app>
    <v-app-bar flat border>
      <v-app-bar-title>
        <router-link to="/" class="text-decoration-none text-high-emphasis">AIx Daily</router-link>
      </v-app-bar-title>

      <v-spacer />

      <v-btn v-if="isAdmin" to="/admin" variant="text">Admin</v-btn>

      <template v-if="!loading">
        <v-btn v-if="!user" variant="tonal" @click="signInWithGoogle">Google でログイン</v-btn>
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

    <v-footer border class="d-flex justify-center text-caption text-medium-emphasis">
      <router-link to="/terms" class="mx-2">利用規約</router-link>
      <router-link to="/privacy" class="mx-2">プライバシーポリシー</router-link>
      <router-link to="/tokushoho" class="mx-2">特定商取引法に基づく表記</router-link>
      <span class="mx-2">AIx Project</span>
    </v-footer>
  </v-app>
</template>
