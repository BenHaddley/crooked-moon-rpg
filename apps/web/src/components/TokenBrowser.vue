<script setup lang="ts">
import { ref, computed } from "vue";
import type { CharacterSheet, CompendiumEntry, Npc, PublicNpc } from "@crooked-moon/schema";
import { backendAssetUrl } from "../api/urls.js";

export type TokenBrowserPayload = {
  name: string;
  image: string | null;
  size: number;
  characterId?: string | null;
  ownerUserId?: string | null;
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
const maximumPower = ref<number | null>(null);
const inspectedMonsterId = ref<string | null>(null);

const SIZE_MAP: Record<string, number> = { tiny: 0.5, small: 1, medium: 1, large: 2, huge: 3, gargantuan: 4 };
function sizeFromCategory(category: unknown): number {
  const key = typeof category === "string" ? category.toLowerCase() : "medium";
  return SIZE_MAP[key] ?? 1;
}
function labelFromCategory(category: unknown): string {
  if (typeof category !== "string" || !category) return "Medium";
  return category[0].toUpperCase() + category.slice(1).toLowerCase();
}

const playerRows = computed(() =>
  props.partyCharacters
    .filter((c) => c.name.toLowerCase().includes(search.value.toLowerCase()))
    .map((c) => ({
      key: c.id,
      name: c.name,
      subtitle: c.classLevels[0]?.classId ?? c.backgroundId ?? "",
      image: c.image,
      power: 0, stamina: 0, speed: "—", slots: 0, reactions: 0,
      characteristics: {} as Record<string, unknown>, rulesText: "", sourcePage: null,
      payload: { name: c.name, image: c.image, size: 1, characterId: c.id, ownerUserId: c.ownerUserId } satisfies TokenBrowserPayload,
    })),
);

const monsterRows = computed(() =>
  props.monsters
    .filter((m) => m.name.toLowerCase().includes(search.value.toLowerCase()))
    .filter((m) => maximumPower.value === null || Number(m.data?.power ?? 0) <= maximumPower.value)
    .sort((a, b) => Number(a.data?.power ?? 0) - Number(b.data?.power ?? 0) || a.name.localeCompare(b.name))
    .map((m) => ({
      key: m.id,
      name: m.name,
      subtitle: `${labelFromCategory(m.data?.size)} ${typeof m.data?.creatureType === "string" ? m.data.creatureType : "Monster"}`,
      image: typeof m.data?.image === "string" ? m.data.image : null,
      power: Number(m.data?.power ?? 0),
      stamina: Number(m.data?.stamina ?? 0),
      speed: String(m.data?.speed ?? "—"),
      slots: Number(m.data?.slots ?? 0),
      reactions: Number(m.data?.reactions ?? 0),
      characteristics: (m.data?.characteristics ?? {}) as Record<string, unknown>,
      rulesText: String(m.data?.rulesText ?? ""),
      sourcePage: m.sourcePage,
      payload: {
        name: m.name,
        image: typeof m.data?.image === "string" ? m.data.image : null,
        size: sizeFromCategory(m.data?.size),
        characterId: null,
        ownerUserId: null,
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
      power: Number(n.statBlock?.power ?? 0), stamina: Number(n.statBlock?.stamina ?? 0), speed: String(n.statBlock?.speed ?? "—"),
      slots: Number(n.statBlock?.slots ?? 0), reactions: Number(n.statBlock?.reactions ?? 0),
      characteristics: (n.statBlock?.characteristics ?? {}) as Record<string, unknown>, rulesText: "", sourcePage: null,
      payload: {
        name: n.name,
        image: typeof n.statBlock?.image === "string" ? n.statBlock.image : null,
        size: sizeFromCategory(n.statBlock?.size),
        characterId: null,
        ownerUserId: null,
      } satisfies TokenBrowserPayload,
    })),
);

const rows = computed(() => (tab.value === "players" ? playerRows.value : tab.value === "monsters" ? monsterRows.value : npcRows.value));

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
      <label v-if="tab === 'monsters'" class="token-browser-power-filter">
        Maximum power
        <select v-model="maximumPower">
          <option :value="null">Any</option>
          <option v-for="power in 10" :key="power" :value="power">{{ power }}</option>
        </select>
      </label>

      <div class="token-browser-list">
        <p v-if="rows.length === 0 && tab === 'monsters'" class="muted" style="font-size: 0.85rem">
          No monsters in the compendium yet - the bestiary hasn't been transcribed into rules data yet.
        </p>
        <p v-else-if="rows.length === 0" class="muted" style="font-size: 0.85rem">Nothing found.</p>

        <div
          v-for="row in rows"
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
            <span v-if="tab === 'monsters'" class="token-browser-monster-summary">Power {{ row.power }} · Stamina {{ row.stamina }} · {{ row.speed }}</span>
          </span>
          <button v-if="tab === 'monsters'" class="secondary" style="padding: 0.2rem 0.45rem" title="Inspect stat block" @click="inspectedMonsterId = inspectedMonsterId === row.key ? null : row.key">ⓘ</button>
          <button class="secondary" style="padding: 0.2rem 0.6rem" title="Add to scene" @click="emit('add', row.payload)">+</button>
          <div v-if="tab === 'monsters' && inspectedMonsterId === row.key" class="token-browser-stat-block">
            <b>Power {{ row.power }}</b><span>Stamina {{ row.stamina }}</span><span>Speed {{ row.speed }}</span><span>Slots {{ row.slots }}</span><span>Reactions {{ row.reactions }}</span>
            <span>A {{ row.characteristics.agility ?? 0 }} · M {{ row.characteristics.mind ?? 0 }} · S {{ row.characteristics.strength ?? 0 }}</span>
            <small>Ref Book p.{{ row.sourcePage ?? '—' }}</small>
          </div>
        </div>
      </div>

      <div class="token-browser-footer">
        <button class="secondary" style="width: 100%" @click="emit('open-custom')">+ Custom Token…</button>
      </div>
    </aside>
  </div>
</template>
