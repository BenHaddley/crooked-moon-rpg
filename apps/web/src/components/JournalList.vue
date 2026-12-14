<script setup lang="ts">
import { ref, onMounted } from "vue";
import type { JournalEntry, JournalVisibility } from "@crooked-moon/schema";
import { api, ApiError } from "../api/client.js";

const props = defineProps<{ campaignId: string; isGm: boolean }>();

const entries = ref<JournalEntry[]>([]);
const loading = ref(true);
const loadError = ref<string | null>(null);
const creating = ref(false);
const title = ref("");
const body = ref("");
const visibility = ref<JournalVisibility>("all");

async function load() {
  loading.value = true;
  loadError.value = null;
  try {
    entries.value = await api.get<JournalEntry[]>(`/campaigns/${props.campaignId}/journal`);
  } catch (err) {
    loadError.value = err instanceof ApiError ? err.message : "Couldn't reach the server.";
  } finally {
    loading.value = false;
  }
}
onMounted(load);

async function handleCreate() {
  await api.post(`/campaigns/${props.campaignId}/journal`, {
    title: title.value,
    body: body.value,
    visibility: visibility.value,
  });
  title.value = "";
  body.value = "";
  visibility.value = "all";
  creating.value = false;
  await load();
}
</script>

<template>
  <div class="card">
    <div style="display: flex; align-items: center; justify-content: space-between">
      <h3 style="margin: 0">Journal</h3>
      <button v-if="isGm" class="secondary" @click="creating = !creating">{{ creating ? "Cancel" : "+ Add" }}</button>
    </div>

    <form v-if="creating" @submit.prevent="handleCreate" style="margin-top: 0.75rem">
      <label>
        Title
        <input v-model="title" type="text" required />
      </label>
      <label>
        Entry
        <textarea v-model="body" rows="4" required />
      </label>
      <label>
        Visibility
        <select v-model="visibility">
          <option value="all">Everyone</option>
          <option value="gm_only">GM only</option>
        </select>
      </label>
      <button type="submit">Add Entry</button>
    </form>

    <p v-if="loading" class="muted">Loading journal…</p>
    <p v-else-if="loadError" class="error-text">⚠ {{ loadError }} <button class="secondary" @click="load">Retry</button></p>
    <p v-else-if="entries.length === 0" class="muted">No journal entries yet.</p>
    <div v-for="entry in entries" :key="entry.id" style="margin-top: 1rem; padding-top: 0.75rem; border-top: 1px solid var(--border)">
      <div style="display: flex; align-items: center; gap: 0.5rem">
        <strong>{{ entry.title }}</strong>
        <span v-if="entry.visibility === 'gm_only'" class="badge">GM only</span>
      </div>
      <p style="white-space: pre-line">{{ entry.body }}</p>
    </div>
  </div>
</template>
