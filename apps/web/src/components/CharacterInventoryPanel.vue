<script setup lang="ts">
import { computed, ref, watch } from "vue";
import { MoreVertical, PackageOpen, Plus, HeartCrack, ArrowDownToLine } from "@lucide/vue";
import type { CharacterSheet, InventoryItem, InventorySlotId, CompendiumEntry } from "@crooked-moon/schema";
import { HAND_SLOT_IDS, BELT_SLOT_IDS, BACKPACK_SLOT_IDS, BACKPACK_SLOT_COUNT, backpackSlotIndex, inventoryItemIconUrl } from "@crooked-moon/schema";
import { api } from "../api/client.js";
import { backendAssetUrl, publicAssetUrl } from "../api/urls.js";
import { INVENTORY_BAG_ART_PATH } from "../assets/preload.js";

// Real, persisted inventory - one row per occupied slot, fetched from
// /characters/:id/inventory and mutated through PUT/DELETE/use (see
// apps/server/src/routes/characters.ts). There's no item compendium yet
// (only species/class/background/monster exist as compendium types), so
// items are freeform label+bulk+charges rather than referencing a shared
// item definition. Two things ARE real rules, confirmed directly against
// the rulebook: Bulk capacity - "Character can carry,
// normally, 6+Strength in bulk" (encumbered) with a hard max of
// 10+Strength (line ~516). And "Charges" - many tools (Healer's Bag,
// Handyman's Tools, etc.) literally "Contain 10 charges" per their
// equipment entries (~line 9331).
//
// The slot layout itself is a physical model rather than a generic
// "Equipped" section: 2 Hands (what you're holding), 4 Belt (quick access),
// 10 Backpack (stowed, and the only row a wound can cost you a slot from).
const HAND_SLOT_LABELS: Record<string, string> = { "hand:0": "Hand 1", "hand:1": "Hand 2" };

function itemIconStyle(item: InventoryItem): Record<string, string> {
  return { backgroundImage: `url(${publicAssetUrl(inventoryItemIconUrl(item))})` };
}

const props = defineProps<{ character: CharacterSheet | null; isGm?: boolean; sceneId?: string | null; variant?: "panel" | "bag"; refreshToken?: number }>();
// Favor/Stamina: both freeform GM-adjusted resources (see CharacterSchema in
// packages/schema/src/character.ts for why Stamina has no formula), so both
// mutations are emitted up to GameView rather than PATCHed directly from
// here, matching how every other character mutation on this screen flows
// through GameView's own API calls.
const emit = defineEmits<{
  changeFavor: [delta: number];
  changeStamina: [delta: number];
  characterUpdated: [CharacterSheet];
  inventoryChanged: [];
}>();

// Currency: rolled at character creation from the class's real starting-
// gold text (see routes/characters.ts), GM-adjustable the same way as
// Favor/Stamina but via a typed amount rather than +/-1 - copper totals
// are routinely in the thousands.
const editingGold = ref(false);
const goldInputGp = ref(0);
async function saveGold() {
  if (!props.character) return;
  const currentGc = Math.max(0, Math.round(goldInputGp.value));
  const updated = await api.patch<CharacterSheet>(`/characters/${props.character.id}`, { currentGc });
  emit("characterUpdated", updated);
  editingGold.value = false;
}

