<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from "vue";
import { useRoute, useRouter } from "vue-router";
import type { CompendiumEntry, CompendiumType } from "@crooked-moon/schema";
import { ApiError } from "../api/client.js";
import EntryDetail from "../components/compendium/EntryDetail.vue";
import SourceBadge from "../components/compendium/SourceBadge.vue";
import {
  TYPES, SOURCE_LABELS, browse, emptyFilters, entries, entryRoute, loadCompendium, lookup, typeInfo,
  classData, featData, itemData, monsterData, ruleData, speciesData, spellData, subclassData, backgroundData,
  crValue, formatCost, formatWeight, rarityLabel, sourceOf, spellClasses, spellLevelShort, summaryOf, titleize,
  type BrowseFilters, type Source,
} from "../components/compendium/compendium.js";

// Compendium browser: type tabs, search, source + type-specific filters, a
// sortable results table and a detail pane. All 2,000-odd entries are loaded
// once (cached in components/compendium/compendium.ts) and filtered
// client-side. The router re-keys this view per path, so browse state lives
// in the shared `browse` store.
const props = defineProps<{ initialType?: string; initialSlug?: string }>();
const route = useRoute();
const router = useRouter();

const loading = ref(!entries.value.length);
const loadError = ref<string | null>(null);
const resultsEl = ref<HTMLElement | null>(null);
const searchEl = ref<HTMLInputElement | null>(null);
const f = browse.filters;

const selected = computed<CompendiumEntry | null>(() =>
  props.initialType && props.initialSlug ? lookup(props.initialType, props.initialSlug) ?? null : null,
);
const notFound = computed(() => !loading.value && !loadError.value && !!props.initialSlug && !selected.value);

// ---------------------------------------------------------------------------
// Columns
// ---------------------------------------------------------------------------
interface Column {
  key: string;
  label: string;
  value: (e: CompendiumEntry) => string;
  sort?: (e: CompendiumEntry) => number | string;
  minor?: boolean; // hidden on narrow screens
  num?: boolean;
}
const join = (v: string[] | undefined | null) => (v ?? []).map(titleize).join(", ");
const COLUMNS: Record<CompendiumType | "all", Column[]> = {
  all: [{ key: "type", label: "Type", value: (e) => typeInfo(e.type)?.singular ?? e.type }],
  spell: [
    { key: "level", label: "Level", value: (e) => spellLevelShort(spellData(e).level), sort: (e) => spellData(e).level, num: true },
    { key: "school", label: "School", value: (e) => titleize(spellData(e).school ?? "") },
    {
      key: "cast", label: "Casting", minor: true,
      value: (e) => {
        const s = spellData(e);
        return [s.castingTime, s.ritual ? "R" : "", s.concentration ? "C" : ""].filter(Boolean).join(" · ");
      },
    },
    { key: "classes", label: "Classes", minor: true, value: (e) => spellClasses(e).map((c) => titleize(c.cls)).join(", ") },
  ],
  monster: [
    { key: "cr", label: "CR", value: (e) => monsterData(e).challengeRating, sort: (e) => crValue(monsterData(e).challengeRating), num: true },
    { key: "ctype", label: "Type", value: (e) => monsterData(e).creatureType },
    { key: "size", label: "Size", minor: true, value: (e) => monsterData(e).size },
    { key: "ac", label: "AC", minor: true, value: (e) => String(monsterData(e).armorClass), sort: (e) => monsterData(e).armorClass, num: true },
    { key: "hp", label: "HP", minor: true, value: (e) => String(monsterData(e).hitPoints), sort: (e) => monsterData(e).hitPoints, num: true },
  ],
  item: [
    { key: "category", label: "Category", value: (e) => titleize(itemData(e).category ?? "") },
    {
      key: "rarity", label: "Rarity", value: (e) => rarityLabel(itemData(e).rarity),
      sort: (e) => RARITY_ORDER.indexOf(itemData(e).rarity ?? ""),
    },
    { key: "cost", label: "Cost", minor: true, value: (e) => formatCost(itemData(e).costGp), sort: (e) => itemData(e).costGp ?? -1, num: true },
    { key: "weight", label: "Weight", minor: true, value: (e) => formatWeight(itemData(e).weightLb), sort: (e) => itemData(e).weightLb ?? -1, num: true },
    { key: "attune", label: "Attune", minor: true, value: (e) => (itemData(e).attunement ? "Yes" : "") },
  ],
  feat: [
    { key: "category", label: "Category", value: (e) => titleize(featData(e).category ?? "") },
    { key: "prereq", label: "Prerequisite", minor: true, value: (e) => featData(e).prerequisite ?? "—" },
  ],
  class: [
    { key: "hd", label: "Hit Die", value: (e) => `d${classData(e).hitDie}`, sort: (e) => classData(e).hitDie, num: true },
    { key: "primary", label: "Primary", value: (e) => join(classData(e).primaryAbility) },
    { key: "caster", label: "Spellcasting", minor: true, value: (e) => (classData(e).casterType === "none" ? "—" : titleize(classData(e).casterType)) },
  ],
  subclass: [{ key: "class", label: "Class", value: (e) => lookup("class", subclassData(e).class)?.name ?? titleize(subclassData(e).class) }],
  species: [
    { key: "size", label: "Size", value: (e) => (speciesData(e).size ?? []).join(" / ") },
    { key: "speed", label: "Speed", minor: true, value: (e) => `${speciesData(e).speed} ft.`, sort: (e) => speciesData(e).speed, num: true },
  ],
  background: [
    { key: "feat", label: "Feat", value: (e) => backgroundData(e).featDetail ?? lookup("feat", backgroundData(e).feat)?.name ?? "—" },
    { key: "skills", label: "Skills", minor: true, value: (e) => join(backgroundData(e).skillProficiencies) || "Choice" },
  ],
  condition: [{ key: "summary", label: "Summary", minor: true, value: (e) => summaryOf(e) }],
  rule: [{ key: "category", label: "Category", value: (e) => titleize(ruleData(e).category ?? "") }],
};
const RARITY_ORDER = ["", "common", "uncommon", "rare", "very-rare", "legendary", "artifact"];
const columns = computed(() => COLUMNS[browse.type]);

