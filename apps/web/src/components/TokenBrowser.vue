<script setup lang="ts">
import { ref, computed } from "vue";
import type { CharacterSheet, CompendiumEntry, Npc, PublicNpc } from "@crooked-moon/schema";
import { backendAssetUrl } from "../api/urls.js";

export type TokenBrowserPayload = {
  name: string;
  image: string | null;
  // Omitted for monster tokens: the server sizes them from the stat block.
  size?: number;
  characterId?: string | null;
  ownerUserId?: string | null;
  // Compendium monster id (e.g. "monster.goblin-warrior"); the server fills
  // in the token's HP, AC and size from the stat block.
  monsterId?: string | null;
};

const props = defineProps<{
  open: boolean;
  partyCharacters: CharacterSheet[];
  monsters: CompendiumEntry[];
  npcs: (Npc | PublicNpc)[];
}>();

const emit = defineEmits<{
  close: [];
  add: [payload: TokenBrowserPayload];
  "drag-start": [payload: TokenBrowserPayload];
  "open-custom": [];
}>();

type TabId = "players" | "monsters" | "npcs";
const tab = ref<TabId>("players");
const search = ref("");
const maximumCr = ref<number | null>(null);
const sourceFilter = ref<"all" | "srd-5.2" | "crooked-moon">("all");
const inspectedMonsterId = ref<string | null>(null);

const SIZE_MAP: Record<string, number> = { tiny: 0.5, small: 1, medium: 1, large: 2, huge: 3, gargantuan: 4 };
function sizeFromCategory(category: unknown): number {
  const key = typeof category === "string" ? category.toLowerCase() : "medium";
  return SIZE_MAP[key] ?? 1;
}

// "1/8" -> 0.125, "10" -> 10. Unknown CRs sort last.
function crValue(cr: unknown): number {
  if (typeof cr === "number") return cr;
  if (typeof cr !== "string" || !cr.trim()) return 99;
  const [num, den] = cr.split("/").map(Number);
  if (den) return num / den;
  return Number.isFinite(num) ? num : 99;
}
const CR_FILTERS = [0, 0.25, 0.5, 1, 2, 3, 4, 5, 6, 8, 10, 15, 20, 30];
function crLabel(value: number): string {
  if (value === 0.125) return "1/8";
  if (value === 0.25) return "1/4";
  if (value === 0.5) return "1/2";
  return String(value);
}

function modifier(score: unknown): string {
  const n = typeof score === "number" ? score : 10;
  const mod = Math.floor((n - 10) / 2);
  return `${n} (${mod >= 0 ? "+" : ""}${mod})`;
}
function speedText(speed: unknown): string {
  if (typeof speed === "number") return `${speed} ft.`;
  if (speed && typeof speed === "object") {
    return Object.entries(speed as Record<string, unknown>)
      .map(([kind, feet]) => (kind === "walk" ? `${feet} ft.` : `${kind} ${feet} ft.`))
      .join(", ");
  }
  return typeof speed === "string" ? speed : "—";
}
type NamedText = { name: string; text: string };
function namedList(value: unknown): NamedText[] {
  return Array.isArray(value) ? (value as NamedText[]).filter((a) => a && typeof a.name === "string") : [];
}

const ABILITY_KEYS = [["strength", "STR"], ["dexterity", "DEX"], ["constitution", "CON"], ["intelligence", "INT"], ["wisdom", "WIS"], ["charisma", "CHA"]] as const;

const playerRows = computed(() =>
  props.partyCharacters
    .filter((c) => c.name.toLowerCase().includes(search.value.toLowerCase()))
    .map((c) => ({
      key: c.id,
      name: c.name,
      subtitle: `Level ${c.computed.level} ${c.classLevels.map((cl) => cl.classId.split(".").pop()).join(" / ")} · HP ${c.currentHp}/${c.maxHp} · AC ${c.computed.armorClass}`,
      image: c.image,
      payload: { name: c.name, image: c.image, size: 1, characterId: c.id, ownerUserId: c.ownerUserId } satisfies TokenBrowserPayload,
    })),
);

