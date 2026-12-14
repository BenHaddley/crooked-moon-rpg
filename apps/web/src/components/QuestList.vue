<script setup lang="ts">
import { ref, onMounted } from "vue";
import type { Quest, QuestStatus } from "@crooked-moon/schema";
import { api, ApiError } from "../api/client.js";

const props = defineProps<{ campaignId: string; isGm: boolean }>();
// This list keeps its own copy of the quest data (fetched independently of
// whatever else on the page might also show quest info, like the
// dashboard's "Current Quest" summary widget) - so every mutation here
// emits `changed` afterward, letting a parent that keeps its own summary
// re-fetch instead of silently going stale until a full page reload.
const emit = defineEmits<{ changed: [] }>();

const quests = ref<Quest[]>([]);
const loading = ref(true);
const loadError = ref<string | null>(null);
const creating = ref(false);
const title = ref("");

async function load() {
  loading.value = true;
  loadError.value = null;
  try {
    quests.value = await api.get<Quest[]>(`/campaigns/${props.campaignId}/quests`);
  } catch (err) {
    loadError.value = err instanceof ApiError ? err.message : "Couldn't reach the server.";
  } finally {
    loading.value = false;
  }
}
onMounted(load);

async function handleCreate() {
  await api.post(`/campaigns/${props.campaignId}/quests`, { title: title.value });
  title.value = "";
  creating.value = false;
  await load();
  emit("changed");
}

async function setStatus(quest: Quest, status: QuestStatus) {
  await api.patch(`/campaigns/${props.campaignId}/quests/${quest.id}`, { status });
  await load();
  emit("changed");
}

async function toggleObjective(quest: Quest, index: number) {
  const objectives = quest.objectives.map((o, i) => (i === index ? { ...o, done: !o.done } : o));
  await api.patch(`/campaigns/${props.campaignId}/quests/${quest.id}`, { objectives });
  await load();
  emit("changed");
}
</script>

<template>
  <div class="card">
    <div style="display: flex; align-items: center; justify-content: space-between">
      <h3 style="margin: 0">Quests</h3>
      <button v-if="isGm" class="secondary" @click="creating = !creating">{{ creating ? "Cancel" : "+ Add" }}</button>
    </div>

    <form v-if="creating" @submit.prevent="handleCreate" style="margin-top: 0.75rem">
      <label>
        Title
        <input v-model="title" type="text" required />
      </label>
      <button type="submit">Add Quest</button>
    </form>

    <p v-if="loading" class="muted">Loading quests…</p>
    <p v-else-if="loadError" class="error-text">⚠ {{ loadError }} <button class="secondary" @click="load">Retry</button></p>
    <p v-else-if="quests.length === 0" class="muted">No quests yet.</p>
    <div v-for="quest in quests" :key="quest.id" style="margin-top: 1rem; padding-top: 0.75rem; border-top: 1px solid var(--border)">
      <div style="display: flex; align-items: center; gap: 0.5rem">
        <strong>{{ quest.title }}</strong>
        <span class="badge">{{ quest.status }}</span>
      </div>
      <p v-if="quest.description" class="muted">{{ quest.description }}</p>
      <ul v-if="quest.objectives.length">
        <li v-for="(objective, index) in quest.objectives" :key="index">
          <label style="display: inline-flex; flex-direction: row; align-items: center; gap: 0.4rem">
            <input
              type="checkbox"
              :checked="objective.done"
              :disabled="!isGm"
              style="width: auto"
              @change="toggleObjective(quest, index)"
            />
            <span :style="{ textDecoration: objective.done ? 'line-through' : 'none' }">{{ objective.text }}</span>
          </label>
        </li>
      </ul>
      <div v-if="isGm && quest.status === 'active'" style="display: flex; gap: 0.5rem; margin-top: 0.5rem">
        <button class="secondary" @click="setStatus(quest, 'completed')">Mark Completed</button>
        <button class="secondary" @click="setStatus(quest, 'failed')">Mark Failed</button>
      </div>
    </div>
  </div>
</template>