// ---------------------------------------------------------------------------
// Filter options (derived from the data)
// ---------------------------------------------------------------------------
const ofType = (type: CompendiumType) => entries.value.filter((e) => e.type === type);
const distinct = (values: (string | null | undefined)[]) => [...new Set(values.filter((v): v is string => !!v))].sort();
const opts = computed(() => {
  const spells = ofType("spell");
  const monsters = ofType("monster");
  const items = ofType("item");
  return {
    schools: distinct(spells.map((e) => spellData(e).school)),
    spellClasses: distinct(spells.flatMap((e) => spellClasses(e).map((c) => c.cls))),
    crs: distinct(monsters.map((e) => monsterData(e).challengeRating)).sort((a, b) => crValue(a) - crValue(b)),
    monsterTypes: distinct(monsters.map((e) => monsterData(e).creatureType)),
    itemCategories: distinct(items.map((e) => itemData(e).category)),
    rarities: RARITY_ORDER.filter((r) => r && items.some((e) => itemData(e).rarity === r)),
    featCategories: distinct(ofType("feat").map((e) => featData(e).category)),
    subclassClasses: distinct(ofType("subclass").map((e) => subclassData(e).class)),
    ruleCategories: distinct(ofType("rule").map((e) => ruleData(e).category)),
  };
});

// ---------------------------------------------------------------------------
// Filtering
// ---------------------------------------------------------------------------
const searchIndex = computed(() => {
  const map = new Map<string, { name: string; summary: string }>();
  for (const e of entries.value) map.set(e.id, { name: e.name.toLowerCase(), summary: summaryOf(e).toLowerCase() });
  return map;
});