// Real item catalog (see rules/legacy/items.json / wiki/06-Equipment) -
// fetched once and filtered client-side as the GM/player types, so adding
// an item can pick a real weapon/armor/gear entry instead of only ever
// typing a freeform label. Selecting one auto-fills bulk/AC from real data;
// the underlying inventory row is still freeform label+bulk+charges+AC (no
// schema change here), this just gives the form something real to copy
// from instead of a blank guess.
const itemCatalog = ref<CompendiumEntry[]>([]);
let catalogLoaded = false;
async function ensureCatalogLoaded() {
  if (catalogLoaded) return;
  catalogLoaded = true;
  itemCatalog.value = await api.get<CompendiumEntry[]>("/compendium?type=item");
}
const catalogQuery = ref("");
const catalogResults = computed(() => {
  const q = catalogQuery.value.trim().toLowerCase();
  if (!q) return [];
  return itemCatalog.value.filter((e) => e.name.toLowerCase().includes(q)).slice(0, 8);
});
function catalogItemLine(entry: CompendiumEntry): string {
  const data = entry.data as Record<string, unknown>;
  if (data.category === "weapon") return `${data.price ?? ""} · ${data.damage ?? ""} · Bulk ${data.bulk ?? ""} · ${(data.traits as string[] | undefined)?.join(", ") ?? ""}`;
  if (data.category === "armor") return `${data.price ?? ""} · AC ${data.acBonus ?? 0 >= 0 ? "+" : ""}${data.acBonus ?? 0} · Bulk ${data.bulk ?? ""} · ${(data.traits as string[] | undefined)?.join(", ") ?? ""}`;
  return `${data.price ?? ""} · Bulk ${data.bulk ?? ""}`;
}
function bulkToNumber(bulk: unknown): number {
  if (bulk === "L" || bulk === "l") return 0.1;
  const n = Number(bulk);
  return Number.isFinite(n) && n > 0 ? n : 0.1;
}
function pickCatalogItem(entry: CompendiumEntry) {
  const data = entry.data as Record<string, unknown>;
  newItemLabel.value = entry.name;
  newItemId.value = entry.id;
  newItemBulk.value = bulkToNumber(data.bulk);
  if (data.category === "armor") newItemAcBonus.value = Number(data.acBonus) || 0;
  catalogQuery.value = "";
}

const itemsBySlot = ref<Map<string, InventoryItem>>(new Map());
async function fetchInventory() {
  itemsBySlot.value = new Map();
  if (!props.character) return;
  const items = await api.get<InventoryItem[]>(`/characters/${props.character.id}/inventory`);
  itemsBySlot.value = new Map(items.map((i) => [i.slot, i]));
}
watch(() => props.character?.id, fetchInventory, { immediate: true });
watch(() => props.refreshToken, fetchInventory);

const wounded = computed(() => new Set(props.character?.woundedBackpackSlots ?? []));
const hands = computed(() => HAND_SLOT_IDS.map((s) => itemsBySlot.value.get(s) ?? null));
const belt = computed(() => BELT_SLOT_IDS.map((s) => itemsBySlot.value.get(s) ?? null));
const backpack = computed(() => BACKPACK_SLOT_IDS.map((s) => itemsBySlot.value.get(s) ?? null));
const backpackUsed = computed(() => backpack.value.filter((i) => i !== null).length);

const totalBulk = computed(() => {
  const items = [...itemsBySlot.value.values()];
  return Math.round(items.reduce((sum, i) => sum + i.bulk, 0) * 10) / 10;
});
// The "6+/10+ Strength" thresholds are carried over from the old (wrong)
// book and are NOT confirmed against Playtest 2 - see docs/playtest2-
// migration.md's "Bulk" row (unresolved, blocked on the Characters/Ref
// booklet). Kept functional rather than removed so bulk tracking still
// works, but treat these two numbers as placeholders, not a verified rule.
const encumberedAt = computed(() => (props.character ? 6 + props.character.strength : 0));
const maxBulk = computed(() => (props.character ? 10 + props.character.strength : 0));
const bulkFraction = computed(() => (maxBulk.value > 0 ? Math.min(1, totalBulk.value / maxBulk.value) : 0));
const isEncumbered = computed(() => totalBulk.value > encumberedAt.value);
const staminaFraction = computed(() => (props.character && props.character.maxStamina > 0 ? Math.min(1, props.character.currentStamina / props.character.maxStamina) : 0));

function initials(label: string): string {
  const words = label.split(/\s+/).filter(Boolean);
  if (words.length >= 2) return (words[0][0] + words[1][0]).toUpperCase();
  return label.slice(0, 2).toUpperCase();
}

function bulkLabel(item: InventoryItem): string {
  return item.bulk < 1 ? "L" : `${item.bulk}`;
}

