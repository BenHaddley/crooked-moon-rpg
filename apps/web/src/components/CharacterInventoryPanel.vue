<script setup lang="ts">
import { computed, ref, watch } from "vue";
import { ArrowDownToLine, PackageOpen, Plus, Trash2 } from "@lucide/vue";
import type { CharacterSheet, CompendiumEntry, InventoryItem } from "@crooked-moon/schema";
import { MAX_ATTUNED_ITEMS, inventoryItemIconUrl, itemIconUrl } from "@crooked-moon/schema";
import { api, ApiError } from "../api/client.js";
import { backendAssetUrl, publicAssetUrl } from "../api/urls.js";
import { INVENTORY_BAG_ART_PATH } from "../assets/preload.js";

// D&D 5e inventory: a flat list of carried items (GET/POST/PATCH/DELETE
// /characters/:id/inventory, plus /use and /drop). `equipped` marks worn
// armor, a held shield and weapons in hand - the server derives AC and the
// attack list from it. Every action is a plain tap target: there is no
// drag-and-drop anywhere, so it works the same on touch screens.
//
// Pass either a loaded `character` sheet (the game view keeps it live from
// character:updated events) or just a `characterId`, in which case the
// panel fetches the sheet itself.
const props = defineProps<{
  character?: CharacterSheet | null;
  characterId?: string | null;
  isGm?: boolean;
  sceneId?: string | null;
  variant?: "panel" | "bag";
  refreshToken?: number;
}>();
const emit = defineEmits<{
  characterUpdated: [CharacterSheet];
  inventoryChanged: [];
}>();

const fetchedSheet = ref<CharacterSheet | null>(null);
const sheet = computed<CharacterSheet | null>(() => props.character ?? fetchedSheet.value);
const characterId = computed(() => props.character?.id ?? props.characterId ?? null);

async function loadSheet() {
  if (props.character || !props.characterId) {
    fetchedSheet.value = null;
    return;
  }
  fetchedSheet.value = await api.get<CharacterSheet>(`/characters/${props.characterId}`);
}

// Mutations that return the recomputed sheet (use, currency) flow back up
// so the parent's copy (HP bars, AC, attacks) stays current.
function acceptSheet(updated: CharacterSheet) {
  if (!props.character) fetchedSheet.value = updated;
  emit("characterUpdated", updated);
}

const items = ref<InventoryItem[]>([]);
const loading = ref(false);
const error = ref<string | null>(null);
async function fetchInventory() {
  const id = characterId.value;
  if (!id) {
    items.value = [];
    return;
  }
  loading.value = true;
  try {
    items.value = await api.get<InventoryItem[]>(`/characters/${id}/inventory`);
  } catch (err) {
    error.value = errorText(err, "Couldn't load the inventory.");
  } finally {
    loading.value = false;
  }
}
watch(() => props.refreshToken, () => void fetchInventory());
// The parent replaces the sheet on every character:updated broadcast -
// which also fires for inventory changes made elsewhere (another tab, the
// GM, a pickup on the map) - so refetch the list when the sheet's carried
// weight or attack list stops matching what we show.
watch(
  () => [props.character?.computed.carriedWeight, props.character?.computed.attacks.length, props.character?.updatedAt],
  () => {
    if (props.character && Math.abs(props.character.computed.carriedWeight - localWeight.value) > 0.001) void fetchInventory();
  },
);

function errorText(err: unknown, fallback: string): string {
  return err instanceof ApiError ? err.message : fallback;
}

const sortedItems = computed(() => [...items.value].sort((a, b) => a.sortOrder - b.sortOrder || a.label.localeCompare(b.label)));
const equippedItems = computed(() => sortedItems.value.filter((i) => i.equipped));
const carriedItems = computed(() => sortedItems.value.filter((i) => !i.equipped));
const attunedCount = computed(() => items.value.filter((i) => i.attuned).length);

const localWeight = computed(() => Math.round(items.value.reduce((sum, i) => sum + i.weight * i.quantity, 0) * 100) / 100);
const capacity = computed(() => sheet.value?.computed.carryingCapacity ?? 0);
const weightFraction = computed(() => (capacity.value > 0 ? Math.min(1, localWeight.value / capacity.value) : 0));
const overCapacity = computed(() => capacity.value > 0 && localWeight.value > capacity.value);