function typeMatch(e: CompendiumEntry): boolean {
  switch (e.type) {
    case "spell": {
      const s = spellData(e);
      if (f.spellLevel !== "" && s.level !== Number(f.spellLevel)) return false;
      if (f.spellSchool && s.school !== f.spellSchool) return false;
      if (f.spellClass && !spellClasses(e).some((c) => c.cls === f.spellClass)) return false;
      if (f.spellFlag === "ritual" && !s.ritual) return false;
      if (f.spellFlag === "concentration" && !s.concentration) return false;
      return true;
    }
    case "monster": {
      const m = monsterData(e);
      const cr = crValue(m.challengeRating);
      if (f.crMin && cr < crValue(f.crMin)) return false;
      if (f.crMax && cr > crValue(f.crMax)) return false;
      if (f.monsterType && m.creatureType !== f.monsterType) return false;
      return true;
    }
    case "item": {
      const i = itemData(e);
      if (f.itemCategory && i.category !== f.itemCategory) return false;
      if (f.itemRarity === "mundane" ? !!i.rarity : f.itemRarity && i.rarity !== f.itemRarity) return false;
      return true;
    }
    case "feat":
      return !f.featCategory || featData(e).category === f.featCategory;
    case "subclass":
      return !f.subclassClass || subclassData(e).class === f.subclassClass;
    case "rule":
      return !f.ruleCategory || ruleData(e).category === f.ruleCategory;
    default:
      return true;
  }
}

// Search rank: 0 = name starts with query, 1 = name contains it, 2 = summary
// contains it (only for 3+ character queries), -1 = no match.
function searchRank(e: CompendiumEntry, q: string): number {
  if (!q) return 0;
  const idx = searchIndex.value.get(e.id);
  if (!idx) return -1;
  if (idx.name.startsWith(q)) return 0;
  if (idx.name.includes(q)) return 1;
  if (q.length >= 3 && idx.summary.includes(q)) return 2;
  return -1;
}

// Entries matching source + search (but any type) - drives the tab counts.
const baseMatches = computed(() => {
  const q = f.search.trim().toLowerCase();
  const out: { e: CompendiumEntry; rank: number }[] = [];
  for (const e of entries.value) {
    if (f.source && sourceOf(e) !== f.source) continue;
    const rank = searchRank(e, q);
    if (rank >= 0) out.push({ e, rank });
  }
  return out;
});
const counts = computed(() => {
  const map = new Map<string, number>();
  for (const { e } of baseMatches.value) map.set(e.type, (map.get(e.type) ?? 0) + 1);
  return map;
});
const results = computed(() => {
  const list = baseMatches.value.filter(({ e }) => (browse.type === "all" || e.type === browse.type) && typeMatch(e));
  const col = columns.value.find((c) => c.key === browse.sortKey);
  const key = col ? col.sort ?? col.value : null;
  const dir = browse.sortDir;
  const searching = !!f.search.trim();
  return list
    .sort((a, b) => {
      if (key) {
        const ka = key(a.e), kb = key(b.e);
        const cmp = typeof ka === "number" && typeof kb === "number" ? ka - kb : String(ka).localeCompare(String(kb));
        if (cmp) return cmp * dir;
      } else if (searching && a.rank !== b.rank) return a.rank - b.rank;
      return a.e.name.localeCompare(b.e.name) * (key ? 1 : dir);
    })
    .map(({ e }) => e);
});
const visible = computed(() => results.value.slice(0, browse.limit));

const activeFilterCount = computed(() => {
  const defaults = emptyFilters();
  return (Object.keys(defaults) as (keyof BrowseFilters)[]).filter((k) => k !== "search" && f[k] !== defaults[k]).length;
});
function resetFilters() {
  Object.assign(browse.filters, { ...emptyFilters(), search: f.search });
}

watch(
  () => [browse.type, JSON.stringify(browse.filters), browse.sortKey, browse.sortDir],
  () => {
    browse.limit = 150;
    browse.scrollTop = 0;
    if (resultsEl.value) resultsEl.value.scrollTop = 0;
  },
);