const monsterRows = computed(() =>
  props.monsters
    .filter((m) => m.name.toLowerCase().includes(search.value.toLowerCase()))
    .filter((m) => sourceFilter.value === "all" || m.data?.source === sourceFilter.value)
    .filter((m) => maximumCr.value === null || crValue(m.data?.challengeRating) <= maximumCr.value)
    .sort((a, b) => crValue(a.data?.challengeRating) - crValue(b.data?.challengeRating) || a.name.localeCompare(b.name))
    .map((m) => ({
      key: m.id,
      name: m.name,
      cr: String(m.data?.challengeRating ?? "—"),
      size: String(m.data?.size ?? "Medium"),
      creatureType: typeof m.data?.creatureType === "string" ? m.data.creatureType : "Creature",
      hp: Number(m.data?.hitPoints ?? 0),
      ac: Number(m.data?.armorClass ?? 10),
      speed: speedText(m.data?.speed),
      abilities: (m.data?.abilities ?? {}) as Record<string, unknown>,
      actions: [...namedList(m.data?.actions), ...namedList(m.data?.bonusActions)],
      traits: namedList(m.data?.traits),
      senses: typeof m.data?.senses === "string" ? m.data.senses : "",
      source: m.data?.source === "crooked-moon" ? "Crooked Moon" : "SRD",
      image: typeof m.data?.image === "string" ? m.data.image : null,
      payload: {
        name: m.name,
        image: typeof m.data?.image === "string" ? m.data.image : null,
        characterId: null,
        ownerUserId: null,
        monsterId: m.id,
      } satisfies TokenBrowserPayload,
    })),
);

const npcRows = computed(() =>
  props.npcs
    .filter((n) => n.name.toLowerCase().includes(search.value.toLowerCase()))
    .map((n) => ({
      key: n.id,
      name: n.name,
      subtitle: "isSecret" in n && n.isSecret ? "NPC · secret" : "NPC",
      image: typeof n.statBlock?.image === "string" ? n.statBlock.image : null,
      payload: {
        name: n.name,
        image: typeof n.statBlock?.image === "string" ? n.statBlock.image : null,
        size: sizeFromCategory(n.statBlock?.size),
        characterId: null,
        ownerUserId: null,
        // An NPC can point at a compendium stat block to fight with it.
        monsterId: typeof n.statBlock?.monsterId === "string" ? n.statBlock.monsterId : null,
      } satisfies TokenBrowserPayload,
    })),
);

const simpleRows = computed(() => (tab.value === "players" ? playerRows.value : npcRows.value));

function onDragStart(event: DragEvent, payload: TokenBrowserPayload) {
  event.dataTransfer?.setData("application/x-crooked-moon-token", JSON.stringify(payload));
  event.dataTransfer!.effectAllowed = "copy";
  emit("drag-start", payload);
}
</script>