function formatWeight(lb: number): string {
  if (lb === 0) return "—";
  return `${Math.round(lb * 100) / 100} lb`;
}

function itemIconStyle(item: InventoryItem): Record<string, string> {
  return { backgroundImage: `url(${publicAssetUrl(inventoryItemIconUrl(item))})` };
}

function itemData(item: InventoryItem): Record<string, unknown> {
  return (item.item?.data ?? {}) as Record<string, unknown>;
}
function requiresAttunement(item: InventoryItem): boolean {
  const attunement = itemData(item).attunement;
  return attunement === true || (typeof attunement === "string" && attunement.trim() !== "");
}
function attunementNote(item: InventoryItem): string | null {
  const attunement = itemData(item).attunement;
  return typeof attunement === "string" && attunement.trim() ? attunement : null;
}
const CONSUMABLE_CATEGORIES = new Set(["potion", "ammunition", "scroll"]);
function isUsable(item: InventoryItem): boolean {
  if (item.charges !== null) return true;
  const category = itemData(item).category;
  return typeof category === "string" && CONSUMABLE_CATEGORIES.has(category);
}
function categoryLabel(item: InventoryItem): string {
  const data = itemData(item);
  const category = typeof data.category === "string" ? data.category.replace(/-/g, " ") : item.item ? "item" : "custom item";
  const rarity = typeof data.rarity === "string" && data.rarity ? ` · ${data.rarity}` : "";
  return `${category}${rarity}`;
}
function weaponLine(item: InventoryItem): string | null {
  const weapon = itemData(item).weapon as { damage?: string; damageType?: string; properties?: string[]; mastery?: string | null } | null | undefined;
  if (!weapon) return null;
  const parts = [`${weapon.damage ?? ""} ${weapon.damageType ?? ""}`.trim()];
  if (weapon.properties?.length) parts.push(weapon.properties.join(", "));
  if (weapon.mastery) parts.push(`Mastery: ${weapon.mastery}`);
  return parts.filter(Boolean).join(" · ");
}
function armorLine(item: InventoryItem): string | null {
  const armor = itemData(item).armor as { category?: string; baseAc?: number; dexCap?: number | null; strength?: number | null; stealthDisadvantage?: boolean } | null | undefined;
  if (!armor) return null;
  if (armor.category === "shield") return `Shield · +${armor.baseAc ?? 2} AC`;
  const dex = armor.dexCap === null ? " + Dex" : armor.dexCap === 0 ? "" : ` + Dex (max ${armor.dexCap})`;
  const parts = [`${armor.category ?? ""} armor · AC ${armor.baseAc ?? 10}${dex}`];
  if (armor.strength) parts.push(`Str ${armor.strength}`);
  if (armor.stealthDisadvantage) parts.push("Stealth disadvantage");
  return parts.join(" · ");
}

const expandedId = ref<string | null>(null);
const notesDraft = ref("");
const dropQuantity = ref(1);
const confirmDeleteId = ref<string | null>(null);
function toggleExpanded(item: InventoryItem) {
  error.value = null;
  confirmDeleteId.value = null;
  if (expandedId.value === item.id) {
    expandedId.value = null;
    return;
  }
  expandedId.value = item.id;
  notesDraft.value = item.notes;
  dropQuantity.value = item.quantity;
}

const busy = ref(false);
async function run<T>(action: () => Promise<T>, fallback: string): Promise<T | null> {
  if (busy.value) return null;
  busy.value = true;
  error.value = null;
  try {
    return await action();
  } catch (err) {
    error.value = errorText(err, fallback);
    return null;
  } finally {
    busy.value = false;
  }
}

async function patchItem(item: InventoryItem, patch: Partial<Pick<InventoryItem, "quantity" | "equipped" | "attuned" | "charges" | "notes" | "label" | "weight">>) {
  const id = characterId.value;
  if (!id) return;
  const updated = await run(() => api.patch<InventoryItem>(`/characters/${id}/inventory/${item.id}`, patch), "Couldn't update that item.");
  if (!updated) return;
  const index = items.value.findIndex((i) => i.id === item.id);
  if (index >= 0) items.value[index] = updated;
  emit("inventoryChanged");
}