// ---------------------------------------------------------------------------
// Navigation
// ---------------------------------------------------------------------------
function chooseType(type: CompendiumType | "all") {
  if (browse.type === type) return;
  browse.type = type;
  if (!columns.value.some((c) => c.key === browse.sortKey)) {
    browse.sortKey = "name";
    browse.sortDir = 1;
  }
}
function sortBy(key: string) {
  if (browse.sortKey === key) browse.sortDir = browse.sortDir === 1 ? -1 : 1;
  else {
    browse.sortKey = key;
    browse.sortDir = 1;
  }
}
const isWide = () => window.matchMedia("(min-width: 901px)").matches;
function rememberScroll() {
  browse.scrollTop = isWide() ? resultsEl.value?.scrollTop ?? 0 : window.scrollY;
}
function open(e: CompendiumEntry) {
  rememberScroll();
  // Desktop: swapping the detail pane shouldn't pile up history entries.
  if (selected.value && isWide()) void router.replace(entryRoute(e));
  else void router.push(entryRoute(e));
}
function backToList() {
  void router.push({ name: "compendium" });
}
const hrefFor = (e: CompendiumEntry) => router.resolve(entryRoute(e)).href;

function applyRouteQuery() {
  const qType = typeof route.query.type === "string" ? route.query.type : "";
  if (qType && TYPES.some((t) => t.id === qType)) {
    browse.type = qType as CompendiumType;
    Object.assign(browse.filters, emptyFilters());
    if (qType === "spell" && typeof route.query.class === "string") f.spellClass = route.query.class;
    browse.sortKey = "name";
    browse.sortDir = 1;
  }
}

async function load(force = false) {
  loading.value = !entries.value.length || force;
  loadError.value = null;
  try {
    await loadCompendium(force);
  } catch (err) {
    loadError.value = err instanceof ApiError ? err.message : "Couldn't reach the server.";
  } finally {
    loading.value = false;
  }
}

onMounted(async () => {
  applyRouteQuery();
  await load();
  // A deep link (or cross-link) to an entry of another type switches the
  // list to that type so the list and the detail pane agree.
  if (selected.value && browse.type !== "all" && browse.type !== selected.value.type) chooseType(selected.value.type);
  await nextTick();
  if (isWide()) {
    if (resultsEl.value) resultsEl.value.scrollTop = browse.scrollTop;
  } else if (!selected.value) window.scrollTo(0, browse.scrollTop);
  else window.scrollTo(0, 0);
});
onBeforeUnmount(() => {
  // On phones the detail replaces the list, so only the list's scroll is worth keeping.
  if (isWide() || !selected.value) rememberScroll();
});

const sourceOptions = Object.entries(SOURCE_LABELS) as [Source, string][];
</script>

