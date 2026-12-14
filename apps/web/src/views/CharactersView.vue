<script setup lang="ts">
import { computed, onMounted, ref, watch } from "vue";
import { useRouter } from "vue-router";
import type { CharacterSheet } from "@crooked-moon/schema";
import { api, ApiError } from "../api/client.js";
import { backendAssetUrl } from "../api/urls.js";

const router = useRouter();
const characters = ref<CharacterSheet[]>([]);
const loading = ref(true);
const loadError = ref<string | null>(null);
const search = ref("");
const sort = ref<"recent" | "name" | "class">("recent");
const filter = ref<"all" | "active" | "favorites">("all");
const selectedId = ref<string | null>(null);
const deleting = ref<CharacterSheet | null>(null);
const busyId = ref<string | null>(null);

function storedFavorites(): string[] { try { return JSON.parse(localStorage.getItem("crooked-moon.favoriteCharacters") ?? "[]") as string[]; } catch { return []; } }
const favorites = ref(new Set(storedFavorites()));
watch(favorites, (value) => localStorage.setItem("crooked-moon.favoriteCharacters", JSON.stringify([...value])), { deep: true });

async function load() {
  loading.value = true;
  loadError.value = null;
  try {
    characters.value = await api.get<CharacterSheet[]>("/characters");
    selectedId.value = characters.value[0]?.id ?? null;
  } catch (err) {
    loadError.value = err instanceof ApiError ? err.message : "Couldn't reach the server.";
  } finally {
    loading.value = false;
  }
}
onMounted(load);

const filteredCharacters = computed(() => {
  const query = search.value.trim().toLowerCase();
  let result = characters.value.filter((character) => {
    if (filter.value === "active" && !character.campaignId) return false;
    if (filter.value === "favorites" && !favorites.value.has(character.id)) return false;
    return !query || [character.name, character.speciesId ?? "", ...character.classLevels.map((c) => c.classId)].some((value) => value.toLowerCase().includes(query));
  });
  return [...result].sort((a, b) => sort.value === "name" ? a.name.localeCompare(b.name) : sort.value === "class" ? (a.classLevels[0]?.classId ?? "").localeCompare(b.classLevels[0]?.classId ?? "") : b.updatedAt.localeCompare(a.updatedAt));
});
const selected = computed(() => characters.value.find((character) => character.id === selectedId.value) ?? filteredCharacters.value[0] ?? null);
const classLabel = (character: CharacterSheet) => character.classLevels.map((entry) => entry.classId).join(" / ");
const initials = (name: string) => name.split(/\s+/).map((part) => part[0]).join("").slice(0, 2).toUpperCase();
function healthLabel(character: CharacterSheet) { if (character.lifecycleStatus === "dead") return "Dead"; if (character.lifecycleStatus === "retired") return "Retired"; const ratio = character.currentStamina / Math.max(1, character.maxStamina); return character.currentStamina <= 0 ? "Down" : ratio < .34 ? "Badly Wounded" : ratio < .67 ? "Wounded" : "Healthy"; }
function toggleFavorite(id: string) { const next = new Set(favorites.value); next.has(id) ? next.delete(id) : next.add(id); favorites.value = next; }
function openCharacter(character: CharacterSheet) { router.push({ name: "character-sheet", params: { id: character.id } }); }
async function duplicateCharacter(character: CharacterSheet) {
  busyId.value = character.id;
  try { const copy = await api.post<CharacterSheet>(`/characters/${character.id}/duplicate`, {}); characters.value.unshift(copy); selectedId.value = copy.id; }
  finally { busyId.value = null; }
}
async function confirmDelete() {
  if (!deleting.value) return;
  const id = deleting.value.id; busyId.value = id;
  try { await api.delete(`/characters/${id}`); characters.value = characters.value.filter((character) => character.id !== id); if (selectedId.value === id) selectedId.value = characters.value[0]?.id ?? null; deleting.value = null; }
  finally { busyId.value = null; }
}
</script>

