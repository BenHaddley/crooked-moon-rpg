<script setup lang="ts">
import { ref, computed, onMounted } from "vue";
import type { Npc, PublicNpc } from "@crooked-moon/schema";
import { api, ApiError } from "../api/client.js";
import { backendAssetUrl } from "../api/urls.js";

const props = defineProps<{ campaignId: string; isGm: boolean }>();

const npcs = ref<(Npc | PublicNpc)[]>([]);
const loading = ref(true);
const loadError = ref<string | null>(null);
const creating = ref(false);
const name = ref("");
const description = ref("");
const isSecret = ref(false);
const search = ref("");
const visibility = ref<"all" | "revealed" | "secret">("all");
const expanded = ref(new Set<string>());
const busy = ref(new Set<string>());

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

function secretOf(npc: Npc | PublicNpc): boolean {
  return "isSecret" in npc && npc.isSecret;
}

async function setSecret(npc: Npc | PublicNpc, secret: boolean) {
  busy.value.add(npc.id);
  try {
    await api.patch(`/campaigns/${props.campaignId}/npcs/${npc.id}`, { isSecret: secret });
    (npc as Npc).isSecret = secret;
  } catch (err) {
    loadError.value = err instanceof ApiError ? err.message : "Couldn't update the NPC.";
  } finally {
    busy.value.delete(npc.id);
  }
}

function toggle(id: string) {
  if (expanded.value.has(id)) expanded.value.delete(id);
  else expanded.value.add(id);
}

// Imported book NPCs carry their chapter list and compendium stat block id in
// statBlock; hand-made NPCs have an empty statBlock and land in "Other".
function chaptersOf(npc: Npc | PublicNpc): string[] {
  const chapters = (npc.statBlock as { chapters?: unknown }).chapters;
  return Array.isArray(chapters) ? chapters.filter((c): c is string => typeof c === "string") : [];
}
function monsterLink(npc: Npc | PublicNpc): { type: string; slug: string } | null {
  const id = (npc.statBlock as { monsterId?: unknown }).monsterId;
  if (typeof id !== "string" || !id.startsWith("monster.")) return null;
  return { type: "monster", slug: id.slice("monster.".length) };
}
// Book NPCs carry a portrait (cropped from the book) or a generated icon in
// statBlock.image - the same field TokenBrowser hands to map tokens.
function imageOf(npc: Npc | PublicNpc): string | null {
  const image = (npc.statBlock as { image?: unknown }).image;
  return typeof image === "string" ? backendAssetUrl(image) : null;
}
function initialsOf(name: string): string {
  const words = name.replace(/^the\s+/i, "").split(/\s+/).filter(Boolean);
  if (words.length < 2) return (words[0] ?? "?").slice(0, 2).toUpperCase();
  return (words[0][0] + words[words.length - 1][0]).toUpperCase();
}
function chapterNumber(chapter: string): number {
  const m = /(\d+)/.exec(chapter);
  return m ? Number(m[1]) : 999;
}

const filtered = computed(() => {
  const q = search.value.trim().toLowerCase();
  return npcs.value.filter((npc) => {
    if (visibility.value === "revealed" && secretOf(npc)) return false;
    if (visibility.value === "secret" && !secretOf(npc)) return false;
    if (!q) return true;
    const gm = "gmNotes" in npc ? npc.gmNotes : "";
    return `${npc.name}\n${npc.description}\n${gm}`.toLowerCase().includes(q);
  });
});

const groups = computed(() => {
  const map = new Map<string, (Npc | PublicNpc)[]>();
  for (const npc of filtered.value) {
    const key = chaptersOf(npc)[0] ?? "Other";
    if (!map.has(key)) map.set(key, []);
    map.get(key)!.push(npc);
  }
  return [...map.entries()]
    .sort(([a], [b]) => chapterNumber(a) - chapterNumber(b) || a.localeCompare(b))
    .map(([chapter, list]) => ({ chapter, list: list.sort((x, y) => x.name.localeCompare(y.name)) }));
});

const secretCount = computed(() => npcs.value.filter(secretOf).length);
</script>