<template>
  <section class="fantasy-library cx-browser" :class="{ 'has-selection': !!selected || notFound }">
    <header class="fantasy-library-header cx-header">
      <div class="cx-header-title">
        <span class="compendium-seal" aria-hidden="true">☾</span>
        <div>
          <h1>Compendium</h1>
          <p>Rules, spells, creatures and gear: SRD 5.2 and the Crooked Moon.</p>
        </div>
      </div>
      <span class="library-total">{{ entries.length.toLocaleString() }} entries</span>
    </header>

    <p v-if="loading" class="cx-state">Opening the compendium…</p>
    <div v-else-if="loadError" class="cx-state">
      <p>The compendium couldn't be loaded.</p>
      <p class="muted">{{ loadError }}</p>
      <button @click="load(true)">Retry</button>
    </div>

    <div v-else class="cx-layout">
      <nav class="compendium-categories cx-types" aria-label="Compendium categories">
        <button class="compendium-category" :class="{ active: browse.type === 'all' }" @click="chooseType('all')">
          <span aria-hidden="true">☷</span><strong>All</strong><small>{{ baseMatches.length }}</small>
        </button>
        <button
          v-for="t in TYPES"
          :key="t.id"
          class="compendium-category"
          :class="{ active: browse.type === t.id }"
          :disabled="!counts.get(t.id) && browse.type !== t.id"
          @click="chooseType(t.id)"
        >
          <span aria-hidden="true">{{ t.icon }}</span><strong>{{ t.label }}</strong><small>{{ counts.get(t.id) ?? 0 }}</small>
        </button>
      </nav>

      <div class="cx-results">
        <div class="cx-toolbar">
          <label class="character-search cx-search">
            <span aria-hidden="true">⌕</span>
            <input ref="searchEl" v-model="f.search" type="search" placeholder="Search names and summaries…" aria-label="Search the compendium" />
          </label>
          <select v-model="f.source" aria-label="Source">
            <option value="">All sources</option>
            <option v-for="[id, label] in sourceOptions" :key="id" :value="id">{{ label }}</option>
          </select>

          <template v-if="browse.type === 'spell'">
            <select v-model="f.spellLevel" aria-label="Spell level">
              <option value="">Any level</option>
              <option v-for="n in 10" :key="n" :value="String(n - 1)">{{ n === 1 ? "Cantrip" : `Level ${n - 1}` }}</option>
            </select>
            <select v-model="f.spellSchool" aria-label="School">
              <option value="">Any school</option>
              <option v-for="s in opts.schools" :key="s" :value="s">{{ titleize(s) }}</option>
            </select>
            <select v-model="f.spellClass" aria-label="Class spell list">
              <option value="">Any class</option>
              <option v-for="c in opts.spellClasses" :key="c" :value="c">{{ titleize(c) }}</option>
            </select>
            <select v-model="f.spellFlag" aria-label="Ritual or concentration">
              <option value="">Any casting</option>
              <option value="ritual">Ritual</option>
              <option value="concentration">Concentration</option>
            </select>
          </template>

          <template v-else-if="browse.type === 'monster'">
            <select v-model="f.crMin" aria-label="Minimum CR">
              <option value="">CR min</option>
              <option v-for="c in opts.crs" :key="c" :value="c">CR {{ c }}</option>
            </select>
            <select v-model="f.crMax" aria-label="Maximum CR">
              <option value="">CR max</option>
              <option v-for="c in opts.crs" :key="c" :value="c">CR {{ c }}</option>
            </select>
            <select v-model="f.monsterType" aria-label="Creature type">
              <option value="">Any type</option>
              <option v-for="t in opts.monsterTypes" :key="t" :value="t">{{ t }}</option>
            </select>
          </template>

          <template v-else-if="browse.type === 'item'">
            <select v-model="f.itemCategory" aria-label="Item category">
              <option value="">Any category</option>
              <option v-for="c in opts.itemCategories" :key="c" :value="c">{{ titleize(c) }}</option>
            </select>
            <select v-model="f.itemRarity" aria-label="Rarity">
              <option value="">Any rarity</option>
              <option value="mundane">Mundane</option>
              <option v-for="r in opts.rarities" :key="r" :value="r">{{ rarityLabel(r) }}</option>
            </select>
          </template>

          <select v-else-if="browse.type === 'feat'" v-model="f.featCategory" aria-label="Feat category">
            <option value="">Any category</option>
            <option v-for="c in opts.featCategories" :key="c" :value="c">{{ titleize(c) }}</option>
          </select>

          <select v-else-if="browse.type === 'subclass'" v-model="f.subclassClass" aria-label="Class">
            <option value="">Any class</option>
            <option v-for="c in opts.subclassClasses" :key="c" :value="c">{{ lookup("class", c)?.name ?? titleize(c) }}</option>
          </select>

          <select v-else-if="browse.type === 'rule'" v-model="f.ruleCategory" aria-label="Rule category">
            <option value="">Any category</option>
            <option v-for="c in opts.ruleCategories" :key="c" :value="c">{{ titleize(c) }}</option>
          </select>

          <button v-if="activeFilterCount" class="secondary cx-reset" @click="resetFilters">Clear filters ({{ activeFilterCount }})</button>
        </div>

        <p class="cx-count muted">
          {{ results.length.toLocaleString() }} {{ results.length === 1 ? "entry" : "entries" }}
          <template v-if="browse.type !== 'all'"> · {{ typeInfo(browse.type)?.label }}</template>
        </p>

        <div ref="resultsEl" class="cx-table-wrap">
          <table class="cx-table">
            <thead>
              <tr>
                <th>
                  <button class="cx-sort" :class="{ on: browse.sortKey === 'name' }" @click="sortBy('name')">
                    Name <span v-if="browse.sortKey === 'name'">{{ browse.sortDir === 1 ? "▲" : "▼" }}</span>
                  </button>
                </th>
                <th v-for="c in columns" :key="c.key" :class="{ minor: c.minor, num: c.num }">
                  <button class="cx-sort" :class="{ on: browse.sortKey === c.key }" @click="sortBy(c.key)">
                    {{ c.label }} <span v-if="browse.sortKey === c.key">{{ browse.sortDir === 1 ? "▲" : "▼" }}</span>
                  </button>
                </th>
              </tr>
            </thead>
            <tbody>
              <tr
                v-for="e in visible"
                :key="e.id"
                :class="{ selected: selected?.id === e.id }"
                @click="open(e)"
              >
                <td class="cx-name">
                  <a :href="hrefFor(e)" @click.prevent>{{ e.name }}</a>
                  <span v-if="sourceOf(e) === 'crooked-moon'" class="cx-cm" title="Crooked Moon">☾</span>
                </td>
                <td v-for="c in columns" :key="c.key" :class="{ minor: c.minor, num: c.num, clip: c.key === 'summary' || c.key === 'classes' }">
                  {{ c.value(e) }}
                </td>
              </tr>
            </tbody>
          </table>
          <p v-if="!results.length" class="cx-empty muted">Nothing in the compendium matches.</p>
          <button v-if="results.length > visible.length" class="secondary cx-more" @click="browse.limit += 300">
            Show more ({{ (results.length - visible.length).toLocaleString() }} left)
          </button>
        </div>
      </div>

      <aside class="cx-detail" aria-live="polite">
        <button class="secondary cx-back" @click="backToList">‹ Back to list</button>
        <EntryDetail v-if="selected" :key="selected.id" :entry="selected" />
        <div v-else-if="notFound" class="cx-placeholder">
          <p>No compendium entry “{{ initialSlug }}” of type “{{ initialType }}”.</p>
        </div>
        <div v-else class="cx-placeholder">
          <span aria-hidden="true">☾</span>
          <p>Choose an entry to read it.</p>
          <p class="muted">Legend: <SourceBadge source="srd-5.2" /> <SourceBadge source="crooked-moon" /></p>
        </div>
      </aside>
    </div>
  </section>
