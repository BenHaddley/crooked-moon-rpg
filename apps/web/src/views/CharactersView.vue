<script setup lang="ts">
import { computed, onMounted, ref, watch } from "vue";
import { useRouter } from "vue-router";
import type { CharacterSheet, CompendiumEntry } from "@crooked-moon/schema";
import { ABILITY_ABBREVIATIONS, ABILITY_NAMES } from "@crooked-moon/schema";
import { api, ApiError } from "../api/client.js";
import { backendAssetUrl } from "../api/urls.js";
import { errorMessage, fmtMod, loadCompendium, prettySlug } from "../components/character/dnd.js";

const router = useRouter();
const characters = ref<CharacterSheet[]>([]);
const loading = ref(true);
const loadError = ref<string | null>(null);
const actionError = ref<string | null>(null);
const search = ref("");
const sort = ref<"recent" | "name" | "level">("recent");
const filter = ref<"all" | "active" | "favorites">("all");
const selectedId = ref<string | null>(null);
const deleting = ref<CharacterSheet | null>(null);
const busyId = ref<string | null>(null);
const names = ref<Record<string, string>>({});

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
onMounted(() => {
  void load();
  // Display names for species/classes/subclasses/backgrounds (ids fall back to title case).
  Promise.all((["species", "class", "subclass", "background"] as const).map((t) => loadCompendium(t).catch(() => [] as CompendiumEntry[])))
    .then((lists) => { names.value = Object.fromEntries(lists.flat().map((e) => [e.id, e.name])); });
});

const nameOf = (id: string | null) => (id ? names.value[id] ?? prettySlug(id) : "");
const classLabel = (c: CharacterSheet) => c.classLevels.map((cl) => `${nameOf(cl.classId)} ${cl.levels}${cl.subclassId ? ` (${nameOf(cl.subclassId)})` : ""}`).join(" / ") || "No class";
const searchText = (c: CharacterSheet) => [c.name, nameOf(c.speciesId), nameOf(c.backgroundId), ...c.classLevels.map((cl) => nameOf(cl.classId))].join(" ").toLowerCase();