<template>
  <div class="card">
    <div class="npc-head">
      <h3 style="margin: 0">NPCs <small v-if="npcs.length" class="muted">{{ npcs.length }}<template v-if="isGm"> · {{ secretCount }} secret</template></small></h3>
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

    <div v-if="npcs.length > 8" class="npc-filters">
      <input v-model="search" type="search" placeholder="Search NPCs, notes…" />
      <select v-if="isGm" v-model="visibility">
        <option value="all">All</option>
        <option value="revealed">Revealed to players</option>
        <option value="secret">Secret</option>
      </select>
    </div>

    <p v-if="loading" class="muted">Loading NPCs…</p>
    <p v-else-if="loadError" class="error-text">⚠ {{ loadError }} <button class="secondary" @click="load">Retry</button></p>
    <p v-else-if="npcs.length === 0" class="muted">No NPCs yet.</p>
    <p v-else-if="filtered.length === 0" class="muted">No NPCs match.</p>

    <section v-for="group in groups" :key="group.chapter" class="npc-group">
      <h4 v-if="groups.length > 1">{{ group.chapter }} <small class="muted">{{ group.list.length }}</small></h4>
      <article v-for="npc in group.list" :key="npc.id" class="npc" :class="{ open: expanded.has(npc.id) }">
        <div class="npc-row">
          <button type="button" class="npc-name link" :aria-expanded="expanded.has(npc.id)" @click="toggle(npc.id)">
            <span class="chev">{{ expanded.has(npc.id) ? "▾" : "▸" }}</span>
            <img v-if="imageOf(npc)" class="npc-avatar" :src="imageOf(npc)!" alt="" loading="lazy" />
            <span v-else class="npc-avatar npc-avatar-initials" aria-hidden="true">{{ initialsOf(npc.name) }}</span>
            <strong>{{ npc.name }}</strong>
          </button>
          <span v-if="secretOf(npc)" class="badge">secret</span>
          <button
            v-if="isGm"
            type="button"
            class="secondary npc-reveal"
            :disabled="busy.has(npc.id)"
            @click="setSecret(npc, !secretOf(npc))"
          >{{ secretOf(npc) ? "Reveal" : "Hide" }}</button>
        </div>
        <div v-if="expanded.has(npc.id)" class="npc-body">
          <img v-if="imageOf(npc)" class="npc-portrait" :src="imageOf(npc)!" :alt="`Portrait of ${npc.name}`" />
          <p v-if="npc.description">{{ npc.description }}</p>
          <RouterLink v-if="monsterLink(npc)" class="npc-statblock" :to="{ name: 'compendium-entry', params: monsterLink(npc)! }">Stat block →</RouterLink>
          <p v-if="'gmNotes' in npc && npc.gmNotes" class="npc-gm"><em>GM notes</em>{{ "\n" + npc.gmNotes }}</p>
        </div>
      </article>
    </section>
  </div>
</template>

<style scoped>
.npc-head { display: flex; align-items: center; justify-content: space-between; gap: .5rem; }
.npc-filters { display: flex; gap: .5rem; margin-top: .75rem; flex-wrap: wrap; }
.npc-filters input { flex: 1 1 12rem; }
.npc-group h4 { margin: 1rem 0 .25rem; font-size: .8rem; text-transform: uppercase; letter-spacing: .06em; color: var(--accent); }
.npc { border-top: 1px solid var(--border); padding: .45rem 0; }
.npc-row { display: flex; align-items: center; gap: .5rem; min-height: 2.25rem; }
.npc-name { flex: 1; display: flex; align-items: center; gap: .4rem; background: none; border: 0; padding: .25rem 0; color: inherit; text-align: left; cursor: pointer; font: inherit; }
.chev { width: 1em; color: var(--text-muted); }
.npc-avatar { flex: none; width: 2.25rem; height: 2.25rem; border-radius: 50%; object-fit: cover; background: #0a1015; border: 2px solid color-mix(in srgb, var(--accent) 55%, transparent); }
.npc-avatar-initials { display: grid; place-items: center; font-size: .75rem; font-weight: 700; color: var(--accent); }
.npc-portrait { float: right; width: min(9rem, 38%); aspect-ratio: 1; object-fit: cover; border-radius: 8px; margin: .25rem 0 .5rem .75rem; border: 1px solid var(--border); background: #0a1015; }
.npc-body::after { content: ""; display: block; clear: both; }
.npc-reveal { padding: .3rem .6rem; font-size: .75rem; }
.npc-body { padding: .25rem 0 .5rem 1.4rem; }
.npc-body p { margin: .35rem 0; }
.npc-gm { white-space: pre-line; color: var(--text-muted); font-size: .9rem; }
.npc-gm em { font-style: normal; font-weight: 600; color: var(--accent); }
.npc-statblock { display: inline-block; margin: .2rem 0; font-size: .85rem; }
</style>