</template>

<style scoped>
.cx-browser { padding-bottom: 1.5rem; }
.cx-header { gap: 1rem; }
.cx-header-title { display: flex; align-items: center; gap: 1rem; }
.cx-state { max-width: 1640px; margin: 2rem auto; text-align: center; color: var(--text-muted); }

.cx-layout {
  display: grid;
  grid-template-columns: 180px minmax(0, 1fr) minmax(360px, 0.95fr);
  gap: 1.1rem;
  max-width: 1640px;
  margin: 1.1rem auto 0;
  align-items: start;
}

.cx-types { position: sticky; top: 1rem; }
.cx-types .compendium-category { min-height: 40px; padding: 0.55rem 0.7rem; }
.cx-types .compendium-category:disabled { opacity: 0.35; }
.cx-types .compendium-category strong { font-size: 0.8rem; }

.cx-results { min-width: 0; display: flex; flex-direction: column; }
.cx-toolbar { display: flex; flex-wrap: wrap; gap: 0.5rem; align-items: center; }
.cx-search { flex: 1 1 220px; min-width: 180px; }
.cx-toolbar select { flex: 0 1 auto; min-height: 40px; max-width: 12rem; }
.cx-reset { padding: 0.5rem 0.75rem; font-size: 0.8rem; }
.cx-count { margin: 0.6rem 0 0.4rem; font-size: 0.75rem; text-transform: uppercase; letter-spacing: 0.06em; }