function toggleEquipped(item: InventoryItem) {
  void patchItem(item, { equipped: !item.equipped });
}
function toggleAttuned(item: InventoryItem) {
  if (!item.attuned && attunedCount.value >= MAX_ATTUNED_ITEMS) {
    error.value = `You can be attuned to at most ${MAX_ATTUNED_ITEMS} items. End an attunement first.`;
    return;
  }
  void patchItem(item, { attuned: !item.attuned });
}
function changeQuantity(item: InventoryItem, delta: number) {
  const quantity = item.quantity + delta;
  if (quantity < 1) return;
  void patchItem(item, { quantity });
}
function changeCharges(item: InventoryItem, delta: number) {
  if (item.charges === null) return;
  const charges = Math.max(0, Math.min(item.maxCharges ?? Number.MAX_SAFE_INTEGER, item.charges + delta));
  if (charges === item.charges) return;
  void patchItem(item, { charges });
}
function saveNotes(item: InventoryItem) {
  if (notesDraft.value === item.notes) return;
  void patchItem(item, { notes: notesDraft.value });
}

async function useItem(item: InventoryItem) {
  const id = characterId.value;
  if (!id) return;
  const updated = await run(() => api.post<CharacterSheet>(`/characters/${id}/inventory/${item.id}/use`, {}), "Couldn't use that item.");
  if (!updated) return;
  acceptSheet(updated);
  await fetchInventory();
  if (!items.value.some((i) => i.id === item.id)) expandedId.value = null;
  emit("inventoryChanged");
}

// Dropping is never destructive: the item lands on this scene's map at the
// character's token, where anyone can pick it up again.
async function dropItem(item: InventoryItem) {
  const id = characterId.value;
  if (!id || !props.sceneId) return;
  const quantity = Math.max(1, Math.min(item.quantity, Math.round(dropQuantity.value) || 1));
  const dropped = await run(
    () => api.post(`/characters/${id}/inventory/${item.id}/drop`, { sceneId: props.sceneId, quantity }),
    "Couldn't drop that item - is this character's token on the map?",
  );
  if (!dropped) return;
  await fetchInventory();
  if (!items.value.some((i) => i.id === item.id)) expandedId.value = null;
  emit("inventoryChanged");
}

async function deleteItem(item: InventoryItem) {
  const id = characterId.value;
  if (!id) return;
  if (confirmDeleteId.value !== item.id) {
    confirmDeleteId.value = item.id;
    return;
  }
  const ok = await run(async () => {
    await api.delete(`/characters/${id}/inventory/${item.id}`);
    return true;
  }, "Couldn't remove that item.");
  if (!ok) return;
  items.value = items.value.filter((i) => i.id !== item.id);
  expandedId.value = null;
  confirmDeleteId.value = null;
  emit("inventoryChanged");
}

// --- Adding items: search the compendium, or type a custom label ---
const showAddForm = ref(false);
const itemCatalog = ref<CompendiumEntry[]>([]);
let catalogRequested = false;
async function ensureCatalogLoaded() {
  if (catalogRequested) return;
  catalogRequested = true;
  try {
    itemCatalog.value = await api.get<CompendiumEntry[]>("/compendium?type=item");
  } catch {
    catalogRequested = false;
  }
}
const addQuery = ref("");
const addPicked = ref<CompendiumEntry | null>(null);
const addQuantity = ref(1);
const addWeight = ref(0);
const addEquipped = ref(false);
function openAddForm() {
  showAddForm.value = true;
  expandedId.value = null;
  error.value = null;
  void ensureCatalogLoaded();
}
function resetAddForm() {
  showAddForm.value = false;
  addQuery.value = "";
  addPicked.value = null;
  addQuantity.value = 1;
  addWeight.value = 0;
  addEquipped.value = false;
}
const catalogResults = computed(() => {
  const q = addQuery.value.trim().toLowerCase();
  if (!q || addPicked.value) return [];
  const starts: CompendiumEntry[] = [];
  const contains: CompendiumEntry[] = [];
  for (const entry of itemCatalog.value) {
    const name = entry.name.toLowerCase();
    if (name.startsWith(q)) starts.push(entry);
    else if (name.includes(q)) contains.push(entry);
    if (starts.length >= 10) break;
  }
  return [...starts, ...contains].slice(0, 10);
});
function catalogLine(entry: CompendiumEntry): string {
  const data = entry.data as Record<string, unknown>;
  const parts: string[] = [];
  if (typeof data.category === "string") parts.push(data.category.replace(/-/g, " "));
  if (typeof data.rarity === "string" && data.rarity) parts.push(data.rarity);
  if (typeof data.weightLb === "number") parts.push(`${data.weightLb} lb`);
  if (typeof data.costGp === "number") parts.push(`${data.costGp} gp`);
  if (data.attunement) parts.push("attunement");
  if (data.source === "crooked-moon") parts.push("Crooked Moon");
  return parts.join(" · ");
}
function pickCatalogItem(entry: CompendiumEntry) {
  addPicked.value = entry;
  addQuery.value = entry.name;
  const weight = (entry.data as Record<string, unknown>).weightLb;
  addWeight.value = typeof weight === "number" ? weight : 0;
}
function clearPicked() {
  addPicked.value = null;
}
async function confirmAddItem() {
  const id = characterId.value;
  const label = addQuery.value.trim();
  if (!id || (!addPicked.value && !label)) return;
  const quantity = Math.max(1, Math.round(addQuantity.value) || 1);
  const body = addPicked.value
    ? { itemId: addPicked.value.id, quantity, equipped: addEquipped.value }
    : { itemId: null, label: label.slice(0, 80), quantity, equipped: addEquipped.value, weight: Math.max(0, Number(addWeight.value) || 0) };
  const created = await run(() => api.post<InventoryItem>(`/characters/${id}/inventory`, body), "Couldn't add that item.");
  if (!created) return;
  items.value = [...items.value, created];
  resetAddForm();
  emit("inventoryChanged");
}