<template>
  <section class="character-library">
    <header class="character-library-header">
      <div><h1>Your Characters</h1><p>Choose a character or begin a new story.</p></div>
      <RouterLink :to="{ name: 'character-create' }"><button class="new-character-button">＋ New Character</button></RouterLink>
    </header>
    <div class="character-library-controls">
      <label class="character-search"><span>⌕</span><input v-model="search" placeholder="Search characters…" /></label>
      <div class="character-filters"><button v-for="choice in (['all', 'active', 'favorites'] as const)" :key="choice" class="secondary" :class="{ active: filter === choice }" @click="filter = choice">{{ choice[0].toUpperCase() + choice.slice(1) }}</button></div>
      <select v-model="sort"><option value="recent">Recently Played</option><option value="name">Name</option><option value="class">Class</option></select>
    </div>
    <p v-if="loading" class="muted">Loading your characters…</p>
    <div v-else-if="loadError" class="character-empty card">
      <h2>Characters couldn't be loaded</h2>
      <p class="muted">{{ loadError }}</p>
      <button @click="load">Retry</button>
    </div>
    <div v-else-if="!characters.length" class="character-empty card">
      <h2>You don't have any characters yet</h2>
      <p class="muted">Create your first Crow to get started.</p>
      <RouterLink :to="{ name: 'character-create' }"><button>＋ New Character</button></RouterLink>
    </div>
    <div v-else class="character-library-body">
      <main>
        <div v-if="filteredCharacters.length" class="character-card-grid">
          <article v-for="character in filteredCharacters" :key="character.id" class="character-library-card" :class="{ selected: selected?.id === character.id }" @click="selectedId = character.id">
            <button class="character-favorite" :class="{ active: favorites.has(character.id) }" @click.stop="toggleFavorite(character.id)">{{ favorites.has(character.id) ? "★" : "☆" }}</button>
            <div class="character-card-main">
              <div class="library-portrait" :class="{ 'has-image': !!character.image }" :style="character.image ? { backgroundImage: `url(${backendAssetUrl(character.image)})` } : {}">{{ character.image ? "" : initials(character.name) }}</div>
              <div class="character-card-copy"><span v-if="selected?.id === character.id" class="selected-badge">Selected</span><span v-if="character.rulesetVersion === 'legacy'" class="legacy-badge" title="Created before the Playtest 2 migration - characteristics shown are placeholders, not real values">Legacy · Needs Playtest 2 migration</span><h2>{{ character.name }}</h2><p>{{ classLabel(character) }}</p><p class="species-line">{{ character.speciesId }}</p>
                <div class="library-stat-row"><span><small>A</small><strong>{{ character.agility >= 0 ? "+" : "" }}{{ character.agility }}</strong></span><span><small>M</small><strong>{{ character.mind >= 0 ? "+" : "" }}{{ character.mind }}</strong></span><span><small>S</small><strong>{{ character.strength >= 0 ? "+" : "" }}{{ character.strength }}</strong></span><span><small>Stamina</small><strong>{{ character.currentStamina }}/{{ character.maxStamina }}</strong></span><span><small>Favor</small><strong>{{ character.favor }}</strong></span></div>
                <div class="character-tags"><span v-if="character.backgroundId">{{ character.backgroundId }}</span><span>{{ healthLabel(character) }}</span><span v-if="character.conditions[0]">{{ character.conditions[0].name }}</span></div>
              </div>
            </div>
            <footer class="character-card-actions"><button class="card-action play" @click.stop="openCharacter(character)">▷ Play</button><button class="card-action" @click.stop="openCharacter(character)">✎ Edit</button><button class="card-action" :disabled="busyId === character.id" @click.stop="duplicateCharacter(character)">▣ Duplicate</button><button class="card-action danger" @click.stop="deleting = character">♲ Delete</button></footer>
          </article>
        </div>
        <div v-else class="character-empty card"><h2>No characters found</h2><p class="muted">Adjust your search or create a new character.</p></div>
        <div class="character-count"><span />{{ filteredCharacters.length }} of {{ characters.length }} characters<span /></div>
      </main>
      <aside v-if="selected" class="character-preview">
        <div class="preview-portrait" :class="{ 'has-image': !!selected.image }" :style="selected.image ? { backgroundImage: `url(${backendAssetUrl(selected.image)})` } : {}">{{ selected.image ? "" : initials(selected.name) }}</div>
        <span v-if="selected.rulesetVersion === 'legacy'" class="legacy-badge">Legacy · Needs Playtest 2 migration</span>
        <h2>{{ selected.name }}</h2><p>{{ classLabel(selected) }}</p><p class="species-line">{{ selected.speciesId }}<template v-if="selected.backgroundId"> · {{ selected.backgroundId }}</template></p>
        <div class="library-stat-row preview-stats"><span><small>Stamina</small><strong>{{ selected.currentStamina }}/{{ selected.maxStamina }}</strong></span><span><small>Favor</small><strong>{{ selected.favor }}</strong></span><span><small>Gold</small><strong>{{ selected.currentGc }} gc</strong></span></div>
        <h3>Characteristics</h3><div class="preview-abilities"><span><small>AGI</small><strong>{{ selected.agility >= 0 ? "+" : "" }}{{ selected.agility }}</strong></span><span><small>MIN</small><strong>{{ selected.mind >= 0 ? "+" : "" }}{{ selected.mind }}</strong></span><span><small>STR</small><strong>{{ selected.strength >= 0 ? "+" : "" }}{{ selected.strength }}</strong></span></div>
        <h3>Character</h3><div class="preview-details"><span>Health<strong>{{ healthLabel(selected) }}</strong></span></div>
        <button class="preview-primary" @click="openCharacter(selected)">View Character Sheet　›</button>
      </aside>
    </div>
  </section>
  <div v-if="deleting" class="modal-backdrop" @click.self="deleting = null"><div class="modal delete-character-modal"><h2>Delete {{ deleting.name }}?</h2><p>This permanently removes the character. Existing map tokens will be unlinked.</p><div><button class="danger-button" :disabled="busyId === deleting.id" @click="confirmDelete">Delete Character</button><button class="secondary" @click="deleting = null">Cancel</button></div></div></div>
</template>
