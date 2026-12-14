<script setup lang="ts">
import { useRouter } from "vue-router";
import { useAuthStore } from "./stores/auth.js";

const auth = useAuthStore();
const router = useRouter();

async function handleLogout() {
  await auth.logout();
  router.push({ name: "login" });
}
</script>

<template>
  <div class="app-shell">
    <nav class="app-nav" v-if="auth.loaded">
      <RouterLink class="brand" to="/"><span class="brand-mark">♞</span>CROOKED MOON</RouterLink>
      <template v-if="auth.user">
        <RouterLink :to="{ name: 'characters' }">Characters</RouterLink>
        <RouterLink :to="{ name: 'campaigns' }">Campaigns</RouterLink>
        <RouterLink :to="{ name: 'compendium' }">Compendium</RouterLink>
        <div class="spacer" />
        <span class="user">{{ auth.user.displayName }}⌄</span>
        <span class="nav-icon" title="Notifications">♧</span>
        <RouterLink class="nav-icon" :to="{ name: 'settings-asset-libraries' }" title="Settings">⚙</RouterLink>
        <button class="link nav-avatar" title="Log out" @click="handleLogout">{{ auth.user.displayName.slice(0, 1).toUpperCase() }}</button>
      </template>
    </nav>
    <main class="app-main" :class="{ wide: $route.meta.wide, workspace: $route.meta.workspace }">
      <RouterView v-if="auth.loaded" v-slot="{ Component, route }">
        <!-- Path + query, deliberately not the hash - a plain in-page
             anchor (e.g. CampaignDetailView's "#village"/"#quests" tab
             row) only changes the hash, and re-keying on that forced a
             full remount of the routed view (refetching everything,
             losing scroll position) for what should just be a scroll. -->
        <component :is="Component" :key="route.path + JSON.stringify(route.query)" />
      </RouterView>
    </main>
  </div>
</template>