function itemSummary(item: InventoryItem): string {
  const data = item.item?.data;
  const category = typeof data?.category === "string" ? data.category : "Custom item";
  const group = typeof data?.group === "string" ? ` • ${data.group}` : "";
  const parts = [`${item.label.toUpperCase()}`, `${category}${group}`, `Bulk: ${bulkLabel(item)}`];
  if (typeof data?.damage === "string") parts.push(`Damage: ${data.damage}`);
  if (Array.isArray(data?.traits) && data.traits.length) parts.push(`Traits: ${data.traits.join(", ")}`);
  if (item.charges !== null) parts.push(`Charges: ${item.charges}/${item.maxCharges}`);
  if (item.acBonus !== 0) parts.push(`AC: ${item.acBonus > 0 ? "+" : ""}${item.acBonus}`);
  parts.push("Click for details");
  return parts.join("\n");
}

const selectedItem = ref<InventoryItem | null>(null);
function selectItem(item: InventoryItem | null) {
  if (!item) return;
  selectedItem.value = selectedItem.value?.id === item.id ? null : item;
}

async function useSelectedItem() {
  const item = selectedItem.value;
  if (!item || !props.character || item.charges === null || item.charges <= 0) return;
  const updated = await api.post<InventoryItem>(`/characters/${props.character.id}/inventory/${item.slot}/use`, {});
  itemsBySlot.value.set(item.slot, updated);
  itemsBySlot.value = new Map(itemsBySlot.value);
  selectedItem.value = updated;
  emit("inventoryChanged");
}

// Dropping is never destructive - it moves the item onto this scene's map
// as world loot at the character's own token position (see
// dropInventoryItemToScene on the server). Requires a scene context, which
// GameView always has once a character/token is selected.
const dropError = ref<string | null>(null);
async function dropSelectedItem() {
  const item = selectedItem.value;
  if (!item || !props.character || !props.sceneId) return;
  dropError.value = null;
  try {
    await api.post(`/characters/${props.character.id}/inventory/${item.slot}/drop`, { sceneId: props.sceneId });
    itemsBySlot.value.delete(item.slot);
    itemsBySlot.value = new Map(itemsBySlot.value);
    selectedItem.value = null;
    emit("inventoryChanged");
  } catch {
    dropError.value = "Couldn't drop that item - is this character on the map in this scene?";
  }
}

// Drag-to-swap: two PUT calls (source gets the target's prior contents,
// target gets the source's), or a DELETE when the target was empty - the
// server has no dedicated swap endpoint, this is just the client issuing
// the two writes the visible outcome implies.
const dragSource = ref<InventorySlotId | null>(null);
const dragTarget = ref<InventorySlotId | null>(null);
function onSlotDragStart(slot: InventorySlotId, item: InventoryItem | null) {
  if (!item) return;
  dragSource.value = slot;
}
function onSlotDragEnd() {
  dragSource.value = null;
  dragTarget.value = null;
}
async function onSlotDrop(targetSlot: InventorySlotId) {
  const sourceSlot = dragSource.value;
  dragSource.value = null;
  dragTarget.value = null;
  if (!sourceSlot || sourceSlot === targetSlot || !props.character) return;
  const characterId = props.character.id;
  const moving = itemsBySlot.value.get(sourceSlot)!;
  const displaced = itemsBySlot.value.get(targetSlot) ?? null;

  await api.put(`/characters/${characterId}/inventory/${targetSlot}`, { itemId: moving.itemId, label: moving.label, charges: moving.charges, maxCharges: moving.maxCharges, quantity: moving.quantity, bulk: moving.bulk, acBonus: moving.acBonus });
  if (displaced) {
    await api.put(`/characters/${characterId}/inventory/${sourceSlot}`, { itemId: displaced.itemId, label: displaced.label, charges: displaced.charges, maxCharges: displaced.maxCharges, quantity: displaced.quantity, bulk: displaced.bulk, acBonus: displaced.acBonus });
  } else {
    await api.delete(`/characters/${characterId}/inventory/${sourceSlot}`);
  }
  await fetchInventory();
  emit("inventoryChanged");
}