// --- Currency ---
const COINS = [
  { key: "currencyPp", label: "PP" },
  { key: "currencyGp", label: "GP" },
  { key: "currencyEp", label: "EP" },
  { key: "currencySp", label: "SP" },
  { key: "currencyCp", label: "CP" },
] as const;
type CoinKey = (typeof COINS)[number]["key"];
const editingCoins = ref(false);
const coinDraft = ref<Record<CoinKey, number>>({ currencyPp: 0, currencyGp: 0, currencyEp: 0, currencySp: 0, currencyCp: 0 });
function startEditCoins() {
  if (!sheet.value) return;
  for (const coin of COINS) coinDraft.value[coin.key] = sheet.value[coin.key];
  editingCoins.value = true;
}
async function saveCoins() {
  const id = characterId.value;
  if (!id) return;
  const patch: Partial<Record<CoinKey, number>> = {};
  for (const coin of COINS) patch[coin.key] = Math.max(0, Math.round(Number(coinDraft.value[coin.key]) || 0));
  const updated = await run(() => api.patch<CharacterSheet>(`/characters/${id}`, patch), "Couldn't update coins.");
  if (!updated) return;
  acceptSheet(updated);
  editingCoins.value = false;
}

function initials(label: string): string {
  const words = label.split(/\s+/).filter(Boolean);
  if (words.length >= 2) return (words[0][0] + words[1][0]).toUpperCase();
  return label.slice(0, 2).toUpperCase();
}
function classSummary(character: CharacterSheet): string {
  const classes = character.classLevels.map((cl) => {
    const slug = cl.classId.split(".").pop() ?? cl.classId;
    return `${slug.charAt(0).toUpperCase()}${slug.slice(1)} ${cl.levels}`;
  });
  return classes.length ? classes.join(" / ") : `Level ${character.computed.level}`;
}