<template>
  <div v-if="open" class="token-browser-shell">
    <aside class="token-browser">
      <div class="token-browser-header">
        <h3 style="margin: 0">Tokens</h3>
        <button class="secondary" style="padding: 0.2rem 0.5rem" @click="emit('close')">✕</button>
      </div>

      <div class="token-browser-tabs">
        <button class="secondary" :class="{ active: tab === 'players' }" @click="tab = 'players'">Players</button>
        <button class="secondary" :class="{ active: tab === 'monsters' }" @click="tab = 'monsters'">Monsters</button>
        <button class="secondary" :class="{ active: tab === 'npcs' }" @click="tab = 'npcs'">NPCs</button>
      </div>

      <input v-model="search" type="text" :placeholder="`Search ${tab}...`" style="margin-top: 0.75rem" />
      <div v-if="tab === 'monsters'" class="token-browser-filters">
        <label class="token-browser-power-filter">
          Max CR
          <select v-model="maximumCr">
            <option :value="null">Any</option>
            <option v-for="cr in CR_FILTERS" :key="cr" :value="cr">{{ crLabel(cr) }}</option>
          </select>
        </label>
        <label class="token-browser-power-filter">
          Source
          <select v-model="sourceFilter">
            <option value="all">All</option>
            <option value="srd-5.2">SRD 5.2</option>
            <option value="crooked-moon">Crooked Moon</option>
          </select>
        </label>
      </div>

      <div class="token-browser-list">
        <template v-if="tab === 'monsters'">
          <p v-if="monsterRows.length === 0" class="muted" style="font-size: 0.85rem">No monsters match.</p>
          <div
            v-for="row in monsterRows"
            :key="row.key"
            class="token-browser-row"
            draggable="true"
            @dragstart="onDragStart($event, row.payload)"
          >
            <span class="token-browser-portrait" :style="row.image ? { backgroundImage: `url(${backendAssetUrl(row.image)})` } : {}">
              <span v-if="!row.image">{{ row.name.slice(0, 2).toUpperCase() }}</span>
            </span>
            <span class="token-browser-info">
              <span class="token-browser-name">{{ row.name }}</span>
              <span class="token-browser-subtitle muted">{{ row.size }} {{ row.creatureType }} · {{ row.source }}</span>
              <span class="token-browser-monster-summary">CR {{ row.cr }} · HP {{ row.hp }} · AC {{ row.ac }}</span>
            </span>
            <button class="secondary token-browser-row-btn" title="Inspect stat block" :aria-expanded="inspectedMonsterId === row.key" @click="inspectedMonsterId = inspectedMonsterId === row.key ? null : row.key">ⓘ</button>
            <button class="secondary token-browser-row-btn" title="Add to scene" @click="emit('add', row.payload)">+</button>
            <div v-if="inspectedMonsterId === row.key" class="token-browser-stat-block">
              <b>CR {{ row.cr }}</b><span>AC {{ row.ac }}</span><span>HP {{ row.hp }}</span><span>Speed {{ row.speed }}</span>
              <span class="token-browser-abilities">
                <span v-for="[key, abbr] in ABILITY_KEYS" :key="key"><small>{{ abbr }}</small> {{ modifier(row.abilities[key]) }}</span>
              </span>
              <span v-if="row.senses">{{ row.senses }}</span>
              <span v-if="row.traits.length"><strong>Traits:</strong> {{ row.traits.map((t) => t.name).join(", ") }}</span>
              <span v-if="row.actions.length"><strong>Actions:</strong> {{ row.actions.map((a) => a.name).join(", ") }}</span>
              <RouterLink :to="{ name: 'compendium-entry', params: { type: 'monster', slug: row.key.split('.').slice(1).join('.') } }">Full stat block</RouterLink>
            </div>
          </div>
        </template>
        <template v-else>
          <p v-if="simpleRows.length === 0" class="muted" style="font-size: 0.85rem">Nothing found.</p>
          <div
            v-for="row in simpleRows"
            :key="row.key"
            class="token-browser-row"
            draggable="true"
            @dragstart="onDragStart($event, row.payload)"
          >
            <span class="token-browser-portrait" :style="row.image ? { backgroundImage: `url(${backendAssetUrl(row.image)})` } : {}">
              <span v-if="!row.image">{{ row.name.slice(0, 2).toUpperCase() }}</span>
            </span>
            <span class="token-browser-info">
              <span class="token-browser-name">{{ row.name }}</span>
              <span class="token-browser-subtitle muted">{{ row.subtitle }}</span>
            </span>
            <button class="secondary token-browser-row-btn" title="Add to scene" @click="emit('add', row.payload)">+</button>
          </div>
        </template>
      </div>

      <div class="token-browser-footer">
        <button class="secondary" style="width: 100%" @click="emit('open-custom')">+ Custom Token…</button>
      </div>
    </aside>
  </div>
</template>

<style scoped>
.token-browser-filters { display: flex; gap: 0.5rem; flex-wrap: wrap; }
.token-browser-row-btn { padding: 0.35rem 0.6rem; min-width: 2.1rem; min-height: 2.1rem; }
.token-browser-abilities { display: grid; grid-template-columns: repeat(3, 1fr); gap: 0.15rem 0.5rem; }
.token-browser-abilities small { color: var(--text-muted); }
</style>
