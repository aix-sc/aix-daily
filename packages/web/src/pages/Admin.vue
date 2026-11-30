<script setup lang="ts">
import { ref } from 'vue'
import { doc, setDoc, deleteDoc, serverTimestamp } from 'firebase/firestore'
import { db } from '@/firebase'
import { useAuth } from '@/composables/useAuth'

const { user, isAdmin, loading } = useAuth()

const newEmail = ref('')
const status = ref('')

async function grant() {
  const email = newEmail.value.trim().toLowerCase()
  if (!email) return
  await setDoc(doc(db, 'config', 'allowlist', 'emails', email), {
    grantedBy: user.value?.email,
    grantedAt: serverTimestamp(),
  })
  status.value = `${email} にプライベート機能を開放しました。`
  newEmail.value = ''
}

async function revoke(email: string) {
  await deleteDoc(doc(db, 'config', 'allowlist', 'emails', email))
  status.value = `${email} の権限を取り消しました。`
}
</script>

<template>
  <v-container v-if="!loading" style="max-width: 640px" class="py-8">
    <template v-if="isAdmin">
      <div class="d-flex align-center justify-space-between mb-4">
        <h1 class="text-h5">Admin — プライベート機能の招待</h1>
        <v-btn to="/admin/usage" variant="outlined" rounded="0" size="small">トークン使用量・推定費用</v-btn>
      </div>
      <v-form @submit.prevent="grant">
        <v-text-field v-model="newEmail" label="メールアドレス" placeholder="user@example.com" variant="outlined" density="comfortable" />
        <v-btn type="submit" color="primary" class="mt-2">招待する</v-btn>
      </v-form>
      <v-alert v-if="status" type="success" variant="tonal" class="mt-4" density="comfortable">{{ status }}</v-alert>
      <p class="text-caption text-medium-emphasis mt-6">
        ここで追加したメールアドレスのGoogleアカウントは、ログイン後にプライベート機能（研究目的でのベータ機能閲覧）を利用できます。
        取り消しは、Firebase コンソールの Firestore（<code>config/allowlist/emails/&lt;email&gt;</code>）からも行えます。
      </p>
    </template>
    <v-alert v-else type="warning" variant="tonal">このページは管理者のみ閲覧できます。</v-alert>
  </v-container>
</template>