// Declared last on purpose: `immediate` runs this during setup, so every
// ref it touches (expandedId, showAddForm, ...) must already exist -
// declaring it earlier threw "Cannot access 'expandedId' before
// initialization" and the player's Inventory tab failed to render.
watch(characterId, () => {
  expandedId.value = null;
  showAddForm.value = false;
  void loadSheet();
  void fetchInventory();
}, { immediate: true });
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
        :class="{ 'has-image': !!sheet?.image }"
        :style="sheet?.image ? { backgroundImage: `url(${backendAssetUrl(sheet.image)})` } : {}"
      >{{ sheet?.image ? "" : sheet ? initials(sheet.name) : "—" }}</span>
      <div class="inv-header-text">
        <div class="inv-name">{{ sheet?.name ?? "No character selected" }}</div>
        <div v-if="sheet" class="muted inv-descriptor">{{ classSummary(sheet) }}</div>
      </div>
    </div>

    <template v-if="sheet">
      <div class="inv-stat-row">
        <!-- HP and AC are on the map's character card; this row is about gear. -->
        <span>Load <strong :class="{ 'error-text': overCapacity }">{{ localWeight }}/{{ capacity }}</strong></span>
        <span>Attuned <strong>{{ attunedCount }}/{{ MAX_ATTUNED_ITEMS }}</strong></span>
        <span>Gold <strong>{{ sheet.currencyGp }}</strong></span>
      </div>

      <div class="inv5e-body">
        <div class="inv5e-toolbar">
          <span class="inv-section-label" style="margin: 0">Inventory</span>
          <button v-if="!showAddForm" type="button" class="secondary inv5e-btn" @click="openAddForm"><Plus :size="14" /> Add item</button>
        </div>

        <form v-if="showAddForm" class="inv5e-add" @submit.prevent="confirmAddItem">
          <div class="inv5e-search">
            <input
              v-model="addQuery"
              type="text"
              maxlength="80"
              placeholder="Search the compendium, or type a custom item"
              aria-label="Item name"
              @input="clearPicked"
              @keyup.escape="resetAddForm"
            />
            <div v-if="catalogResults.length" class="inv5e-results" role="listbox">
              <button v-for="entry in catalogResults" :key="entry.id" type="button" role="option" @click="pickCatalogItem(entry)">
                <span class="inventory-item-icon inv5e-icon-sm" :style="{ backgroundImage: `url(${publicAssetUrl(itemIconUrl(entry))})` }" />
                <span class="inv5e-result-text"><strong>{{ entry.name }}</strong><small>{{ catalogLine(entry) }}</small></span>
              </button>
            </div>
          </div>
          <div class="inv5e-add-meta">
            <span v-if="addPicked" class="inv5e-picked">From compendium: {{ catalogLine(addPicked) || "item" }}</span>
            <span v-else-if="addQuery.trim()" class="inv5e-picked">Custom item</span>
            <label>Qty <input v-model.number="addQuantity" type="number" min="1" step="1" /></label>
            <label v-if="!addPicked">Weight (lb) <input v-model.number="addWeight" type="number" min="0" step="0.1" /></label>
            <label class="inv5e-check"><input v-model="addEquipped" type="checkbox" /> Equipped</label>
          </div>
          <div class="inv5e-actions">
            <button type="submit" class="inv5e-btn" :disabled="busy || (!addPicked && !addQuery.trim())">Add</button>
            <button type="button" class="secondary inv5e-btn" @click="resetAddForm">Cancel</button>
          </div>
        </form>

        <p v-if="error" class="error-text inv5e-error" role="alert">{{ error }}</p>

        <p v-if="loading && !items.length" class="muted inv5e-empty">Loading…</p>
        <p v-else-if="!items.length" class="muted inv5e-empty">Nothing carried yet.</p>

        <template v-for="group in [{ title: 'Equipped', list: equippedItems }, { title: 'Carried', list: carriedItems }]" :key="group.title">
          <div v-if="group.list.length" class="inv5e-group">
            <div class="inv5e-group-title">{{ group.title }}</div>
            <ul class="inv5e-list">
              <li v-for="item in group.list" :key="item.id" class="inv5e-item" :class="{ expanded: expandedId === item.id }">
                <button type="button" class="inv5e-row" :aria-expanded="expandedId === item.id" @click="toggleExpanded(item)">
                  <span class="inventory-item-icon inv5e-icon" :style="itemIconStyle(item)" />
                  <span class="inv5e-row-main">
                    <span class="inv5e-row-name">{{ item.label }}<span v-if="item.quantity > 1" class="inv5e-qty"> ×{{ item.quantity }}</span></span>
                    <span class="inv5e-row-meta">
                      <span>{{ formatWeight(item.weight * item.quantity) }}</span>
                      <span v-if="item.charges !== null">{{ item.charges }}/{{ item.maxCharges ?? "?" }} charges</span>
                      <span v-if="item.attuned" class="inv5e-tag attuned">Attuned</span>
                      <span v-else-if="requiresAttunement(item)" class="inv5e-tag">Needs attunement</span>
                      <span v-if="item.notes" class="inv5e-tag" title="Has notes">Notes</span>
                    </span>
                  </span>
                  <span class="inv5e-chevron" aria-hidden="true">{{ expandedId === item.id ? "▴" : "▾" }}</span>
                </button>

                <div v-if="expandedId === item.id" class="inv5e-details">
                  <div class="inv5e-detail-lines">
                    <span class="inv5e-category">{{ categoryLabel(item) }}</span>
                    <span v-if="weaponLine(item)">{{ weaponLine(item) }}</span>
                    <span v-if="armorLine(item)">{{ armorLine(item) }}</span>
                    <span v-if="item.acBonus">{{ item.acBonus > 0 ? "+" : "" }}{{ item.acBonus }} AC when equipped</span>
                    <span v-if="attunementNote(item)">Attunement {{ attunementNote(item) }}</span>
                    <span>{{ formatWeight(item.weight) }} each</span>
                    <RouterLink v-if="item.item" :to="{ name: 'compendium-entry', params: { type: 'item', slug: item.item.slug } }">Compendium entry</RouterLink>
                  </div>

                  <div class="inv5e-toggles">
                    <button type="button" class="secondary inv5e-btn" :class="{ active: item.equipped }" :aria-pressed="item.equipped" :disabled="busy" @click="toggleEquipped(item)">
                      {{ item.equipped ? "Equipped" : "Equip" }}
                    </button>
                    <button
                      v-if="requiresAttunement(item) || item.attuned"
                      type="button"
                      class="secondary inv5e-btn"
                      :class="{ active: item.attuned }"
                      :aria-pressed="item.attuned"
                      :disabled="busy || (!item.attuned && attunedCount >= MAX_ATTUNED_ITEMS)"
                      :title="!item.attuned && attunedCount >= MAX_ATTUNED_ITEMS ? `Already attuned to ${MAX_ATTUNED_ITEMS} items` : undefined"
                      @click="toggleAttuned(item)"
                    >{{ item.attuned ? "Attuned" : "Attune" }}</button>
                    <button v-if="isUsable(item)" type="button" class="inv5e-btn" :disabled="busy || (item.charges !== null && item.charges <= 0)" @click="useItem(item)">
                      {{ item.charges !== null ? "Use a charge" : "Use one" }}
                    </button>
                  </div>

                  <div class="inv5e-steppers">
                    <span class="inv5e-stepper">
                      <span>Quantity</span>
                      <button type="button" class="secondary inv5e-step" aria-label="One fewer" :disabled="busy || item.quantity <= 1" @click="changeQuantity(item, -1)">−</button>
                      <strong>{{ item.quantity }}</strong>
                      <button type="button" class="secondary inv5e-step" aria-label="One more" :disabled="busy" @click="changeQuantity(item, 1)">+</button>
                    </span>
                    <span v-if="item.charges !== null" class="inv5e-stepper">
                      <span>Charges</span>
                      <button type="button" class="secondary inv5e-step" aria-label="Spend a charge" :disabled="busy || item.charges <= 0" @click="changeCharges(item, -1)">−</button>
                      <strong>{{ item.charges }}/{{ item.maxCharges ?? "?" }}</strong>
                      <button type="button" class="secondary inv5e-step" aria-label="Regain a charge" :disabled="busy || (item.maxCharges !== null && item.charges >= item.maxCharges)" @click="changeCharges(item, 1)">+</button>
                    </span>
                  </div>

                  <label class="inv5e-notes">
                    Notes
                    <textarea v-model="notesDraft" rows="2" maxlength="2000" placeholder="Engravings, who it belonged to, how many arrows are silvered…" />
                  </label>
                  <div class="inv5e-actions">
                    <button v-if="notesDraft !== item.notes" type="button" class="inv5e-btn" :disabled="busy" @click="saveNotes(item)">Save notes</button>
                    <span class="inv5e-spacer" />
                    <template v-if="sceneId">
                      <label v-if="item.quantity > 1" class="inv5e-drop-qty">Drop <input v-model.number="dropQuantity" type="number" min="1" :max="item.quantity" /></label>
                      <button type="button" class="secondary inv5e-btn" title="Drop on the map at this character's token" :disabled="busy" @click="dropItem(item)">
                        <ArrowDownToLine :size="14" /> Drop
                      </button>
                    </template>
                    <button type="button" class="danger inv5e-btn" :disabled="busy" @click="deleteItem(item)">
                      <Trash2 :size="14" /> {{ confirmDeleteId === item.id ? "Tap again to delete" : "Delete" }}
                    </button>
                  </div>
                </div>
              </li>
            </ul>
          </div>
        </template>

        <div class="inv5e-weight">
          <div class="inv-section-label-row">
            <span class="inv-section-label" style="margin: 0">Carried weight</span>
            <span :class="overCapacity ? 'error-text' : 'muted'">{{ localWeight }} / {{ capacity }} lb</span>
          </div>
          <div class="inv5e-weight-bar"><div class="inv5e-weight-fill" :class="{ over: overCapacity }" :style="{ width: `${weightFraction * 100}%` }" /></div>
          <small v-if="overCapacity" class="error-text">Over carrying capacity - Speed drops to 5 ft.</small>
        </div>

        <div class="inv5e-coins">
          <div class="inv-section-label-row">
            <span class="inv-section-label" style="margin: 0">Coins</span>
            <button v-if="!editingCoins" type="button" class="secondary inv5e-btn" @click="startEditCoins">Edit</button>
          </div>
          <div v-if="!editingCoins" class="inv5e-coin-row">
            <span v-for="coin in COINS" :key="coin.key"><small>{{ coin.label }}</small><strong>{{ sheet[coin.key] }}</strong></span>
          </div>
          <form v-else class="inv5e-coin-row editing" @submit.prevent="saveCoins">
            <label v-for="coin in COINS" :key="coin.key"><small>{{ coin.label }}</small><input v-model.number="coinDraft[coin.key]" type="number" min="0" step="1" /></label>
            <div class="inv5e-actions" style="grid-column: 1 / -1">
              <button type="submit" class="inv5e-btn" :disabled="busy">Save</button>
              <button type="button" class="secondary inv5e-btn" @click="editingCoins = false">Cancel</button>
            </div>
          </form>
        </div>
      </div>
    </template>
    <div v-else class="inv-empty-hint">
      <PackageOpen :size="28" />
      <span>Select a linked token to see its carried equipment.</span>
    </div>
  </div>
