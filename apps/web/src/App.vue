<script setup lang="ts">
import { ref, watch } from "vue";
import { useRoute, useRouter } from "vue-router";
import { useAuthStore } from "./stores/auth.js";

const auth = useAuthStore();
const router = useRouter();
const route = useRoute();

// Phone-width nav collapses into a dropdown; close it whenever the route
// changes so tapping a link doesn't leave the menu covering the new page.
const menuOpen = ref(false);
watch(() => route.fullPath, () => { menuOpen.value = false; });

async function handleLogout() {
  menuOpen.value = false;
  await auth.logout();
  router.push({ name: "login" });
}
</script>

<template>
  <div class="app-shell">
    <nav class="app-nav" v-if="auth.loaded">
      <RouterLink class="brand" to="/"><span class="brand-mark">♞</span>CROOKED MOON</RouterLink>
      <template v-if="auth.user">
        <button
          class="nav-toggle"
          type="button"
          :aria-expanded="menuOpen"
          aria-controls="app-nav-menu"
          :aria-label="menuOpen ? 'Close menu' : 'Open menu'"
          @click="menuOpen = !menuOpen"
        >{{ menuOpen ? "✕" : "☰" }}</button>
        <div id="app-nav-menu" class="app-nav-menu" :class="{ open: menuOpen }">
          <RouterLink :to="{ name: 'characters' }">Characters</RouterLink>
          <RouterLink :to="{ name: 'campaigns' }">Campaigns</RouterLink>
          <RouterLink :to="{ name: 'compendium' }">Compendium</RouterLink>
          <div class="spacer" />
          <span class="user">{{ auth.user.displayName }}⌄</span>
          <span class="nav-icon" title="Notifications">♧</span>
          <RouterLink class="nav-icon" :to="{ name: 'settings-asset-libraries' }" title="Settings">⚙<span class="nav-menu-text"> Settings</span></RouterLink>
          <button class="link nav-avatar" title="Log out" @click="handleLogout">{{ auth.user.displayName.slice(0, 1).toUpperCase() }}<span class="nav-menu-text"> Log out</span></button>
        </div>
      </template>
    </nav>
    <div v-if="menuOpen" class="nav-scrim" @click="menuOpen = false" />
    <main class="app-main" :class="{ wide: $route.meta.wide, workspace: $route.meta.workspace }">
      <RouterView v-if="auth.loaded" v-slot="{ Component, route }">
        <!-- Path + query, deliberately not the hash - a plain in-page
             anchor (e.g. CampaignDetailView's "#quests"/"#journal" tab
             row) only changes the hash, and re-keying on that forced a
             full remount of the routed view (refetching everything,
             losing scroll position) for what should just be a scroll. -->
        <component :is="Component" :key="route.path + JSON.stringify(route.query)" />
      </RouterView>
    </main>
  </div>
</template>