// Adding an item: click an empty slot to open a small inline form rather
// than a full item picker - a real search over the item catalog above
// covers the common case (pick a real weapon/armor/gear entry, its real
// bulk/AC fills in below), a freeform name is still the fallback for
// anything not in the book yet.
const editingSlot = ref<InventorySlotId | null>(null);
const newItemLabel = ref("");
const newItemId = ref<string | null>(null);
const newItemHasCharges = ref(false);
const newItemMaxCharges = ref(10);
const newItemAcBonus = ref(1);
const newItemBulk = ref(0.1);
const editingIsHandSlot = computed(() => editingSlot.value?.startsWith("hand:") ?? false);
function startAddItem(slot: InventorySlotId) {
  editingSlot.value = slot;
  newItemLabel.value = "";
  newItemId.value = null;
  newItemHasCharges.value = false;
  newItemMaxCharges.value = 10;
  newItemAcBonus.value = 1;
  newItemBulk.value = editingIsHandSlot.value ? 1 : 0.1;
  catalogQuery.value = "";
  void ensureCatalogLoaded();
}
function cancelAddItem() {
  editingSlot.value = null;
  emit("inventoryChanged");
}
async function confirmAddItem() {
  const slot = editingSlot.value;
  if (!slot || !newItemLabel.value.trim() || !props.character) return;
  const item = await api.put<InventoryItem>(`/characters/${props.character.id}/inventory/${slot}`, {
    itemId: newItemId.value,
    label: newItemLabel.value.trim(),
    charges: newItemHasCharges.value ? newItemMaxCharges.value : null,
    maxCharges: newItemHasCharges.value ? newItemMaxCharges.value : null,
    quantity: 1,
    bulk: newItemBulk.value,
    acBonus: editingIsHandSlot.value ? newItemAcBonus.value : 0,
  });
  itemsBySlot.value.set(slot, item);
  itemsBySlot.value = new Map(itemsBySlot.value);
  editingSlot.value = null;
}

// Taking a wound: the GM signals it happened, the player (viewing the same
// panel) picks which Backpack slot carries it. The slot stays fully usable
// - any item there is untouched - so there's nothing to confirm beyond the
// choice of slot itself (see WoundBackpackSlotInputSchema).
const showWoundPicker = ref(false);
const woundError = ref<string | null>(null);
function openWoundPicker() {
  woundError.value = null;
  showWoundPicker.value = true;
}
function closeWoundPicker() {
  showWoundPicker.value = false;
}
async function confirmWound(index: number) {
  if (!props.character) return;
  woundError.value = null;
  try {
    const updated = await api.post<CharacterSheet>(`/characters/${props.character.id}/wounds`, { slot: `backpack:${index}` });
    emit("characterUpdated", updated);
    closeWoundPicker();
  } catch {
    woundError.value = "Couldn't apply that wound.";
  }
}

// Direct per-slot toggle in the main Backpack grid - lets the player (not
// just the GM) mark their own slot wounded/healed without going through the
// header picker. Both directions are instant now that a wound has no
// destructive side effect.
function toggleSlotWound(index: number) {
  if (wounded.value.has(index)) {
    void healSlot(index);
  } else {
    void confirmWound(index);
  }
}
async function healSlot(index: number) {
  if (!props.character) return;
  woundError.value = null;
  try {
    const updated = await api.delete<CharacterSheet>(`/characters/${props.character.id}/wounds/backpack:${index}`);
    emit("characterUpdated", updated);
    emit("inventoryChanged");
  } catch {
    woundError.value = "Couldn't heal that slot.";
  }
}

const descriptor = computed(() => {
  if (!props.character) return "";
  // Class/level are unconfirmed as Playtest 2 concepts (see docs/playtest2-
  // migration.md) - fall back to background, or nothing, rather than a
  // stale "Level N Class" string.
  const cls = props.character.classLevels[0]?.classId;
  return cls ?? props.character.backgroundId ?? "";
});
</script>