</template>

<style scoped>
.inv5e-body { display: flex; flex-direction: column; gap: 0.55rem; min-height: 0; }
.inventory-bag > .inv5e-body {
  position: absolute;
  z-index: 3;
  left: 13%;
  right: 13%;
  top: 21%;
  bottom: 9%;
  overflow-y: auto;
  padding: 0.6rem 0.7rem;
  background: rgba(6, 9, 11, 0.82);
  border: 1px solid #5a4325;
  border-radius: 6px;
}
.inv5e-toolbar { display: flex; align-items: center; justify-content: space-between; gap: 0.5rem; margin-top: 0.4rem; }
.inv5e-btn { display: inline-flex; align-items: center; gap: 0.3rem; min-height: 2.25rem; padding: 0.35rem 0.7rem; font-size: 0.78rem; }
.inv5e-btn.active { border-color: var(--accent); color: var(--accent); background: rgba(210, 154, 58, 0.12); }
.inv5e-error { margin: 0; font-size: 0.78rem; }
.inv5e-empty { margin: 0.3rem 0; font-size: 0.8rem; }

.inv5e-add { display: flex; flex-direction: column; gap: 0.5rem; padding: 0.6rem; border: 1px solid #3a3226; background: rgba(5, 10, 14, 0.6); border-radius: 4px; }
.inv5e-search { position: relative; }
.inv5e-search input { width: 100%; }
.inv5e-results { display: flex; flex-direction: column; margin-top: 0.3rem; max-height: 260px; overflow-y: auto; border: 1px solid var(--border); background: #091015; }
.inv5e-results button { display: flex; align-items: center; gap: 0.5rem; min-height: 2.6rem; padding: 0.35rem 0.5rem; text-align: left; border: 0; border-bottom: 1px solid #1c252c; border-radius: 0; background: transparent; color: var(--text); }
.inv5e-results button:hover, .inv5e-results button:focus-visible { background: rgba(210, 154, 58, 0.12); }
.inv5e-result-text { display: flex; flex-direction: column; min-width: 0; }
.inv5e-result-text small { color: var(--text-muted); font-size: 0.68rem; text-transform: capitalize; }
.inv5e-add-meta { display: flex; flex-wrap: wrap; align-items: center; gap: 0.5rem 0.8rem; font-size: 0.75rem; color: var(--text-muted); }
.inv5e-add-meta label { display: flex; flex-direction: row; align-items: center; gap: 0.3rem; }
.inv5e-add-meta input[type="number"] { width: 4.5rem; }
.inv5e-picked { flex-basis: 100%; color: var(--accent); text-transform: capitalize; }
.inv5e-check input { width: auto; }

.inv5e-group-title { color: #b5aa98; font-size: 0.65rem; letter-spacing: 0.08em; text-transform: uppercase; margin: 0.2rem 0 0.3rem; }
.inv5e-list { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 0.3rem; }
.inv5e-item { border: 1px solid #2d3740; background: rgba(5, 10, 14, 0.55); border-radius: 4px; }
.inv5e-item.expanded { border-color: rgba(210, 154, 58, 0.55); }
.inv5e-row { display: flex; align-items: center; gap: 0.6rem; width: 100%; min-height: 3rem; padding: 0.35rem 0.55rem; border: 0; border-radius: 4px; background: transparent; color: var(--text); text-align: left; }
.inv5e-row:hover { background: rgba(210, 154, 58, 0.06); }
.inv5e-icon { flex: 0 0 36px; width: 36px; height: 36px; }
.inv5e-icon-sm { flex: 0 0 26px; width: 26px; height: 26px; }
.inv5e-row-main { display: flex; flex-direction: column; flex: 1; min-width: 0; }
.inv5e-row-name { color: #ead9b7; font-size: 0.85rem; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.inv5e-qty { color: var(--text-muted); }
.inv5e-row-meta { display: flex; flex-wrap: wrap; gap: 0.25rem 0.55rem; color: var(--text-muted); font-size: 0.68rem; }
.inv5e-tag { padding: 0 0.3rem; border: 1px solid #3c4650; border-radius: 3px; }
.inv5e-tag.attuned { border-color: #7a5fb0; color: #c3aef0; }
.inv5e-chevron { color: var(--text-muted); }

.inv5e-details { display: flex; flex-direction: column; gap: 0.5rem; padding: 0.2rem 0.6rem 0.6rem; border-top: 1px solid #222c33; }
.inv5e-detail-lines { display: flex; flex-direction: column; gap: 0.1rem; font-size: 0.72rem; color: var(--text-muted); }
.inv5e-category { color: #cdbb98; text-transform: capitalize; }
.inv5e-toggles, .inv5e-actions { display: flex; flex-wrap: wrap; align-items: center; gap: 0.4rem; }
.inv5e-spacer { flex: 1; }
.inv5e-steppers { display: flex; flex-wrap: wrap; gap: 0.5rem 1rem; }
.inv5e-stepper { display: inline-flex; align-items: center; gap: 0.35rem; font-size: 0.75rem; color: var(--text-muted); }
.inv5e-stepper strong { min-width: 2.2rem; text-align: center; color: var(--text); }
.inv5e-step { width: 2.25rem; height: 2.25rem; padding: 0; display: inline-flex; align-items: center; justify-content: center; font-size: 1rem; }
.inv5e-notes { display: flex; flex-direction: column; gap: 0.25rem; font-size: 0.72rem; color: var(--text-muted); }
.inv5e-notes textarea { width: 100%; resize: vertical; font-size: 0.8rem; }
.inv5e-drop-qty { display: flex; flex-direction: row; align-items: center; gap: 0.3rem; font-size: 0.72rem; color: var(--text-muted); }
.inv5e-drop-qty input { width: 3.6rem; }

.inv5e-weight, .inv5e-coins { padding: 0.55rem 0.65rem; border: 1px solid #303a40; background: rgba(5, 10, 14, 0.55); font-size: 0.75rem; }
.inv5e-weight-bar { height: 8px; margin-top: 0.35rem; border-radius: 2px; background: #11181d; overflow: hidden; }
.inv5e-weight-fill { height: 100%; background: var(--accent); box-shadow: 0 0 7px rgba(210, 154, 58, 0.25); }
.inv5e-weight-fill.over { background: var(--danger); }
.inv5e-coin-row { display: grid; grid-template-columns: repeat(5, 1fr); gap: 0.3rem; margin-top: 0.35rem; }
.inv5e-coin-row > span, .inv5e-coin-row > label { display: flex; flex-direction: column; align-items: center; gap: 0.1rem; padding: 0.3rem 0.1rem; border: 1px solid #2d3740; background: rgba(5, 10, 14, 0.55); }
.inv5e-coin-row small { color: var(--text-muted); font-size: 0.62rem; }
.inv5e-coin-row input { width: 100%; text-align: center; padding: 0.25rem; }
</style>