const filteredCharacters = computed(() => {
  const query = search.value.trim().toLowerCase();
  const result = characters.value.filter((c) => {
    if (filter.value === "active" && c.lifecycleStatus !== "active") return false;
    if (filter.value === "favorites" && !favorites.value.has(c.id)) return false;
    return !query || searchText(c).includes(query);
  });
  return [...result].sort((a, b) => sort.value === "name" ? a.name.localeCompare(b.name) : sort.value === "level" ? b.computed.level - a.computed.level : b.updatedAt.localeCompare(a.updatedAt));
});
const selected = computed(() => characters.value.find((c) => c.id === selectedId.value) ?? filteredCharacters.value[0] ?? null);
const initials = (name: string) => name.split(/\s+/).map((part) => part[0]).join("").slice(0, 2).toUpperCase();
function healthLabel(c: CharacterSheet) {
  if (c.lifecycleStatus === "dead" || c.computed.isDead) return "Dead";
  if (c.computed.isDying) return "Dying";
  if (c.computed.isStable) return "Stable";
  const ratio = c.currentHp / Math.max(1, c.maxHp);
  return ratio < 0.34 ? "Badly hurt" : ratio < 1 ? "Hurt" : "Healthy";
}
function toggleFavorite(id: string) { const next = new Set(favorites.value); if (next.has(id)) next.delete(id); else next.add(id); favorites.value = next; }
function openCharacter(c: CharacterSheet) { void router.push({ name: "character-sheet", params: { id: c.id } }); }
async function duplicateCharacter(c: CharacterSheet) {
  busyId.value = c.id;
  actionError.value = null;
  try { const copy = await api.post<CharacterSheet>(`/characters/${c.id}/duplicate`, {}); characters.value.unshift(copy); selectedId.value = copy.id; }
  catch (err) { actionError.value = errorMessage(err, "Couldn't duplicate that character."); }
  finally { busyId.value = null; }
}
async function confirmDelete() {
  if (!deleting.value) return;
  const id = deleting.value.id;
  busyId.value = id;
  actionError.value = null;
  try {
    await api.delete(`/characters/${id}`);
    characters.value = characters.value.filter((c) => c.id !== id);
    if (selectedId.value === id) selectedId.value = characters.value[0]?.id ?? null;
    deleting.value = null;
  } catch (err) {
    actionError.value = errorMessage(err, "Couldn't delete that character.");
    deleting.value = null;
  } finally { busyId.value = null; }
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
      <div class="character-filters"><button v-for="choice in (['all', 'active', 'favorites'] as const)" :key="choice" class="secondary" :class="{ active: filter === choice }" @click="filter = choice">{{ choice === "active" ? "Living" : choice[0]!.toUpperCase() + choice.slice(1) }}</button></div>
      <select v-model="sort"><option value="recent">Recently Updated</option><option value="name">Name</option><option value="level">Level</option></select>
    </div>
    <p v-if="actionError" class="list-error" role="alert">{{ actionError }}</p>
    <p v-if="loading" class="muted">Loading your characters…</p>
    <div v-else-if="loadError" class="character-empty card">
      <h2>Characters couldn't be loaded</h2>
      <p class="muted">{{ loadError }}</p>
      <button @click="load">Retry</button>
    </div>
    <div v-else-if="!characters.length" class="character-empty card">
      <h2>You don't have any characters yet</h2>
      <p class="muted">Create your first adventurer to get started.</p>
      <RouterLink :to="{ name: 'character-create' }"><button>＋ New Character</button></RouterLink>
    </div>
    <div v-else class="character-library-body">
      <main>
        <div v-if="filteredCharacters.length" class="character-card-grid">
          <article v-for="c in filteredCharacters" :key="c.id" class="character-library-card" :class="{ selected: selected?.id === c.id, dead: c.lifecycleStatus === 'dead' }" @click="selectedId = c.id">
            <button class="character-favorite" :class="{ active: favorites.has(c.id) }" :aria-label="favorites.has(c.id) ? 'Unfavorite' : 'Favorite'" @click.stop="toggleFavorite(c.id)">{{ favorites.has(c.id) ? "★" : "☆" }}</button>
            <div class="character-card-main">
              <div class="library-portrait" :class="{ 'has-image': !!c.image }" :style="c.image ? { backgroundImage: `url(${backendAssetUrl(c.image)})` } : {}">{{ c.image ? "" : initials(c.name) }}</div>
              <div class="character-card-copy">
                <span v-if="selected?.id === c.id" class="selected-badge">Selected</span>
                <h2>{{ c.name }}</h2>
                <p>{{ classLabel(c) }}</p>
                <p class="species-line">{{ nameOf(c.speciesId) }}<template v-if="c.backgroundId"> · {{ nameOf(c.backgroundId) }}</template></p>
                <div class="library-stat-row">
                  <span><small>Level</small><strong>{{ c.computed.level }}</strong></span>
                  <span><small>HP</small><strong>{{ c.currentHp }}/{{ c.maxHp }}<template v-if="c.temporaryHp">+{{ c.temporaryHp }}</template></strong></span>
                  <span><small>AC</small><strong>{{ c.computed.armorClass }}</strong></span>
                  <span><small>Init</small><strong>{{ fmtMod(c.computed.initiativeBonus) }}</strong></span>
                  <span><small>Speed</small><strong>{{ c.computed.speed }}</strong></span>
                </div>
                <div class="character-tags">
                  <span>{{ healthLabel(c) }}</span>
                  <span v-if="c.computed.canLevelUp" class="level-tag">Level up ready</span>
                  <span v-if="c.heroicInspiration">Inspired</span>
                  <span v-for="cond in c.conditions.slice(0, 2)" :key="cond.id">{{ cond.name }}</span>
                </div>
              </div>
            </div>
            <footer class="character-card-actions">
              <button class="card-action play" @click.stop="openCharacter(c)">▷ Open</button>
              <button class="card-action" :disabled="busyId === c.id" @click.stop="duplicateCharacter(c)">▣ Duplicate</button>
              <button class="card-action danger" :disabled="busyId === c.id" @click.stop="deleting = c">✕ Delete</button>
            </footer>
          </article>
        </div>
        <div v-else class="character-empty card"><h2>No characters found</h2><p class="muted">Adjust your search or create a new character.</p></div>
        <div class="character-count"><span />{{ filteredCharacters.length }} of {{ characters.length }} characters<span /></div>
      </main>
      <aside v-if="selected" class="character-preview">
        <div class="preview-portrait" :class="{ 'has-image': !!selected.image }" :style="selected.image ? { backgroundImage: `url(${backendAssetUrl(selected.image)})` } : {}">{{ selected.image ? "" : initials(selected.name) }}</div>
        <h2>{{ selected.name }}</h2>
        <p>Level {{ selected.computed.level }} · {{ classLabel(selected) }}</p>
        <p class="species-line">{{ nameOf(selected.speciesId) }}<template v-if="selected.backgroundId"> · {{ nameOf(selected.backgroundId) }}</template></p>
        <div class="library-stat-row preview-stats">
          <span><small>HP</small><strong>{{ selected.currentHp }}/{{ selected.maxHp }}</strong></span>
          <span><small>AC</small><strong>{{ selected.computed.armorClass }}</strong></span>
          <span><small>Speed</small><strong>{{ selected.computed.speed }} ft</strong></span>
          <span><small>Prof.</small><strong>{{ fmtMod(selected.computed.proficiencyBonus) }}</strong></span>
          <span><small>Gold</small><strong>{{ selected.currencyGp }}</strong></span>
        </div>
        <h3>Abilities</h3>
        <div class="preview-abilities">
          <span v-for="a in ABILITY_NAMES" :key="a"><small>{{ ABILITY_ABBREVIATIONS[a] }}</small><strong>{{ selected[a] }}</strong><small>{{ fmtMod(selected.computed.abilityModifiers[a] ?? 0) }}</small></span>
        </div>
        <h3>Status</h3>
        <div class="preview-details">
          <span>Health<strong>{{ healthLabel(selected) }}</strong></span>
          <span>Experience<strong>{{ selected.experiencePoints.toLocaleString() }} XP</strong></span>
          <span>Passive Perception<strong>{{ selected.computed.passivePerception }}</strong></span>
          <span v-if="selected.conditions.length">Conditions<strong>{{ selected.conditions.map((c) => c.name).join(", ") }}</strong></span>
        </div>
        <button class="preview-primary" @click="openCharacter(selected)">View Character Sheet　›</button>
      </aside>
    </div>
  </section>
  <div v-if="deleting" class="modal-backdrop" @click.self="deleting = null"><div class="modal delete-character-modal"><h2>Delete {{ deleting.name }}?</h2><p>This permanently removes the character and its inventory. Existing map tokens will be unlinked.</p><div><button class="danger-button" :disabled="busyId === deleting.id" @click="confirmDelete">Delete Character</button><button class="secondary" @click="deleting = null">Cancel</button></div></div></div>
</template>

<style scoped>
.character-card-actions { grid-template-columns: repeat(3, 1fr); }
.character-library-card.dead { filter: grayscale(0.75); opacity: 0.8; }
.level-tag { background: rgba(210, 154, 58, 0.18) !important; color: #e4ad4f !important; }
.list-error { max-width: 1540px; margin: 0 auto 1rem; padding: 0.6rem 0.9rem; border: 1px solid var(--danger); border-radius: 6px; color: #f0b4b0; background: rgba(209, 96, 96, 0.1); }
.preview-abilities small + strong + small { color: #d29a3a; }
@media (max-width: 760px) {
  .character-card-actions { grid-template-columns: repeat(3, 1fr); }
  .card-action { min-height: 42px; }
}
</style>