<template>
  <div class="inv-panel card" :class="{ 'inventory-bag': variant === 'bag' }">
    <img
      v-if="variant === 'bag'"
      class="inventory-bag-art"
      :src="publicAssetUrl(INVENTORY_BAG_ART_PATH)"
      alt=""
      aria-hidden="true"
      draggable="false"
    />
    <div class="inv-header">
      <span
        class="inv-portrait"
        :class="{ 'has-image': !!character?.image }"
        :style="character?.image ? { backgroundImage: `url(${backendAssetUrl(character.image)})` } : {}"
      >{{ character?.image ? "" : character ? initials(character.name) : "—" }}</span>
      <div class="inv-header-text">
        <div class="inv-name">{{ character?.name ?? "No character selected" }}</div>
        <div class="muted inv-descriptor">{{ descriptor }}</div>
      </div>
      <button
        v-if="isGm && character"
        class="secondary icon-button"
        title="Take a wound (lose a Backpack slot)"
        aria-label="Take a wound"
        @click="openWoundPicker"
      >
        <HeartCrack :size="15" />
      </button>
      <button class="secondary inv-header-menu icon-button" title="Character options" type="button" aria-label="Character options">
        <MoreVertical :size="16" />
      </button>
    </div>

    <template v-if="character">
      <div class="inv-stat-row">
        <span>A <strong>{{ character.agility >= 0 ? "+" : "" }}{{ character.agility }}</strong></span>
        <span>M <strong>{{ character.mind >= 0 ? "+" : "" }}{{ character.mind }}</strong></span>
        <span>S <strong>{{ character.strength >= 0 ? "+" : "" }}{{ character.strength }}</strong></span>
        <span>Stamina <strong>{{ character.currentStamina }}/{{ character.maxStamina }}</strong></span>
        <span class="favor-stat">
          Favor <strong>{{ character.favor }}</strong>
          <template v-if="isGm">
            <button type="button" class="favor-btn" title="Spend/reduce Favor" :disabled="character.favor <= 0" @click="emit('changeFavor', -1)">−</button>
            <button type="button" class="favor-btn" title="Award Favor" @click="emit('changeFavor', 1)">+</button>
          </template>
        </span>
      </div>

      <div class="gold-row">
        <span>Gold <strong>{{ character.currentGc }} gc</strong></span>
        <template v-if="isGm">
          <button v-if="!editingGold" type="button" class="favor-btn" title="Set gold" @click="editingGold = true; goldInputGp = character.currentGc">✎</button>
          <template v-else>
            <input v-model.number="goldInputGp" type="number" min="0" step="1" style="width: 70px" title="Gold coins" @keyup.enter="saveGold" />
            <button type="button" class="favor-btn" title="Save" @click="saveGold">✓</button>
            <button type="button" class="favor-btn" title="Cancel" @click="editingGold = false">✕</button>
          </template>
        </template>
      </div>

      <div class="stamina-section">
        <div class="inv-section-label-row">
          <span class="inv-section-label" style="margin-top: 0">Stamina</span>
          <span class="muted" style="font-size: 0.78rem">
            {{ character.currentStamina }} / {{ character.maxStamina }}
            <template v-if="isGm">
              <button type="button" class="favor-btn" title="Spend Stamina" :disabled="character.currentStamina <= 0" @click="emit('changeStamina', -1)">−</button>
              <button type="button" class="favor-btn" title="Restore Stamina" :disabled="character.currentStamina >= character.maxStamina" @click="emit('changeStamina', 1)">+</button>
            </template>
          </span>
        </div>
        <div class="stamina-bar">
          <div class="stamina-bar-fill" :style="{ width: `${staminaFraction * 100}%` }" />
        </div>
      </div>

      <div class="inv-section-label">Hands</div>
      <div class="inv-hand-row">
        <div
          v-for="key in HAND_SLOT_IDS"
          :key="key"
          class="hand-slot"
          :class="{
            empty: !itemsBySlot.get(key),
            occupied: !!itemsBySlot.get(key),
            selected: selectedItem?.id === itemsBySlot.get(key)?.id,
            'drag-source': dragSource === key,
            'drag-valid': dragTarget === key && dragSource !== key,
          }"
          :title="itemsBySlot.get(key) ? itemSummary(itemsBySlot.get(key)!) : `Empty ${HAND_SLOT_LABELS[key]} slot`"
          :draggable="!!itemsBySlot.get(key)"
          @dragstart="onSlotDragStart(key, itemsBySlot.get(key) ?? null)"
          @dragend="onSlotDragEnd"
          @dragenter.prevent="dragTarget = key"
          @dragover.prevent
          @dragleave="dragTarget === key && (dragTarget = null)"
          @drop="onSlotDrop(key)"
          @click="itemsBySlot.get(key) ? selectItem(itemsBySlot.get(key)!) : startAddItem(key)"
        >
          <span class="hand-slot-type">{{ HAND_SLOT_LABELS[key] }}</span>
          <span v-if="itemsBySlot.get(key)" class="inventory-item-icon equip-slot-icon" :style="itemIconStyle(itemsBySlot.get(key)!)" />
          <Plus v-else class="empty-slot-plus" :size="18" />
          <span class="hand-slot-label">{{ itemsBySlot.get(key)?.label ?? "Empty" }}</span>
          <span v-if="itemsBySlot.get(key)" class="slot-meta">×{{ itemsBySlot.get(key)!.quantity }}</span>
        </div>
      </div>

      <div class="inv-section-label">Belt</div>
      <div class="belt-row">
        <div
          v-for="(item, i) in belt"
          :key="BELT_SLOT_IDS[i]"
          class="belt-slot"
          :class="{
            empty: !item,
            occupied: !!item,
            selected: selectedItem?.id === item?.id,
            'drag-source': dragSource === BELT_SLOT_IDS[i],
            'drag-valid': dragTarget === BELT_SLOT_IDS[i] && dragSource !== BELT_SLOT_IDS[i],
          }"
          :title="item ? itemSummary(item) : `Empty Belt ${i + 1} slot`"
          :draggable="!!item"
          @dragstart="onSlotDragStart(BELT_SLOT_IDS[i], item)"
          @dragend="onSlotDragEnd"
          @dragenter.prevent="dragTarget = BELT_SLOT_IDS[i]"
          @dragover.prevent
          @dragleave="dragTarget === BELT_SLOT_IDS[i] && (dragTarget = null)"
          @drop="onSlotDrop(BELT_SLOT_IDS[i])"
          @click="item ? selectItem(item) : startAddItem(BELT_SLOT_IDS[i])"
        >
          <span class="slot-number">{{ i + 1 }}</span>
          <span v-if="item" class="inventory-item-icon item-icon" :style="itemIconStyle(item)" />
          <span v-if="item" class="item-label">{{ item.label }}</span>
          <span v-if="item" class="slot-meta">×{{ item.quantity }}</span>
          <span v-if="item?.charges !== null && item?.maxCharges" class="usage-pips" :title="`${item.charges}/${item.maxCharges} charges`">
            <span v-for="p in item!.maxCharges" :key="p" class="pip" :class="{ filled: p <= (item!.charges ?? 0) }" />
          </span>
        </div>
      </div>

      <div class="inv-section-label inv-section-label-row">
        <span>Backpack</span>
        <span class="muted">
          {{ backpackUsed }} / {{ BACKPACK_SLOT_COUNT }} used
          <template v-if="wounded.size"> · {{ wounded.size }} wounded{{ character.computed.speedPenalty ? `, Speed ${-character.computed.speedPenalty}` : "" }}</template>
        </span>
      </div>
      <div v-if="character.computed.isDead" class="wound-picker-warning" style="margin-bottom: 0.5rem">Every Backpack slot is wounded - this character has died.</div>
      <div class="backpack-grid">
        <div
          v-for="(item, i) in backpack"
          :key="BACKPACK_SLOT_IDS[i]"
          class="backpack-slot"
          :class="{
            empty: !item,
            occupied: !!item,
            wounded: wounded.has(i),
            selected: selectedItem?.id === item?.id,
            'drag-source': dragSource === BACKPACK_SLOT_IDS[i],
            'drag-valid': dragTarget === BACKPACK_SLOT_IDS[i] && dragSource !== BACKPACK_SLOT_IDS[i],
          }"
          :title="item ? `${itemSummary(item)}${wounded.has(i) ? ' — wounded slot (Speed -1)' : ''}` : wounded.has(i) ? `Backpack ${i + 1} - wounded, click to heal` : `Empty Backpack ${i + 1} - click to wound, or + to add an item`"
          :draggable="!!item"
          @dragstart="onSlotDragStart(BACKPACK_SLOT_IDS[i], item)"
          @dragend="onSlotDragEnd"
          @dragenter.prevent="dragTarget = BACKPACK_SLOT_IDS[i]"
          @dragover.prevent
          @dragleave="dragTarget === BACKPACK_SLOT_IDS[i] && (dragTarget = null)"
          @drop="onSlotDrop(BACKPACK_SLOT_IDS[i])"
          @click="item ? selectItem(item) : toggleSlotWound(i)"
        >
          <button
            type="button"
            class="slot-wound-toggle"
            :title="wounded.has(i) ? 'Heal this wound' : 'Wound this slot'"
            :aria-label="wounded.has(i) ? `Heal Backpack ${i + 1}` : `Wound Backpack ${i + 1}`"
            @click.stop="toggleSlotWound(i)"
          ><HeartCrack :size="11" /></button>
          <template v-if="item">
            <span v-if="wounded.has(i)" class="wound-badge" title="Wounded slot">✕</span>
            <span class="inventory-item-icon item-icon" :style="itemIconStyle(item)" />
            <span class="item-label">{{ item.label }}</span>
            <span class="slot-meta">×{{ item.quantity }}</span>
          </template>
          <template v-else-if="wounded.has(i)">
            <span class="wound-mark">✕</span>
            <span class="wound-slot-label">Wounded · tap to heal</span>
          </template>
          <button
            v-else
            type="button"
            class="empty-slot-add"
            title="Add an item to this slot"
            :aria-label="`Add item to Backpack ${i + 1}`"
            @click.stop="startAddItem(BACKPACK_SLOT_IDS[i])"
          ><Plus class="empty-slot-plus" :size="18" /></button>
        </div>
      </div>

      <div v-if="editingSlot" class="item-inspector item-add-form">
        <div class="item-catalog-search">
          <input
            v-model="newItemLabel"
            type="text"
            placeholder="Item name… (search the book or type freely)"
            autofocus
            @input="catalogQuery = newItemLabel"
            @keyup.enter="catalogResults.length ? pickCatalogItem(catalogResults[0]) : confirmAddItem()"
            @keyup.escape="cancelAddItem"
          />
          <div v-if="catalogResults.length" class="item-catalog-results">
            <button v-for="entry in catalogResults" :key="entry.id" type="button" @click="pickCatalogItem(entry)">
              <strong>{{ entry.name }}</strong>
              <small>{{ catalogItemLine(entry) }}</small>
            </button>
          </div>
        </div>
        <label style="flex-direction: row; align-items: center; gap: 0.3rem; font-size: 0.7rem">
          Bulk
          <input v-model.number="newItemBulk" type="number" min="0" step="0.1" style="width: 48px" title="0.1 = Light" />
        </label>
        <template v-if="editingIsHandSlot">
          <label style="flex-direction: row; align-items: center; gap: 0.3rem; font-size: 0.7rem">
            AC Bonus
            <input v-model.number="newItemAcBonus" type="number" style="width: 48px" />
          </label>
        </template>
        <template v-else>
          <label style="flex-direction: row; align-items: center; gap: 0.3rem; font-size: 0.7rem">
            <input v-model="newItemHasCharges" type="checkbox" style="width: auto" />
            Charges
          </label>
          <input v-if="newItemHasCharges" v-model.number="newItemMaxCharges" type="number" min="1" style="width: 56px" />
        </template>
        <button type="button" :disabled="!newItemLabel.trim()" @click="confirmAddItem">Add</button>
        <button type="button" class="secondary" @click="cancelAddItem">Cancel</button>
      </div>

      <div v-else-if="selectedItem" class="item-inspector">
        <span class="inventory-item-icon item-inspector-icon" :style="itemIconStyle(selectedItem)" />
        <div class="item-inspector-copy">
          <strong>{{ selectedItem.label }}</strong>
          <small v-if="selectedItem.item">{{ String(selectedItem.item.data.category ?? 'Item') }}<template v-if="selectedItem.item.data.group"> · {{ String(selectedItem.item.data.group) }}</template></small>
          <span>
            {{ selectedItem.bulk < 1 ? "Light" : `${selectedItem.bulk} Bulk` }}
            <template v-if="selectedItem.charges !== null"> · {{ selectedItem.charges }}/{{ selectedItem.maxCharges }} charges</template>
            <template v-if="selectedItem.acBonus !== 0"> · {{ selectedItem.acBonus > 0 ? "+" : "" }}{{ selectedItem.acBonus }} AC</template>
          </span>
          <span v-if="selectedItem.item?.data.damage">Damage: {{ String(selectedItem.item.data.damage) }}</span>
          <span v-if="selectedItem.item?.data.hands">Hands: {{ String(selectedItem.item.data.hands) }}</span>
          <span v-if="Array.isArray(selectedItem.item?.data.traits) && selectedItem.item.data.traits.length">{{ selectedItem.item.data.traits.join(' · ') }}</span>
          <span v-if="selectedItem.item?.data.description">{{ String(selectedItem.item.data.description) }}</span>
          <RouterLink v-if="selectedItem.item" :to="{ name: 'compendium-entry', params: { type: 'item', slug: selectedItem.item.slug } }">View Compendium Entry</RouterLink>
        </div>
        <button
          v-if="selectedItem.charges !== null"
          type="button"
          :disabled="selectedItem.charges <= 0"
          @click="useSelectedItem"
        >
          Use
        </button>
        <button type="button" class="secondary icon-button" title="Drop to the ground" aria-label="Drop item to the ground" :disabled="!sceneId" @click="dropSelectedItem">
          <ArrowDownToLine :size="15" />
        </button>
      </div>
      <div v-if="dropError" class="wound-picker-warning">{{ dropError }}</div>

      <div class="bulk-section">
        <div class="inv-section-label-row">
          <span class="inv-section-label" style="margin-top: 0">Bulk</span>
          <span :class="isEncumbered ? 'error-text' : 'muted'" style="font-size: 0.78rem">{{ totalBulk }} / {{ maxBulk }}</span>
        </div>
        <div class="bulk-bar">
          <div class="bulk-bar-fill" :class="{ over: isEncumbered }" :style="{ width: `${bulkFraction * 100}%` }" />
        </div>
        <div class="muted" style="font-size: 0.7rem; margin-top: 0.15rem">Encumbered at {{ encumberedAt }}</div>
      </div>
    </template>
    <div v-else class="inv-empty-hint">
      <PackageOpen :size="28" />
      <span>Select a linked token to see its carried equipment.</span>
    </div>

    <div v-if="showWoundPicker" class="modal-backdrop" @click.self="closeWoundPicker">
      <div class="modal">
        <h3 style="margin-top: 0">Choose Wounded Slot</h3>
        <p class="muted" style="font-size: 0.8rem">Pick which Backpack slot carries this wound. The slot and any item in it stay usable - a wounded slot that also holds an item costs Speed -1. Death occurs once all 10 slots are wounded.</p>
        <div class="wound-picker-grid">
          <button
            v-for="(item, i) in backpack"
            :key="i"
            type="button"
            class="wound-picker-slot"
            :disabled="wounded.has(i)"
            :style="wounded.has(i) ? { opacity: 0.35, cursor: 'not-allowed' } : {}"
            @click="confirmWound(i)"
          >
            <div>Backpack {{ i + 1 }}</div>
            <div class="item-label">{{ wounded.has(i) ? "Wounded" : item ? item.label : "Empty" }}</div>
          </button>
        </div>
        <div v-if="woundError" class="wound-picker-warning">{{ woundError }}</div>
        <div class="modal-actions" style="margin-top: 0.8rem">
          <button type="button" class="secondary" @click="closeWoundPicker">Close</button>
        </div>
      </div>
    </div>
  </div>
</template>
