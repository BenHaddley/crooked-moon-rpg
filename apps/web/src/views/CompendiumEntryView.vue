<script setup lang="ts">
import { onMounted, ref, watch } from "vue";
import type { CompendiumEntry } from "@crooked-moon/schema";
import { api, ApiError } from "../api/client.js";
import EntryDetail from "../components/compendium/EntryDetail.vue";
import { loadCompendium } from "../components/compendium/compendium.js";

// Standalone page for a single compendium entry. The compendium browser
// (CompendiumView) shows the same EntryDetail in its side pane.
const props = defineProps<{ type: string; slug: string }>();

const entry = ref<CompendiumEntry | null>(null);
const loading = ref(true);
const error = ref<string | null>(null);

async function load() {
  loading.value = true;
  error.value = null;
  try {
    entry.value = await api.get<CompendiumEntry>(`/compendium/${encodeURIComponent(props.type)}/${encodeURIComponent(props.slug)}`);
  } catch (err) {
    entry.value = null;
    error.value = err instanceof ApiError ? err.message : "Couldn't reach the server.";
  } finally {
    loading.value = false;
  }
}

onMounted(() => {
  // The full index lets cross-references (spells, classes, conditions) link.
  void loadCompendium().catch(() => undefined);
  void load();
});
watch(() => [props.type, props.slug], load);
</script>

<template>
  <div class="entry-page">
    <RouterLink :to="{ name: 'compendium' }" class="muted back">← Compendium</RouterLink>
    <p v-if="loading" class="muted">Loading…</p>
    <p v-else-if="error" class="error-text">{{ error }}</p>
    <div v-else-if="entry" class="card entry-card">
      <EntryDetail :entry="entry" />
    </div>
  </div>
</template>

<style scoped>
.entry-page { max-width: 860px; margin: 0 auto; }
.back { display: inline-block; margin-bottom: 0.8rem; text-decoration: none; }
.entry-card { padding: 1.3rem 1.4rem; }
@media (max-width: 600px) {
  .entry-card { padding: 1rem; }
}
</style>
