<script setup lang="ts">
import { ref, onMounted, onBeforeUnmount } from "vue";
import type { Scene, CampaignWithRole } from "@crooked-moon/schema";
import { api } from "../api/client.js";

const props = defineProps<{ campaignId: string }>();

const campaign = ref<CampaignWithRole | null>(null);
const scenes = ref<Scene[]>([]);
const loading = ref(true);
const creating = ref(false);
const name = ref("");
const enteringScene = ref<Scene | null>(null);
let scenePoll: ReturnType<typeof setInterval> | null = null;

async function load() {
  [campaign.value, scenes.value] = await Promise.all([
    api.get<CampaignWithRole>(`/campaigns/${props.campaignId}`),
    api.get<Scene[]>(`/campaigns/${props.campaignId}/scenes`),
  ]);
  loading.value = false;
}
async function followPlayerScene() {
  if (campaign.value?.role === "gm") return;
  const available = await api.get<Scene[]>(`/campaigns/${props.campaignId}/scenes`);
  scenes.value = available;
  if (available[0]) {
    enteringScene.value = available[0];
    window.setTimeout(() => window.location.assign(`/scenes/${available[0]!.id}/play`), 850);
  }
}
onMounted(async () => {
  await load();
  await followPlayerScene();
  if (campaign.value?.role !== "gm") scenePoll = setInterval(() => void followPlayerScene(), 2000);
});
onBeforeUnmount(() => { if (scenePoll) clearInterval(scenePoll); });

async function handleCreate() {
  await api.post(`/campaigns/${props.campaignId}/scenes`, { name: name.value });
  name.value = "";
  creating.value = false;
  await load();
}
</script>

<template>
  <p v-if="loading" class="muted">Loading…</p>
  <template v-else-if="campaign">
    <div v-if="enteringScene" class="scene-entry-transition" role="status" aria-live="assertive">
      <span>Entering</span>
      <strong>{{ enteringScene.name }}</strong>
    </div>
    <div v-if="campaign.role !== 'gm'" class="player-scene-waiting">
      <span class="player-scene-waiting-kicker">Waiting for the GM</span>
      <h1>Your character has not been placed<br />in a scene yet.</h1>
      <p>The map will open automatically when your GM places your token.</p>
    </div>
    <template v-else>
    <RouterLink :to="{ name: 'campaign-detail', params: { id: campaignId } }" class="muted">← {{ campaign.name }}</RouterLink>
    <div style="display: flex; align-items: center; justify-content: space-between">
      <h1>Scenes</h1>
      <button v-if="campaign.role === 'gm'" @click="creating = !creating">{{ creating ? "Cancel" : "+ New Scene" }}</button>
    </div>

    <div class="card" v-if="creating">
      <form @submit.prevent="handleCreate">
        <label>
          Scene name
          <input v-model="name" type="text" required />
        </label>
        <button type="submit">Create</button>
      </form>
    </div>

    <p v-if="scenes.length === 0" class="muted">No scenes yet.</p>
    <div v-else class="card-list">
      <RouterLink v-for="scene in scenes" :key="scene.id" class="card card-link" :to="{ name: 'game', params: { id: scene.id } }">
        <div class="card-title">{{ scene.name }}</div>
        <div class="card-subtitle">{{ scene.width }}×{{ scene.height }} grid, {{ scene.gridSize }}px squares</div>
      </RouterLink>
    </div>
    </template>
  </template>
</template>
