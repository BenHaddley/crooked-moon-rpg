import { defineStore } from "pinia";
import { ref } from "vue";
import type { User } from "@crooked-moon/schema";
import { api, ApiError } from "../api/client.js";

export const useAuthStore = defineStore("auth", () => {
  const user = ref<User | null>(null);
  const loaded = ref(false);

  async function fetchMe(): Promise<void> {
    try {
      user.value = await api.get<User>("/auth/me");
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        user.value = null;
      } else {
        throw err;
      }
    } finally {
      loaded.value = true;
    }
  }

  async function register(input: { email: string; password: string; displayName: string }): Promise<void> {
    user.value = await api.post<User>("/auth/register", input);
  }

  async function login(input: { email: string; password: string }): Promise<void> {
    user.value = await api.post<User>("/auth/login", input);
  }

  async function logout(): Promise<void> {
    await api.post("/auth/logout");
    user.value = null;
  }

  return { user, loaded, fetchMe, register, login, logout };
});