.cx-table-wrap {
  max-height: calc(100vh - 230px);
  overflow: auto;
  border: 1px solid #2c363e;
  border-radius: 6px;
  background: rgba(7, 13, 18, 0.6);
  -webkit-overflow-scrolling: touch;
}
.cx-table th { position: sticky; top: 0; z-index: 1; padding: 0; background: #0d151b; }
.cx-sort {
  width: 100%;
  padding: 0.5rem 0.6rem;
  border-radius: 0;
  background: transparent;
  color: var(--text-muted);
  font-size: 0.72rem;
  font-weight: 600;
  text-align: left;
  text-transform: uppercase;
  letter-spacing: 0.06em;
  white-space: nowrap;
}
.cx-sort:hover, .cx-sort.on { background: transparent; color: var(--accent); }
.cx-table td { padding: 0.42rem 0.6rem; font-size: 0.85rem; color: #b8bfc4; cursor: pointer; }
.cx-table tbody tr:hover { background: rgba(210, 154, 58, 0.06); }
.cx-table tbody tr.selected { background: rgba(210, 154, 58, 0.14); box-shadow: inset 2px 0 var(--accent); }
.cx-table .num { text-align: right; font-variant-numeric: tabular-nums; }
.cx-table th.num .cx-sort { text-align: right; }
.cx-table .clip { max-width: 18rem; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.cx-name a { color: #e6dfd3; text-decoration: none; }
.cx-table tr.selected .cx-name a { color: var(--accent); }
.cx-cm { margin-left: 0.35rem; color: #d99ac0; font-size: 0.8rem; }
.cx-empty { padding: 1.5rem; text-align: center; }
.cx-more { display: block; width: calc(100% - 1rem); margin: 0.5rem; }

.cx-detail {
  position: sticky;
  top: 1rem;
  max-height: calc(100vh - 140px);
  overflow: auto;
  padding: 1.3rem 1.4rem 1.6rem;
  border: 1px solid #35414a;
  border-radius: 6px;
  background: linear-gradient(150deg, #111b22, #071016);
  box-shadow: 0 10px 30px rgba(0, 0, 0, 0.3);
}
.cx-back { display: none; margin-bottom: 0.8rem; padding: 0.5rem 0.9rem; }
.cx-placeholder { padding: 3rem 1rem; text-align: center; color: #969fa5; }
.cx-placeholder > span { display: block; font-size: 2.4rem; color: #d29a3a; }

@media (max-width: 1280px) {
  .cx-layout { grid-template-columns: minmax(0, 1fr) minmax(340px, 1fr); }
  .cx-types {
    grid-column: 1 / -1;
    position: static;
    display: flex;
    flex-direction: row;
    overflow-x: auto;
    -webkit-overflow-scrolling: touch;
  }
  .cx-types .compendium-category {
    flex: none;
    grid-template-columns: auto auto auto;
    border-bottom: 0;
    border-right: 1px solid #263139;
  }
  .cx-types .compendium-category.active { box-shadow: inset 0 -2px #d29a3a; }
  .cx-table-wrap { max-height: calc(100vh - 290px); }
}

@media (max-width: 900px) {
  .cx-layout { grid-template-columns: minmax(0, 1fr); }
  .cx-table-wrap { max-height: none; overflow: visible; }
  .cx-table th { top: 0; }
  .cx-detail { display: none; position: static; max-height: none; overflow: visible; padding: 1rem; }
  .has-selection .cx-detail { display: block; }
  .has-selection .cx-results, .has-selection .cx-types, .has-selection .cx-header { display: none; }
  .cx-back { display: inline-block; }
  .cx-table .minor { display: none; }
  .cx-table td { padding: 0.65rem 0.6rem; }
  .cx-toolbar select { flex: 1 1 calc(50% - 0.5rem); max-width: none; }
}

@media (max-width: 760px) {
  .cx-browser.has-selection { padding-top: 0.75rem; }
  .cx-header .library-total { display: none; }
  .cx-detail { padding: 0.9rem 0.8rem 1.2rem; }
}
</style>
