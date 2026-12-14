<script setup lang="ts">
import { ref, onMounted } from "vue";
import type { Npc, PublicNpc } from "@crooked-moon/schema";
import { api, ApiError } from "../api/client.js";

const props = defineProps<{ campaignId: string; isGm: boolean }>();

const npcs = ref<(Npc | PublicNpc)[]>([]);
const loading = ref(true);
const loadError = ref<string | null>(null);
const creating = ref(false);
const name = ref("");
const description = ref("");
const isSecret = ref(false);

async function load() {
  loading.value = true;
  loadError.value = null;
  try {
    npcs.value = await api.get<(Npc | PublicNpc)[]>(`/campaigns/${props.campaignId}/npcs`);
  } catch (err) {
    loadError.value = err instanceof ApiError ? err.message : "Couldn't reach the server.";
  } finally {
    loading.value = false;
  }
}
onMounted(load);

async function handleCreate() {
  await api.post(`/campaigns/${props.campaignId}/npcs`, {
    name: name.value,
    description: description.value,
    isSecret: isSecret.value,
  });
  name.value = "";
  description.value = "";
  isSecret.value = false;
  creating.value = false;
  await load();
}
</script>

<template>
  <div class="card">
    <div style="display: flex; align-items: center; justify-content: space-between">
      <h3 style="margin: 0">NPCs</h3>
      <button v-if="isGm" class="secondary" @click="creating = !creating">{{ creating ? "Cancel" : "+ Add" }}</button>
    </div>

    <form v-if="creating" @submit.prevent="handleCreate" style="margin-top: 0.75rem">
      <label>
        Name
        <input v-model="name" type="text" required />
      </label>
      <label>
        Description
        <textarea v-model="description" rows="3" />
      </label>
      <label style="flex-direction: row; align-items: center; gap: 0.5rem">
        <input v-model="isSecret" type="checkbox" style="width: auto" />
        Secret (GM-only until revealed)
      </label>
      <button type="submit">Add NPC</button>
    </form>

    <p v-if="loading" class="muted">Loading NPCs…</p>
    <p v-else-if="loadError" class="error-text">⚠ {{ loadError }} <button class="secondary" @click="load">Retry</button></p>
    <p v-else-if="npcs.length === 0" class="muted">No NPCs yet.</p>
    <div v-for="npc in npcs" :key="npc.id" style="margin-top: 1rem; padding-top: 0.75rem; border-top: 1px solid var(--border)">
      <div style="display: flex; align-items: center; gap: 0.5rem">
        <strong>{{ npc.name }}</strong>
        <span v-if="'isSecret' in npc && npc.isSecret" class="badge">secret</span>
      </div>
      <p v-if="npc.description" class="muted">{{ npc.description }}</p>
      <p v-if="'gmNotes' in npc && npc.gmNotes" class="muted"><em>GM notes:</em> {{ npc.gmNotes }}</p>
    </div>
  </div>
</template>
