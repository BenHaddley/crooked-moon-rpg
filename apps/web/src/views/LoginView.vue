<script setup lang="ts">
import { ref } from "vue";
import { useRouter, useRoute } from "vue-router";
import { useAuthStore } from "../stores/auth.js";
import { ApiError } from "../api/client.js";

const auth = useAuthStore();
const router = useRouter();
const route = useRoute();

const email = ref("");
const password = ref("");
const error = ref<string | null>(null);
const submitting = ref(false);

async function handleSubmit() {
  error.value = null;
  submitting.value = true;
  try {
    await auth.login({ email: email.value, password: password.value });
    const redirect = typeof route.query.redirect === "string" ? route.query.redirect : "/characters";
    router.push(redirect);
  } catch (err) {
    error.value = err instanceof ApiError ? err.message : "Something went wrong";
  } finally {
    submitting.value = false;
  }
}
</script>

<template>
  <h1>Log in</h1>
  <form @submit.prevent="handleSubmit">
    <label>
      Email
      <input v-model="email" type="email" required autocomplete="email" />
    </label>
    <label>
      Password
      <input v-model="password" type="password" required autocomplete="current-password" />
    </label>
    <p v-if="error" class="error-text">{{ error }}</p>
    <button type="submit" :disabled="submitting">Log in</button>
  </form>
  <p class="muted">
    No account? <RouterLink :to="{ name: 'register' }">Register</RouterLink>
  </p>
</template>
