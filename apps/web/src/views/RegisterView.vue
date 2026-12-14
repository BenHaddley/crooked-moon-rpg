<script setup lang="ts">
import { ref } from "vue";
import { useRouter } from "vue-router";
import { useAuthStore } from "../stores/auth.js";
import { ApiError } from "../api/client.js";

const auth = useAuthStore();
const router = useRouter();

const email = ref("");
const password = ref("");
const displayName = ref("");
const error = ref<string | null>(null);
const submitting = ref(false);

async function handleSubmit() {
  error.value = null;
  submitting.value = true;
  try {
    await auth.register({ email: email.value, password: password.value, displayName: displayName.value });
    router.push({ name: "characters" });
  } catch (err) {
    error.value = err instanceof ApiError ? err.message : "Something went wrong";
  } finally {
    submitting.value = false;
  }
}
</script>

<template>
  <h1>Create an account</h1>
  <form @submit.prevent="handleSubmit">
    <label>
      Display name
      <input v-model="displayName" type="text" required autocomplete="nickname" />
    </label>
    <label>
      Email
      <input v-model="email" type="email" required autocomplete="email" />
    </label>
    <label>
      Password
      <input v-model="password" type="password" required minlength="8" autocomplete="new-password" />
    </label>
    <p v-if="error" class="error-text">{{ error }}</p>
    <button type="submit" :disabled="submitting">Register</button>
  </form>
  <p class="muted">
    Already have an account? <RouterLink :to="{ name: 'login' }">Log in</RouterLink>
  </p>
</template>
