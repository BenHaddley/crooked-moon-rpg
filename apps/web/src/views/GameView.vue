<script setup lang="ts">
import { ref, computed, watch, onMounted, onBeforeUnmount, nextTick } from "vue";
import { useRouter } from "vue-router";
import { Application, BlurFilter, Container, Graphics, Text, Sprite, Assets, Texture } from "pixi.js";
import type { Scene, Token, ServerGameEvent, CharacterSheet, CombatEncounterWithParticipants, Wall, WallType, RollMode, CompendiumEntry, Npc, PublicNpc, DroppedItem, SceneMapAsset, StorageHealth, AbilityName, SkillName, SceneCheckView, SceneListItem, JournalCheck, Quest } from "@crooked-moon/schema";
import { ABILITY_ABBREVIATIONS, ABILITY_NAMES, SKILLS, SKILL_NAMES, inventoryItemIconUrl, UNARMED_STRIKE_WEAPON_ID } from "@crooked-moon/schema";
import { api } from "../api/client.js";
import { apiUrl, backendAssetUrl, publicAssetUrl } from "../api/urls.js";
import { GameSocket, type GameSocketStatus } from "../api/gameSocket.js";
import { useAuthStore } from "../stores/auth.js";
import TokenBrowser, { type TokenBrowserPayload } from "../components/TokenBrowser.vue";
import AssetsDrawer, { type AssetBrowserPayload } from "../components/AssetsDrawer.vue";
import JournalList from "../components/JournalList.vue";
import DiceOverlay from "../components/DiceOverlay.vue";
import CharacterInventoryPanel from "../components/CharacterInventoryPanel.vue";
import CharacterSheetView from "./CharacterSheetView.vue";

const props = defineProps<{ id: string }>();
const auth = useAuthStore();
const router = useRouter();

const scene = ref<(Scene & { role: string; tokens: Token[] }) | null>(null);
// Who's currently connected to this scene's WS room - the server already
// tracks this correctly (broadcastPresence in game-socket.ts, fired on
// every connect/disconnect) and was broadcasting it the whole time; nothing
// on the client ever read the event.
const presenceUsers = ref<string[]>([]);
const connectionStatus = ref<GameSocketStatus>("connecting");
let hasConnectedOnce = false;
// null = no map configured or still loading; a string means it failed after
// exhausting retries - see loadMapImage(). Distinct from connectionStatus:
// the map can fail to load even on a healthy socket (e.g. a storage outage
// on the file-serving path), and the socket can drop without the map ever
// having been touched.
const mapLoadFailedUrl = ref<string | null>(null);
// GM-only - ordinary players don't need to know about server infrastructure
// unless it's actively affecting them (which shows up as mapLoadFailedUrl
// or connectionStatus instead).
const storageHealth = ref<StorageHealth | null>(null);
let storagePoll: ReturnType<typeof setInterval> | null = null;
async function refetchAfterReconnect() {
  if (!scene.value) return;
  // A previous failure might have been transient (the exact class of bug
  // this hardening pass exists for) - worth a fresh attempt whenever we
  // regain a live connection, not just on the initial scene load.
  if (mapLoadFailedUrl.value) void loadMapImage();
  const [freshScene, freshCombat, freshDropped, freshMapAssets, freshCharacters] = await Promise.all([
    api.get<Scene & { role: string; tokens: Token[] }>(`/scenes/${props.id}`),
    api.get<CombatEncounterWithParticipants | null>(`/scenes/${props.id}/combat`),
    api.get<DroppedItem[]>(`/scenes/${props.id}/dropped-items`),
    api.get<SceneMapAsset[]>(`/scenes/${props.id}/map-assets`),
    api.get<CharacterSheet[]>(`/campaigns/${scene.value.campaignId}/characters`),
  ]);
  scene.value = freshScene;
  combat.value = freshCombat;
  // A disconnected client's cached HP/conditions/inventory can't be trusted
  // once reconnected - this is what character:updated covers live, but a
  // dropped socket misses those broadcasts entirely, so the reconnect path
  // needs its own full refetch the same way scene/combat/tokens already do.
  partyCharacters.value = freshCharacters;
  for (const token of freshScene.tokens) renderToken(token);
  for (const existingId of [...tokenSprites.keys()]) {
    if (!freshScene.tokens.some((t) => t.id === existingId)) removeTokenSprite(existingId);
  }
  for (const item of droppedItems.value) removeDroppedItemSprite(item.id);
  droppedItems.value = freshDropped;
  for (const item of freshDropped) renderDroppedItem(item);
  for (const mapAsset of mapAssets.value) removeMapAssetSprite(mapAsset.id);
  mapAssets.value = freshMapAssets;
  for (const mapAsset of freshMapAssets) renderMapAsset(mapAsset);
  void loadQuests();
  const freshChecks = await api.get<SceneCheckView[]>(`/scenes/${props.id}/checks`).catch(() => null);
  if (freshChecks) {
    for (const check of sceneChecks.value) removeSceneCheckSprite(check.id);
    sceneChecks.value = freshChecks;
    for (const check of freshChecks) renderSceneCheck(check);
  }
  drawWalls();
  drawFog();
}
const canvasContainer = ref<HTMLDivElement | null>(null);
const diceOverlay = ref<InstanceType<typeof DiceOverlay> | null>(null);
const partyCharacters = ref<CharacterSheet[]>([]);
const campaignScenes = ref<SceneListItem[]>([]);
// Scenes holding the party (player tokens placed, or players connected right
// now) float to the top of the GM's list; the rest keep their order.
function scenePlayerCount(s: SceneListItem): number {
  return Math.max(s.playerTokens?.length ?? 0, s.playersOnline ?? 0);
}
const sortedCampaignScenes = computed(() =>
  campaignScenes.value
    .map((s, index) => ({ s, index }))
    .sort((a, b) => Number(scenePlayerCount(b.s) > 0) - Number(scenePlayerCount(a.s) > 0) || a.index - b.index)
    .map(({ s }) => s),
);
// Debounced refresh after something that changes who is where (a token
// placed/removed here, someone joining/leaving this table).
let sceneListRefreshTimer: ReturnType<typeof setTimeout> | null = null;
function refreshSceneListSoon() {
  if (scene.value?.role !== "gm") return;
  if (sceneListRefreshTimer) clearTimeout(sceneListRefreshTimer);
  sceneListRefreshTimer = setTimeout(async () => {
    if (!scene.value) return;
    try {
      campaignScenes.value = await api.get<SceneListItem[]>(`/campaigns/${scene.value.campaignId}/scenes`);
    } catch { /* next poll will catch up */ }
  }, 600);
}
function scenePlayersTitle(s: SceneListItem): string {
  const parts = [s.name];
  if (s.playerTokens?.length) parts.push(`Party here: ${s.playerTokens.join(", ")}`);
  if (s.playersOnline) parts.push(`${s.playersOnline} player${s.playersOnline === 1 ? "" : "s"} connected`);
  return parts.join("\n");
}
const enteringSceneName = ref<string | null>(null);
let playerScenePoll: ReturnType<typeof setInterval> | null = null;
// Keeps the Tokens > Players list (TokenBrowser.vue) current as the
// campaign roster changes - a new member's character, a replacement PC
// after death, or a character's campaign/owner reassignment. None of that
// produces a WS broadcast into this scene's room (character:updated only
// reaches scenes where the character already has a placed token, and
// campaign-membership changes have no scene to broadcast into at all), so
// this can't just be "wait for the next event" - it's polled instead, same
// reasoning as storagePoll/playerScenePoll above.
let partyCharactersPoll: ReturnType<typeof setInterval> | null = null;
const showCreateScene = ref(false);
const showMapUploadPrompt = ref(false);
const newSceneName = ref("");
const pendingMapUploadSceneId = ref<string | null>(null);
const newSceneMapInput = ref<HTMLInputElement | null>(null);

const showTokenBrowser = ref(false);
const monsterCompendium = ref<CompendiumEntry[]>([]);
const campaignNpcs = ref<(Npc | PublicNpc)[]>([]);

const showAssetsDrawer = ref(false);
const mapAssets = ref<SceneMapAsset[]>([]);
// Kept fully separate from selectedTokenId/targetedTokenId/selectedDroppedItem
// - this app never conflates different selection concepts.
const selectedMapAssetId = ref<string | null>(null);
const selectedMapAsset = computed(() => mapAssets.value.find((a) => a.id === selectedMapAssetId.value) ?? null);
// Shift-clicked assets, ON TOP OF selectedMapAssetId (kept as the "primary"
// selection so every existing single-select UI - the Inspector panel, the
// floating transform toolbar - keeps working completely unchanged). Empty
// unless the GM is actively multi-selecting. groupSelectedMapAssetIds is
// the union of the two, used for the "N selected" group toolbar, group
// delete, and group move (dragging the primary drags every id in this set
// by the same delta - see beginAssetGesture's move handler).
const additionalSelectedMapAssetIds = ref<Set<string>>(new Set());
const groupSelectedMapAssetIds = computed(() => {
  if (!selectedMapAssetId.value) return additionalSelectedMapAssetIds.value;
  return new Set([selectedMapAssetId.value, ...additionalSelectedMapAssetIds.value]);
});
// Removes one id from the group regardless of whether it's currently the
// primary or an "additional" member - used both by shift-click-to-remove
// and by anything that deletes/invalidates an asset out from under an
// active group selection (deleteMapAsset, the map-asset:deleted WS event).
function deselectMapAsset(id: string) {
  if (selectedMapAssetId.value === id) {
    // Promote the first extra id (if any) to primary, so the Inspector
    // panel still has something sensible to show.
    const [firstExtra] = additionalSelectedMapAssetIds.value;
    selectedMapAssetId.value = firstExtra ?? null;
    if (firstExtra) {
      const next = new Set(additionalSelectedMapAssetIds.value);
      next.delete(firstExtra);
      additionalSelectedMapAssetIds.value = next;
    }
  } else if (additionalSelectedMapAssetIds.value.has(id)) {
    const next = new Set(additionalSelectedMapAssetIds.value);
    next.delete(id);
    additionalSelectedMapAssetIds.value = next;
  }
}
function toggleGroupSelect(id: string) {
  if (id === selectedMapAssetId.value || additionalSelectedMapAssetIds.value.has(id)) {
    deselectMapAsset(id);
  } else if (selectedMapAssetId.value) {
    additionalSelectedMapAssetIds.value = new Set(additionalSelectedMapAssetIds.value).add(id);
  } else {
    selectedMapAssetId.value = id; // nothing primary yet - this becomes it
  }
}
function clearGroupSelection() {
  additionalSelectedMapAssetIds.value = new Set();
}

// Active "ghost" placement session for an asset picked from the drawer's
// Place button/double-click (drag-and-drop is a separate, already-precise
// one-shot path via placeMapAssetFromDrawer - this is for repeated/precise
// click-to-place instead). Null when not placing.
interface PlacementState {
  assetFileId: string;
  name: string;
  thumbnailUrl: string | null;
  category: string;
  rotation: number; // radians
  scale: number;
  flipH: boolean;
  flipV: boolean;
  sticky: boolean;
  snap: boolean;
  randomRotation: boolean;
  randomScale: boolean;
}
const placement = ref<PlacementState | null>(null);
const assetsDrawerRef = ref<InstanceType<typeof AssetsDrawer> | null>(null);

const targetedTokenId = ref<string | null>(null);
const targetedToken = computed(() => scene.value?.tokens.find((t) => t.id === targetedTokenId.value) ?? null);

type LogEntry =
  | { kind: "chat"; authorName: string; text: string; at: string }
  | { kind: "roll"; authorName: string; expression: string; mode: RollMode; rolls: number[]; total: number; at: string }
  | {
      kind: "check";
      characterName: string;
      label: string;
      ability: AbilityName;
      skill: string | null;
      savingThrow: boolean;
      bonus: number;
      rolls: number[];
      total: number;
      isNatural20: boolean;
      isNatural1: boolean;
      // Set when rolled against a DC (a map check or a "DC 14" roll); the
      // DC and outcome text are only known to the roller and the GM.
      dc?: number | null;
      success?: boolean | null;
      outcome?: string | null;
      condition?: string | null;
      helpedBy?: string | null;
      at: string;
    }
  | {
      kind: "attack";
      attackerName: string;
      targetName: string;
      targetTokenId: string;
      weaponName: string;
      mode: RollMode;
      d20Rolls: number[];
      attackBonus: number;
      attackTotal: number;
      targetAc: number;
      hit: boolean;
      critical: boolean;
      damageExpression: string | null;
      damageRolls: number[];
      damageTotal: number;
      damageType: string | null;
      at: string;
    }
  | {
      kind: "damage";
      targetName: string;
      source: { kind: "attack"; weaponName: string } | { kind: "expression"; expression: string; rolls: number[] };
      healing: boolean;
      amount: number;
      adjustedAmount: number;
      temporaryHpLost: number;
      damageType: string | null;
      previousHp: number;
      newHp: number;
      maxHp: number;
      at: string;
    }
  | { kind: "error"; message: string };
const log = ref<LogEntry[]>([]);
function formatTime(iso: string): string {
  const d = new Date(iso);
  return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
}
const chatText = ref("");
const diceExpression = ref("1d20");
const rollMode = ref<RollMode>("normal");
const showDicePopover = ref(false);
const sidebarTab = ref<"combat" | "inventory" | "chat" | "journal">("inventory");
// On a phone the side panel is a bottom sheet over the map (see the
// max-width: 900px block in main.css), so start with it closed and let the
// map have the screen.
const PHONE_LAYOUT_QUERY = "(max-width: 900px)";
const sidebarCollapsed = ref(typeof window !== "undefined" && window.matchMedia?.(PHONE_LAYOUT_QUERY).matches === true);
const showInventoryBag = ref(false);
const inventoryRevision = ref(0);
// Attack picker for the Actions panel: a character's sheet attacks (keyed
// by inventory item id, or the Unarmed Strike sentinel) or a monster's stat
// block attack actions (keyed by action name). See attackOptionsFor().
const attackChoice = ref<string | null>(null);
// Advantage/disadvantage for the attack and check buttons in the Actions
// panel (the dice popover keeps its own rollMode for freeform rolls).
const actionRollMode = ref<RollMode>("normal");
type CheckKind = "skill" | "ability" | "save";
const checkKind = ref<CheckKind>("skill");
const checkAbility = ref<AbilityName>("strength");
const checkSkill = ref<SkillName>("perception");
const gmDamageExpression = ref("1d8+3");
const gmDamageType = ref("");
const SRD_CONDITION_NAMES = ["Blinded", "Charmed", "Deafened", "Exhaustion", "Frightened", "Grappled", "Incapacitated", "Invisible", "Paralyzed", "Petrified", "Poisoned", "Prone", "Restrained", "Stunned", "Unconscious"];
const DAMAGE_TYPES = ["acid", "bludgeoning", "cold", "fire", "force", "lightning", "necrotic", "piercing", "poison", "psychic", "radiant", "slashing", "thunder"];

const showAddToken = ref(false);
const newTokenName = ref("");
const newTokenCharacterId = ref<string | null>(null);
const newTokenGmOnly = ref(false);
const newTokenVisionRadius = ref<number | null>(6);

const combat = ref<CombatEncounterWithParticipants | null>(null);
const showStartCombat = ref(false);

// The party's current goal for the map's top bar: the first unfinished
// objective of the most recently updated active quest (or the quest's own
// title when it has no open objectives). Refetched on quests:changed.
const campaignQuests = ref<Quest[]>([]);
async function loadQuests() {
  if (!scene.value) return;
  campaignQuests.value = await api.get<Quest[]>(`/campaigns/${scene.value.campaignId}/quests`).catch(() => campaignQuests.value);
}
const questGoal = computed(() => {
  const active = campaignQuests.value.filter((q) => q.status === "active").sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  for (const quest of active) {
    const next = quest.objectives.find((o) => !o.done);
    if (next) return { title: quest.title, objective: next.text, description: quest.description };
  }
  const quest = active[0];
  return quest ? { title: quest.title, objective: quest.title, description: quest.description } : null;
});

// Canvas interaction mode. "select" drags tokens (the default); the others
// repurpose canvas clicks for a different tool, one at a time.
type Mode = "select" | "pan" | "wall" | "measure" | "ping" | "fog" | "check";
const mode = ref<Mode>("select");
const measureText = ref("");
const zoomPercent = ref(100);
const fogSubMode = ref<"reveal" | "hide">("reveal");
const previewAsPlayer = ref(false);

// Only real layers that already exist as their own Pixi containers -
// no checkboxes for Objects/Effects/Lights, since those systems don't
// exist yet and a checkbox that toggles nothing would be worse than no
// checkbox at all.
const showLayersPopover = ref(false);
const LAYER_KEYS = ["map", "grid", "tokens", "walls", "fog"] as const;
const layerVisibility = ref<Record<(typeof LAYER_KEYS)[number], boolean>>({ map: true, grid: true, tokens: true, walls: true, fog: true });
function applyLayerVisibility() {
  if (mapSprite) mapSprite.visible = layerVisibility.value.map;
  if (gridLayer) gridLayer.visible = layerVisibility.value.grid;
  if (tokenLayer) tokenLayer.visible = layerVisibility.value.tokens;
  if (wallLayer) wallLayer.visible = layerVisibility.value.walls;
  if (fogLayer) fogLayer.visible = layerVisibility.value.fog;
}
watch(layerVisibility, applyLayerVisibility, { deep: true });

const TOOLS: { id: Mode; label: string; icon: string; key: string }[] = [
  { id: "select", label: "Select", icon: "⛶", key: "v" },
  { id: "pan", label: "Pan", icon: "⇄", key: "h" },
  { id: "measure", label: "Measure", icon: "↔", key: "m" },
  { id: "ping", label: "Ping", icon: "◎", key: "p" },
  { id: "wall", label: "Walls", icon: "▦", key: "w" },
  { id: "fog", label: "Fog", icon: "▨", key: "f" },
  { id: "check", label: "Checks", icon: "◆", key: "k" },
];
const GM_ONLY_TOOLS: Mode[] = ["wall", "fog", "check"];
const visibleTools = computed(() => TOOLS.filter((t) => !GM_ONLY_TOOLS.includes(t.id) || scene.value?.role === "gm"));

const showSceneSettings = ref(false);
const settingsTab = ref<"general" | "grid">("general");
const sceneNameForm = ref("");
const savingName = ref(false);
const mapUploading = ref(false);
const uploadError = ref<string | null>(null);
const gridForm = ref({
  gridSize: 50,
  gridOffsetX: 0,
  gridOffsetY: 0,
  width: 30,
  height: 20,
  gridOpacity: 100,
  gridVisible: true,
  snapToGrid: true,
  feetPerCell: 5,
});
const gridSaving = ref(false);
let gridSnapshot: typeof gridForm.value | null = null;

function safeLocalStorageGet(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}
function safeLocalStorageSet(key: string, value: string) {
  try {
    localStorage.setItem(key, value);
  } catch {
    // private-mode/blocked storage - collapsing scenes just won't persist
  }
}
const scenesCollapsed = ref(safeLocalStorageGet("crooked-moon.scenesCollapsed") === "1");
function toggleScenesCollapsed() {
  scenesCollapsed.value = !scenesCollapsed.value;
  safeLocalStorageSet("crooked-moon.scenesCollapsed", scenesCollapsed.value ? "1" : "0");
}

function openSceneSettings(tab: "general" | "grid" = "general") {
  // Every existing caller already only renders this button for the GM
  // (see the v-if="scene.role === 'gm'" guards throughout the template) -
  // checked here too so the header's Grid/Snap buttons (visible to
  // everyone, since players legitimately benefit from seeing the current
  // values) can share this same function without opening an edit panel a
  // player has no business changing.
  if (!scene.value || scene.value.role !== "gm") return;
  const s = scene.value;
  gridForm.value = {
    gridSize: s.gridSize,
    gridOffsetX: s.gridOffsetX,
    gridOffsetY: s.gridOffsetY,
    width: s.width,
    height: s.height,
    gridOpacity: s.gridOpacity,
    gridVisible: s.gridVisible,
    snapToGrid: s.snapToGrid,
    feetPerCell: s.feetPerCell,
  };
  gridSnapshot = { ...gridForm.value };
  sceneNameForm.value = s.name;
  settingsTab.value = tab;
  showSceneSettings.value = true;
}

async function saveSceneName() {
  if (!scene.value || !sceneNameForm.value.trim()) return;
  savingName.value = true;
  try {
    const updated = await api.patch<{ name: string }>(`/scenes/${scene.value.id}`, { name: sceneNameForm.value.trim() });
    scene.value.name = updated.name;
    const inList = campaignScenes.value.find((s) => s.id === scene.value!.id);
    if (inList) inList.name = updated.name;
  } finally {
    savingName.value = false;
  }
}

function redrawScene() {
  if (!scene.value) return;
  sizeMapToPlaySpace();
  drawGrid();
  drawFog();
  for (const token of scene.value.tokens) renderToken(token);
}

// Live preview: redraw with the form's in-progress values before saving,
// so a GM can see the grid line up (or not) as they type.
function previewGrid() {
  if (!scene.value) return;
  Object.assign(scene.value, gridForm.value);
  redrawScene();
}

async function saveGrid() {
  if (!scene.value) return;
  gridSaving.value = true;
  try {
    await api.patch(`/scenes/${scene.value.id}/grid`, gridForm.value);
    gridSnapshot = { ...gridForm.value };
  } finally {
    gridSaving.value = false;
  }
}

// Closing without saving should discard whatever the live preview applied,
// not leave the canvas showing unsaved values until the next reload.
function closeSceneSettings() {
  if (scene.value && gridSnapshot) {
    Object.assign(scene.value, gridSnapshot);
    redrawScene();
  }
  showSceneSettings.value = false;
}

// Visual grid alignment: an on-canvas box (DOM overlay, not Pixi) the GM
// drags onto a known grid square on the map and resizes to match it, live-
// updating gridForm the same way the Scene Settings number inputs do.
const aligning = ref(false);
const alignBox = ref({ x: 0, y: 0, w: 0, h: 0 });
let alignRaf = 0;
let alignDragMode: "move" | "resize" | null = null;
let alignDragStart = { mouseX: 0, mouseY: 0, offsetX: 0, offsetY: 0, size: 0 };

function recomputeAlignBox() {
  if (!viewport) return;
  const scale = viewport.scale.x;
  alignBox.value = {
    x: viewport.x + gridForm.value.gridOffsetX * scale,
    y: viewport.y + gridForm.value.gridOffsetY * scale,
    w: gridForm.value.gridSize * scale,
    h: gridForm.value.gridSize * scale,
  };
}

function startAlign() {
  if (!scene.value || !viewport || !app) return;
  showSceneSettings.value = false;
  // Start the box centred in the visible canvas rather than at the grid's
  // raw (0,0) origin - that corner sits directly under the floating map
  // toolbar, which would otherwise hide the box the GM is meant to drag.
  const scale = viewport.scale.x;
  const centerWorldX = (app.screen.width / 2 - viewport.x) / scale;
  const centerWorldY = (app.screen.height / 2 - viewport.y) / scale;
  gridForm.value.gridOffsetX = Math.round(centerWorldX - gridForm.value.gridSize / 2);
  gridForm.value.gridOffsetY = Math.round(centerWorldY - gridForm.value.gridSize / 2);
  previewGrid();
  aligning.value = true;
  const tick = () => {
    recomputeAlignBox();
    if (aligning.value) alignRaf = requestAnimationFrame(tick);
  };
  tick();
}

function stopAlign(save: boolean) {
  aligning.value = false;
  cancelAnimationFrame(alignRaf);
  if (save) {
    void saveGrid();
  } else if (gridSnapshot) {
    gridForm.value = { ...gridSnapshot };
    previewGrid();
  }
}

function onAlignDragMove(e: MouseEvent) {
  if (!alignDragMode || !viewport) return;
  const scale = viewport.scale.x;
  const dx = (e.clientX - alignDragStart.mouseX) / scale;
  const dy = (e.clientY - alignDragStart.mouseY) / scale;
  if (alignDragMode === "move") {
    gridForm.value.gridOffsetX = Math.round(alignDragStart.offsetX + dx);
    gridForm.value.gridOffsetY = Math.round(alignDragStart.offsetY + dy);
  } else {
    const newSize = Math.round(alignDragStart.size + (dx + dy) / 2);
    gridForm.value.gridSize = Math.max(10, Math.min(500, newSize));
  }
  previewGrid();
}
function onAlignDragUp() {
  alignDragMode = null;
  window.removeEventListener("pointermove", onAlignDragMove);
  window.removeEventListener("pointerup", onAlignDragUp);
}
function onAlignBoxMouseDown(e: MouseEvent) {
  e.preventDefault();
  alignDragMode = "move";
  alignDragStart = { mouseX: e.clientX, mouseY: e.clientY, offsetX: gridForm.value.gridOffsetX, offsetY: gridForm.value.gridOffsetY, size: gridForm.value.gridSize };
  window.addEventListener("pointermove", onAlignDragMove);
  window.addEventListener("pointerup", onAlignDragUp);
}
function onAlignHandleMouseDown(e: MouseEvent) {
  e.preventDefault();
  e.stopPropagation();
  alignDragMode = "resize";
  alignDragStart = { mouseX: e.clientX, mouseY: e.clientY, offsetX: gridForm.value.gridOffsetX, offsetY: gridForm.value.gridOffsetY, size: gridForm.value.gridSize };
  window.addEventListener("pointermove", onAlignDragMove);
  window.addEventListener("pointerup", onAlignDragUp);
}

const selectedTokenId = ref<string | null>(null);
function characterForToken(token: Token): CharacterSheet | null {
  return partyCharacters.value.find((c) => c.id === token.characterId) ?? null;
}
const selectedToken = computed(() => scene.value?.tokens.find((t) => t.id === selectedTokenId.value) ?? null);
const selectedTokenCharacter = computed(() => (selectedToken.value ? characterForToken(selectedToken.value) : null));

// --- Attacks: a character's sheet attacks, or a monster's stat block ---
// Normalised so the Actions panel, the Attack quick action's range overlay
// and the combat:attack message all read the same shape. `reachFeet` is
// null for a purely ranged attack; `range` is normal/long range in feet.
type AttackOption = {
  key: string;
  kind: "weapon" | "monster-action";
  name: string;
  attackBonus: number;
  damage: string;
  reachFeet: number | null;
  range: { normal: number; long: number } | null;
};

function parseRangeText(text: string | null | undefined): { normal: number; long: number } | null {
  const m = /(\d+)\s*\/\s*(\d+)/.exec(text ?? "");
  return m ? { normal: Number(m[1]), long: Number(m[2]) } : null;
}

function monsterForToken(token: Token | null | undefined): CompendiumEntry | null {
  if (!token?.monsterId) return null;
  return monsterCompendium.value.find((m) => m.id === token.monsterId) ?? null;
}

type StatBlockAction = { name: string; text: string };
// Same parse the server does for a 2024 stat block attack line:
// "Melee Attack Roll: +4, reach 5 ft. 5 (1d6 + 2) Slashing damage."
function monsterAttackOptions(monster: CompendiumEntry): AttackOption[] {
  const data = monster.data as { actions?: StatBlockAction[]; bonusActions?: StatBlockAction[] };
  const options: AttackOption[] = [];
  for (const action of [...(data.actions ?? []), ...(data.bonusActions ?? [])]) {
    if (typeof action?.text !== "string") continue;
    const head = /(Melee or Ranged|Melee|Ranged) Attack Roll:\s*([+\-\u2212]\s*\d+)/i.exec(action.text);
    if (!head) continue;
    const kind = head[1].toLowerCase();
    const attackBonus = Number(head[2].replace(/\s/g, "").replace("\u2212", "-"));
    const reach = /reach (\d+) ft/i.exec(action.text);
    const range = parseRangeText(/range ([\d/ ]+) ft/i.exec(action.text)?.[1]);
    const damage = /\d+\s*\(([^)]+)\)\s+([A-Za-z]+)(?: or [A-Za-z]+)? damage/.exec(action.text.slice(head.index + head[0].length));
    options.push({
      key: action.name,
      kind: "monster-action",
      name: action.name,
      attackBonus,
      damage: damage ? `${damage[1]} ${damage[2].toLowerCase()}` : "",
      reachFeet: kind === "ranged" ? null : reach ? Number(reach[1]) : 5,
      range,
    });
  }
  return options;
}

function attackOptionsFor(token: Token | null | undefined): AttackOption[] {
  if (!token) return [];
  const character = characterForToken(token);
  if (character) {
    return character.computed.attacks.map((attack) => {
      const range = parseRangeText(attack.range);
      const ranged = attack.properties.includes("ammunition") || (range !== null && !attack.properties.includes("thrown"));
      return {
        key: attack.inventoryItemId ?? UNARMED_STRIKE_WEAPON_ID,
        kind: "weapon",
        name: attack.name,
        attackBonus: attack.attackBonus,
        damage: `${attack.damage}${attack.damageType ? ` ${attack.damageType}` : ""}`,
        reachFeet: ranged ? null : attack.properties.includes("reach") ? 10 : 5,
        range,
      } satisfies AttackOption;
    });
  }
  const monster = monsterForToken(token);
  return monster ? monsterAttackOptions(monster) : [];
}

const selectedTokenMonster = computed(() => monsterForToken(selectedToken.value));
const selectedTokenAttacks = computed(() => attackOptionsFor(selectedToken.value));
const selectedAttack = computed(() => selectedTokenAttacks.value.find((option) => option.key === attackChoice.value) ?? null);
// Default to the first listed attack (the sheet lists equipped weapons
// before Unarmed Strike) whenever the selected token or its options change.
watch(
  () => [selectedToken.value?.id, selectedTokenAttacks.value.map((option) => option.key).join("|")],
  () => {
    if (!selectedTokenAttacks.value.some((option) => option.key === attackChoice.value)) {
      attackChoice.value = selectedTokenAttacks.value[0]?.key ?? null;
    }
  },
  { immediate: true },
);
// Confirming an Attack with no attack chosen sets this exact message - clear
// it once one is picked so it doesn't linger as a stale blocker.
watch(attackChoice, (key) => {
  if (key && pendingActionError.value === NO_ATTACK_CHOSEN) pendingActionError.value = null;
});
const NO_ATTACK_CHOSEN = "Choose an attack in the Actions panel first.";

function attackReachFeet(option: AttackOption | null): number {
  if (!option) return 5;
  return Math.max(option.reachFeet ?? 0, option.range?.long ?? 0) || 5;
}

// Distance in feet between two tokens, edge to edge, the same way the
// server measures attack range (rules/dnd/combat.ts tokenDistanceFeet).
function tokenDistanceFeet(a: Token, b: Token): number {
  const feetPerCell = scene.value?.feetPerCell ?? 5;
  const gapX = Math.max(0, Math.max(a.x, b.x) - Math.min(a.x + a.size, b.x + b.size));
  const gapY = Math.max(0, Math.max(a.y, b.y) - Math.min(a.y + a.size, b.y + b.size));
  return (Math.max(Math.ceil(gapX), Math.ceil(gapY)) + 1) * feetPerCell;
}

function formatBonus(n: number): string {
  return `${n >= 0 ? "+" : ""}${n}`;
}
function abilityModifier(score: number): number {
  return Math.floor((score - 10) / 2);
}
function skillLabel(skill: string): string {
  return skill.split("-").map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join(" ");
}
function abilityLabel(ability: AbilityName): string {
  return ability.charAt(0).toUpperCase() + ability.slice(1);
}
function classSummary(character: CharacterSheet): string {
  return character.classLevels.map((cl) => `${skillLabel(cl.classId.split(".").pop() ?? cl.classId)} ${cl.levels}`).join(" / ") || `Level ${character.computed.level}`;
}
function monsterSummary(monster: CompendiumEntry): string {
  const data = monster.data as { size?: string; creatureType?: string; challengeRating?: string };
  return `${data.size ?? ""} ${data.creatureType ?? "creature"} · CR ${data.challengeRating ?? "—"}`.trim();
}

// HP for any token: a character token reads its sheet, a monster token its
// own currentHp/maxHp. null when the token tracks no HP at all (a prop).
function tokenHp(token: Token): { current: number; max: number; temp: number } | null {
  const character = characterForToken(token);
  if (character) return { current: character.currentHp, max: character.maxHp, temp: character.temporaryHp };
  if (token.maxHp !== null) return { current: token.currentHp ?? token.maxHp, max: token.maxHp, temp: 0 };
  return null;
}
function tokenArmorClass(token: Token): number | null {
  const character = characterForToken(token);
  if (character) return character.computed.armorClass;
  return token.armorClass;
}

const ownedCharacterTokens = computed(() =>
  (scene.value?.tokens ?? []).filter((token) => !!token.characterId && token.ownerUserId === auth.user?.id),
);
const activeCombatantTokenId = computed(() =>
  combat.value?.participants[combat.value.turnIndex]?.tokenId ?? null,
);
const controlledToken = computed(() => {
  const selected = selectedToken.value;
  if (selected && ownedCharacterTokens.value.some((token) => token.id === selected.id)) return selected;
  return ownedCharacterTokens.value.find((token) => token.id === activeCombatantTokenId.value) ?? ownedCharacterTokens.value[0] ?? null;
});
const isMyTurn = computed(() =>
  !combat.value || ownedCharacterTokens.value.some((token) => token.id === activeCombatantTokenId.value),
);
const canAct = computed(() => (scene.value?.role === "gm" || isMyTurn.value) && selectedTokenCharacter.value?.lifecycleStatus !== "dead");
const canReact = computed(() => !!combat.value && reactionAvailable.value);

// The character the right-side inventory panel and bottom status widget
// show: whichever token is currently selected, falling back to the
// logged-in player's own character so the panel isn't just blank before
// anything's been clicked. GMs with no character of their own see the
// panel's empty state until they select a token.

const activeCharacter = computed(
  () =>
    selectedTokenCharacter.value ??
    partyCharacters.value.find((c) => c.ownerUserId === auth.user?.id) ??
    (scene.value?.role === "gm" ? partyCharacters.value[0] ?? null : null),
);
function hpStatus(character: CharacterSheet): { text: string; klass: string } {
  if (character.computed.isDead || character.lifecycleStatus === "dead") return { text: "Dead", klass: "status-critical" };
  if (character.currentHp <= 0) return { text: character.computed.isStable ? "Stable" : "Dying", klass: "status-critical" };
  const fraction = character.maxHp > 0 ? character.currentHp / character.maxHp : 0;
  if (fraction <= 0.5) return { text: "Bloodied", klass: "status-critical" };
  if (fraction < 1) return { text: "Hurt", klass: "status-wounded" };
  return { text: "Healthy", klass: "status-healthy" };
}
function initials(name: string): string {
  const words = name.split(/\s+/).filter(Boolean);
  if (words.length >= 2) return (words[0][0] + words[1][0]).toUpperCase();
  return name.slice(0, 2).toUpperCase();
}

// 5e turn economy: one Action, one Bonus Action, one Reaction and movement
// up to your Speed. This state mirrors the current turn for immediate
// feedback; ownership, turn order, range and line of effect are still
// checked authoritatively by the server.
type EconomySlot = "action" | "bonus" | "movement" | "free";
const actionAvailable = ref(true);
const bonusActionAvailable = ref(true);
const reactionAvailable = ref(true);
const movementUsedFeet = ref(0);
function resetActionEconomy() {
  actionAvailable.value = true;
  bonusActionAvailable.value = true;
  reactionAvailable.value = true;
  movementUsedFeet.value = 0;
}
// Walking speed in feet: the character sheet's, a monster's stat block
// walk speed, or 30 ft. for anything else.
function tokenSpeedFeet(token: Token | null | undefined): number {
  if (!token) return 30;
  const character = characterForToken(token);
  if (character) return character.computed.speed;
  const speed = (monsterForToken(token)?.data as { speed?: unknown } | undefined)?.speed;
  if (typeof speed === "number") return speed;
  if (speed && typeof speed === "object" && typeof (speed as { walk?: unknown }).walk === "number") return (speed as { walk: number }).walk;
  return 30;
}
const economyActor = computed(() => {
  const actorId = pendingAction.value?.actorTokenId ?? selectedToken.value?.id ?? controlledToken.value?.id;
  return scene.value?.tokens.find((token) => token.id === actorId) ?? null;
});
// Outside combat there is no turn economy: every Move may go up to your
// Speed again, and Actions/Bonus Actions are never used up.
const movementRemainingFeet = computed(() => combat.value ? Math.max(0, tokenSpeedFeet(economyActor.value) - movementUsedFeet.value) : tokenSpeedFeet(economyActor.value));
watch(() => [combat.value?.round, combat.value?.turnIndex], resetActionEconomy);
watch(() => activeCharacter.value?.id, resetActionEconomy);

type QuickAction = { label: string; economy: EconomySlot; note?: string; icon: string; detail: string };
const QUICK_ACTIONS: QuickAction[] = [
  { label: "Move", economy: "movement", note: "Up to Speed", icon: "➶", detail: "Move up to your Speed. Leaving an enemy's reach can provoke an Opportunity Attack." },
  { label: "Attack", economy: "action", note: "Action", icon: "⚔", detail: "Attack with the weapon or stat block action chosen in the Actions panel: d20 + attack bonus against the target's AC." },
  { label: "Interact", economy: "free", note: "Object", icon: "♙", detail: "Pick up a nearby item - your one free object interaction this turn." },
  { label: "Spell", economy: "action", note: "From sheet", icon: "✹", detail: "Cast a prepared spell. Track slots and effects on the character sheet." },
  { label: "Inventory", economy: "free", note: "Open", icon: "▤", detail: "View carried and equipped items." },
];
const displayedQuickActions = computed(() => scene.value?.role === "gm" ? QUICK_ACTIONS.filter((action) => !["Spell", "Inventory"].includes(action.label)) : QUICK_ACTIONS);
const selectedQuickAction = ref<QuickAction | null>(null);
type PendingAction = {
  action: QuickAction;
  actorTokenId: string;
  stage: "choose-position" | "choose-target" | "choose-object" | "choose-spell" | "confirm";
  destination?: { x: number; y: number; distance: number };
  targetTokenId?: string;
  droppedItemId?: string;
};
const pendingAction = ref<PendingAction | null>(null);
const pendingActionError = ref<string | null>(null);

function actionActor(): Token | null {
  if (scene.value?.role !== "gm" && combat.value) {
    return ownedCharacterTokens.value.find((token) => token.id === activeCombatantTokenId.value) ?? null;
  }
  const selected = selectedToken.value;
  if (selected && canMove(selected)) return selected;
  return controlledToken.value;
}

function cancelPendingAction() {
  pendingAction.value = null;
  pendingActionError.value = null;
  actionLayer?.clear();
  for (const token of scene.value?.tokens ?? []) renderToken(token);
}

function actionInstruction(action: PendingAction): string {
  if (action.stage === "choose-position") return "Choose a destination";
  if (action.stage === "choose-target") return "Choose a target on the map";
  if (action.stage === "choose-object") return "Choose a nearby object";
  if (action.stage === "choose-spell") return "Choose a spell";
  if (action.targetTokenId) return `Target: ${tokenName(action.targetTokenId)} · Confirm action`;
  if (action.destination) return `${action.destination.distance} ft · Confirm movement`;
  if (action.droppedItemId) return "Pick up this item";
  return "Confirm action";
}
function economyLabel(economy: EconomySlot): string {
  return economy === "bonus" ? "Bonus Action" : economy === "action" ? "Action" : economy === "movement" ? "Movement" : "Free";
}
function canAffordAction(action: QuickAction): boolean {
  if (action.economy === "free" || !combat.value) return true;
  if (action.economy === "action") return actionAvailable.value;
  if (action.economy === "bonus") return bonusActionAvailable.value;
  return movementRemainingFeet.value >= (scene.value?.feetPerCell ?? 5);
}
function spendAction(action: QuickAction, movedFeet = 0) {
  if (!combat.value) return;
  if (action.economy === "action") actionAvailable.value = false;
  else if (action.economy === "bonus") bonusActionAvailable.value = false;
  else if (action.economy === "movement") movementUsedFeet.value += movedFeet;
}
function useQuickAction(action: QuickAction) {
  selectedQuickAction.value = action;
  if (action.label === "Inventory") {
    showInventoryBag.value = !showInventoryBag.value;
    return;
  }
  if (!canAct.value) {
    pendingActionError.value = "Wait for your turn.";
    return;
  }
  if (!canAffordAction(action)) return;
  const actor = actionActor();
  if (!actor) {
    pendingActionError.value = "Select a character token you control first.";
    return;
  }
  selectedTokenId.value = actor.id;
  targetedTokenId.value = null;
  const stage: PendingAction["stage"] =
    action.label === "Move" ? "choose-position" :
    action.label === "Attack" ? "choose-target" :
    action.label === "Interact" ? "choose-object" : "choose-spell";
  pendingAction.value = { action, actorTokenId: actor.id, stage };
  pendingActionError.value = null;
  drawActionOverlay();
}

// Whose turn the map HUD announces: the real active combat participant when
// a combat encounter is running, falling back to the locally-active
// character so the bar isn't blank outside combat.
const currentTurnName = computed(() => {
  if (combat.value) {
    const participant = combat.value.participants[combat.value.turnIndex];
    if (participant) return tokenName(participant.tokenId);
  }
  return activeCharacter.value?.name ?? "—";
});

function tokenName(tokenId: string): string {
  return scene.value?.tokens.find((t) => t.id === tokenId)?.name ?? "Unknown";
}

// Spiral outward from a starting cell until an unoccupied one is found, so
// several tokens added in a row (e.g. from the Token Browser) don't all
// land stacked on the exact same square.
function findEmptyCell(startGx: number, startGy: number): { x: number; y: number } {
  const occupied = new Set((scene.value?.tokens ?? []).map((t) => `${Math.round(t.x)},${Math.round(t.y)}`));
  if (!occupied.has(`${startGx},${startGy}`)) return { x: startGx, y: startGy };
  for (let r = 1; r <= 20; r++) {
    for (let dx = -r; dx <= r; dx++) {
      for (let dy = -r; dy <= r; dy++) {
        if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
        const gx = startGx + dx;
        const gy = startGy + dy;
        if (!occupied.has(`${gx},${gy}`)) return { x: gx, y: gy };
      }
    }
  }
  return { x: startGx, y: startGy };
}

function screenCenterWorld(): { x: number; y: number } {
  if (!viewport || !app) return { x: 0, y: 0 };
  return { x: (app.screen.width / 2 - viewport.x) / viewport.scale.x, y: (app.screen.height / 2 - viewport.y) / viewport.scale.y };
}

function worldToGridCell(worldX: number, worldY: number): { x: number; y: number } {
  const s = scene.value!;
  return { x: Math.round((worldX - s.gridOffsetX - s.gridSize / 2) / s.gridSize), y: Math.round((worldY - s.gridOffsetY - s.gridSize / 2) / s.gridSize) };
}

async function placeTokenFromBrowser(payload: TokenBrowserPayload, worldPos?: { x: number; y: number }) {
  if (!scene.value) return;
  const target = worldPos ? worldToGridCell(worldPos.x, worldPos.y) : worldToGridCell(screenCenterWorld().x, screenCenterWorld().y);
  const free = findEmptyCell(target.x, target.y);
  const created = await api.post<Token>(`/scenes/${scene.value.id}/tokens`, {
    name: payload.name,
    characterId: payload.characterId ?? null,
    ownerUserId: payload.ownerUserId ?? null,
    image: payload.image ?? null,
    // Left out for monsters so the server sizes the token from the stat
    // block (and fills in its HP and AC from monsterId).
    ...(payload.size !== undefined ? { size: payload.size } : {}),
    monsterId: payload.monsterId ?? null,
    gmOnly: false,
    x: free.x,
    y: free.y,
    // A token with no visionRadius never reveals fog around itself (see
    // revealFromToken) - fine for a monster/prop token, but a player's own
    // token defaulting to null left their whole screen fogged solid black,
    // hiding even their own token (fog draws above the token layer for a
    // real player). Monster/NPC payloads always carry characterId: null,
    // so this only affects tokens actually linked to a player character.
    visionRadius: payload.characterId ? 6 : null,
  });
  scene.value = await api.get(`/scenes/${scene.value.id}`);
  for (const token of scene.value!.tokens) renderToken(token);
  // Spawn Token is a momentary action, not a standing mode: land back in
  // Select with the just-placed token already selected (and the GM
  // Inspector following it) instead of leaving the GM to hunt for what they
  // just made. Drag-and-drop placement (worldPos set) is the one exception -
  // the browser panel stays open there since a drag started FROM that open
  // panel implies the GM is mid multi-placement, so only the button-driven
  // "+" path (no worldPos) closes it.
  mode.value = "select";
  selectedTokenId.value = created.id;
  if (!worldPos) showTokenBrowser.value = false;
}

async function placeMapAssetFromDrawer(payload: AssetBrowserPayload, worldPos?: { x: number; y: number }) {
  if (!scene.value) return;
  const target = worldPos ? worldToGridCell(worldPos.x, worldPos.y) : worldToGridCell(screenCenterWorld().x, screenCenterWorld().y);
  const created = await api.post<SceneMapAsset>(`/scenes/${scene.value.id}/map-assets`, {
    assetFileId: payload.assetFileId,
    x: target.x,
    y: target.y,
  });
  if (!mapAssets.value.some((a) => a.id === created.id)) mapAssets.value.push(created);
  renderMapAsset(created);
  // Same convention as placeTokenFromBrowser: land in Select with the new
  // prop already selected; a drag-placed one leaves the drawer open since
  // that implies the GM is placing several in a row.
  mode.value = "select";
  selectedMapAssetId.value = created.id;
  selectedTokenId.value = null;
  if (!worldPos) showAssetsDrawer.value = false;
}

function onCanvasDrop(event: DragEvent) {
  const tokenRaw = event.dataTransfer?.getData("application/x-crooked-moon-token");
  const mapAssetRaw = event.dataTransfer?.getData("application/x-crooked-moon-map-asset");
  if (mapAssetRaw && viewport && canvasContainer.value) {
    const payload = JSON.parse(mapAssetRaw) as AssetBrowserPayload;
    const rect = canvasContainer.value.getBoundingClientRect();
    const worldX = (event.clientX - rect.left - viewport.x) / viewport.scale.x;
    const worldY = (event.clientY - rect.top - viewport.y) / viewport.scale.y;
    void placeMapAssetFromDrawer(payload, { x: worldX, y: worldY });
    return;
  }
  const raw = tokenRaw;
  if (!raw || !viewport || !canvasContainer.value) return;
  const payload = JSON.parse(raw) as TokenBrowserPayload;
  const rect = canvasContainer.value.getBoundingClientRect();
  const worldX = (event.clientX - rect.left - viewport.x) / viewport.scale.x;
  const worldY = (event.clientY - rect.top - viewport.y) / viewport.scale.y;
  void placeTokenFromBrowser(payload, { x: worldX, y: worldY });
}

// Floating per-token toolbar: screen position tracked via a small rAF loop
// (like the align-box overlay) rather than recomputed on every possible
// trigger (drag/pan/zoom), since any of those can move the token on screen.
const tokenToolbarScreen = ref({ x: 0, y: 0 });
let tokenToolbarRaf = 0;
const renamingToken = ref(false);
const renameDraft = ref("");
const showConditionsPopover = ref(false);
const newConditionName = ref("");
const showAddToCombat = ref(false);
// null = let the server roll 1d20 + the token's real initiative bonus
// (see rollInitiativeFor), same as Start Combat - only set when the GM
// types an explicit override.
const addToCombatInitiative = ref<number | null>(null);
const addToCombatBonus = ref(0);

function recomputeTokenToolbarPosition() {
  if (!viewport || !selectedTokenId.value) return;
  const container = tokenSprites.get(selectedTokenId.value);
  const token = scene.value?.tokens.find((t) => t.id === selectedTokenId.value);
  if (!container || !token || !scene.value) return;
  const radius = (scene.value.gridSize / 2) * token.size * 0.85;
  tokenToolbarScreen.value = {
    x: viewport.x + container.x * viewport.scale.x,
    y: viewport.y + (container.y - radius) * viewport.scale.x - 14,
  };
}

watch(selectedTokenId, (id) => {
  cancelAnimationFrame(tokenToolbarRaf);
  renamingToken.value = false;
  showConditionsPopover.value = false;
  showAddToCombat.value = false;
  if (!id) return;
  const tick = () => {
    recomputeTokenToolbarPosition();
    if (selectedTokenId.value) tokenToolbarRaf = requestAnimationFrame(tick);
  };
  tick();
});

// Keeps each map asset sprite's own "selectionRing" child in sync with
// group selection - renderMapAsset only re-runs on data changes, not
// selection changes, so this is what actually shows/hides the ring the
// moment a shift-click adds or removes an asset from the group.
watch(groupSelectedMapAssetIds, (ids) => {
  if (!scene.value) return;
  const gridSize = scene.value.gridSize;
  for (const [id, container] of mapAssetSprites) {
    const ring = container.getChildByLabel("selectionRing") as Graphics | undefined;
    if (!ring) continue;
    const selected = ids.has(id);
    ring.visible = selected;
    if (selected) ring.clear().rect(-gridSize / 2 - 3, -gridSize / 2 - 3, gridSize + 6, gridSize + 6).stroke({ width: 2, color: 0xd8a13c, alpha: 0.9 });
  }
});

// Character mutations return the full recomputed sheet - merge it into
// partyCharacters so every view reading from there (the inventory panel,
// the map HUD, token HP bars) picks up the change immediately.
function onCharacterUpdated(updated: CharacterSheet) {
  const index = partyCharacters.value.findIndex((c) => c.id === updated.id);
  if (index >= 0) partyCharacters.value[index] = updated;
}

// The full character sheet opens over the board instead of navigating away,
// so a player can edit it (HP, conditions, coins, spell slots...) and roll
// from it mid-game. Edits reach the table through the server's
// character:updated broadcast; rolls go out as check:roll like the Checks
// panel's, so everyone sees them in the log and the dice overlay.
const sheetCharacterId = ref<string | null>(null);
const sheetNotice = ref<{ kind: "roll" | "error"; text: string } | null>(null);
function openCharacterSheet(characterId: string) {
  sheetNotice.value = null;
  sheetCharacterId.value = characterId;
}
function closeCharacterSheet() {
  sheetCharacterId.value = null;
  sheetNotice.value = null;
}
// What the bottom-left name panel opens: for a player, the character shown
// there if it's theirs, otherwise their own; for the GM, the selected
// token's character.
const bottomBarSheetId = computed<string | null>(() => {
  if (scene.value?.role === "gm") return selectedToken.value?.characterId ?? null;
  const active = activeCharacter.value;
  if (active && active.ownerUserId === auth.user?.id) return active.id;
  return partyCharacters.value.find((c) => c.ownerUserId === auth.user?.id)?.id ?? null;
});
function onSheetUpdated(updated: CharacterSheet) {
  onCharacterUpdated(updated);
  for (const token of scene.value?.tokens.filter((t) => t.characterId === updated.id) ?? []) renderToken(token);
}
function rollFromSheet(roll: { label: string; ability: AbilityName; skill?: SkillName; savingThrow: boolean }) {
  const characterId = sheetCharacterId.value;
  if (!characterId) return;
  const candidates = scene.value?.tokens.filter((t) => t.characterId === characterId) ?? [];
  const token = candidates.find((t) => t.ownerUserId === auth.user?.id) ?? candidates[0];
  if (!token) {
    sheetNotice.value = { kind: "error", text: "This character has no token on this map. Place one to roll from the sheet." };
    return;
  }
  if (connectionStatus.value !== "open") {
    sheetNotice.value = { kind: "error", text: "Not connected to the table right now, so the roll wasn't sent. Try again in a moment." };
    return;
  }
  sheetNotice.value = { kind: "roll", text: `Rolling ${roll.label}…` };
  socket?.send({
    type: "check:roll",
    tokenId: token.id,
    label: roll.label,
    ability: roll.ability,
    ...(roll.skill ? { skill: roll.skill } : {}),
    savingThrow: roll.savingThrow,
    mode: actionRollMode.value,
  });
}

async function toggleTokenVisibility(token: Token) {
  const updated = await api.patch<Token>(`/tokens/${token.id}`, { gmOnly: !token.gmOnly });
  Object.assign(token, updated);
  renderToken(token);
}

function startRenameToken(token: Token) {
  renamingToken.value = true;
  renameDraft.value = token.name;
}
async function confirmRenameToken(token: Token) {
  if (!renameDraft.value.trim()) return;
  const updated = await api.patch<Token>(`/tokens/${token.id}`, { name: renameDraft.value.trim() });
  Object.assign(token, updated);
  renderToken(token);
  renamingToken.value = false;
}

function toggleTarget(token: Token) {
  targetedTokenId.value = targetedTokenId.value === token.id ? null : token.id;
  renderToken(token);
}

async function duplicateToken(token: Token) {
  if (!scene.value) return;
  const free = findEmptyCell(Math.round(token.x) + 1, Math.round(token.y));
  await api.post(`/scenes/${scene.value.id}/tokens`, {
    name: token.name,
    characterId: token.characterId,
    ownerUserId: token.ownerUserId,
    image: token.image,
    size: token.size,
    gmOnly: token.gmOnly,
    visionRadius: token.visionRadius,
    // A duplicated monster starts at full HP with the same AC.
    monsterId: token.monsterId,
    maxHp: token.maxHp,
    armorClass: token.armorClass,
    x: free.x,
    y: free.y,
  });
  scene.value = await api.get(`/scenes/${scene.value.id}`);
  for (const t of scene.value!.tokens) renderToken(t);
}

async function deleteToken(token: Token) {
  await api.delete(`/tokens/${token.id}`);
  if (scene.value) scene.value.tokens = scene.value.tokens.filter((t) => t.id !== token.id);
  removeTokenSprite(token.id);
  if (selectedTokenId.value === token.id) selectedTokenId.value = null;
}

async function duplicateMapAsset(mapAsset: SceneMapAsset) {
  if (!scene.value) return;
  const created = await api.post<SceneMapAsset>(`/scenes/${scene.value.id}/map-assets`, {
    assetFileId: mapAsset.assetFileId,
    x: mapAsset.x + 1,
    y: mapAsset.y,
    scaleX: mapAsset.scaleX,
    scaleY: mapAsset.scaleY,
    rotation: mapAsset.rotation,
    flipH: mapAsset.flipH,
    flipV: mapAsset.flipV,
    layer: mapAsset.layer,
    zIndex: mapAsset.zIndex + 1,
  });
  if (!mapAssets.value.some((a) => a.id === created.id)) mapAssets.value.push(created);
  renderMapAsset(created);
  selectedMapAssetId.value = created.id;
}

async function deleteMapAsset(mapAsset: SceneMapAsset) {
  if (mapAsset.locked) return;
  await api.delete(`/scenes/map-assets/${mapAsset.id}`);
  mapAssets.value = mapAssets.value.filter((a) => a.id !== mapAsset.id);
  removeMapAssetSprite(mapAsset.id);
  deselectMapAsset(mapAsset.id);
}

// Deletes every currently group-selected asset (skipping any that are
// locked, same as a single delete would refuse). Independent per asset -
// one failing (e.g. already deleted by someone else) doesn't block the
// rest, matching commitAssetGesture's group-move error handling above.
async function deleteSelectedMapAssets() {
  const ids = [...groupSelectedMapAssetIds.value];
  for (const id of ids) {
    const asset = mapAssets.value.find((a) => a.id === id);
    if (!asset || asset.locked) continue;
    try {
      await deleteMapAsset(asset);
    } catch {
      // leave it selected/in place - the GM can retry or investigate
    }
  }
}

const assetAspectLocked = ref(true);
const assetTransformReadout = ref("");
type AssetHandle = "nw" | "n" | "ne" | "e" | "se" | "s" | "sw" | "w";
type AssetTransformSnapshot = Pick<SceneMapAsset, "x" | "y" | "scaleX" | "scaleY" | "rotation">;
let assetGesture: null | {
  kind: "move" | "resize" | "rotate";
  assetId: string;
  handle?: AssetHandle;
  start: AssetTransformSnapshot;
  pointerX: number;
  pointerY: number;
  startAngle: number;
  baseWidth: number;
  baseHeight: number;
  // Move-only, and only when the dragged asset is part of a >1-member
  // group selection: every OTHER selected asset's starting x/y, so the
  // same delta the primary asset moves by can be applied to the whole
  // group - see the pointermove "move" branch and commit/restoreAssetGesture.
  groupStarts?: Map<string, { x: number; y: number }>;
} = null;

function assetPixelCenter(asset: SceneMapAsset) {
  const p = cellToPixel(asset.x, asset.y);
  return { x: p.x + scene.value!.gridSize / 2, y: p.y + scene.value!.gridSize / 2 };
}

function assetGridPosition(pixelX: number, pixelY: number, snap = scene.value!.snapToGrid) {
  const s = scene.value!;
  const rawX = (pixelX - s.gridOffsetX - s.gridSize / 2) / s.gridSize;
  const rawY = (pixelY - s.gridOffsetY - s.gridSize / 2) / s.gridSize;
  return snap ? { x: Math.round(rawX), y: Math.round(rawY) } : { x: Math.round(rawX * 1000) / 1000, y: Math.round(rawY * 1000) / 1000 };
}

function assetBaseSize(asset: SceneMapAsset) {
  const sprite = mapAssetSprites.get(asset.id)?.getChildByLabel("sprite") as Sprite | undefined;
  const texture = sprite?.texture;
  const max = Math.max(texture?.width || 1, texture?.height || 1);
  return { width: scene.value!.gridSize * (texture?.width || 1) / max, height: scene.value!.gridSize * (texture?.height || 1) / max };
}

async function patchMapAsset(asset: SceneMapAsset, patch: Partial<Pick<SceneMapAsset, "x" | "y" | "scaleX" | "scaleY" | "rotation" | "flipH" | "flipV" | "locked" | "layer" | "zIndex">>) {
  const updated = await api.patch<SceneMapAsset>(`/scenes/map-assets/${asset.id}`, patch);
  Object.assign(asset, updated);
  renderMapAsset(asset);
}

function assetDimensionFeet(asset: SceneMapAsset, axis: "x" | "y") {
  if (!scene.value) return 0;
  const base = assetBaseSize(asset);
  return (axis === "x" ? base.width * asset.scaleX : base.height * asset.scaleY) / scene.value.gridSize * scene.value.feetPerCell;
}

function inspectorNumber(event: Event) {
  return Number((event.target as HTMLInputElement).value);
}

function updateAssetDimension(asset: SceneMapAsset, axis: "x" | "y", event: Event) {
  if (!scene.value || asset.locked) return;
  const feet = inspectorNumber(event);
  if (!Number.isFinite(feet) || feet <= 0) return;
  const base = assetBaseSize(asset);
  const pixels = feet / scene.value.feetPerCell * scene.value.gridSize;
  const patch: { scaleX?: number; scaleY?: number } = axis === "x" ? { scaleX: pixels / base.width } : { scaleY: pixels / base.height };
  if (assetAspectLocked.value) {
    const ratio = asset.scaleX / asset.scaleY;
    if (axis === "x") patch.scaleY = patch.scaleX! / ratio;
    else patch.scaleX = patch.scaleY! * ratio;
  }
  void patchMapAsset(asset, patch);
}

function beginAssetGesture(kind: "move" | "resize" | "rotate", asset: SceneMapAsset, event: any, handle?: AssetHandle) {
  if (!viewport || asset.locked || scene.value?.role !== "gm" || mode.value !== "select") return;
  const p = event.getLocalPosition(viewport);
  const center = assetPixelCenter(asset);
  const base = assetBaseSize(asset);
  const group = groupSelectedMapAssetIds.value;
  let groupStarts: Map<string, { x: number; y: number }> | undefined;
  if (kind === "move" && group.size > 1 && group.has(asset.id)) {
    groupStarts = new Map();
    for (const id of group) {
      if (id === asset.id) continue;
      const other = mapAssets.value.find((a) => a.id === id);
      if (other && !other.locked) groupStarts.set(id, { x: other.x, y: other.y });
    }
  }
  assetGesture = {
    kind, assetId: asset.id, handle,
    start: { x: asset.x, y: asset.y, scaleX: asset.scaleX, scaleY: asset.scaleY, rotation: asset.rotation },
    pointerX: p.x, pointerY: p.y,
    startAngle: Math.atan2(p.y - center.y, p.x - center.x),
    baseWidth: base.width, baseHeight: base.height,
    groupStarts,
  };
  event.stopPropagation();
}

function restoreAssetGesture() {
  if (!assetGesture) return;
  const asset = mapAssets.value.find((candidate) => candidate.id === assetGesture!.assetId);
  if (asset) { Object.assign(asset, assetGesture.start); renderMapAsset(asset); }
  if (assetGesture.groupStarts) {
    for (const [otherId, otherStart] of assetGesture.groupStarts) {
      const other = mapAssets.value.find((a) => a.id === otherId);
      if (other) { other.x = otherStart.x; other.y = otherStart.y; renderMapAsset(other); }
    }
  }
  assetGesture = null;
  assetTransformReadout.value = "";
}

async function commitAssetGesture() {
  if (!assetGesture) return;
  const gesture = assetGesture;
  assetGesture = null;
  assetTransformReadout.value = "";
  const asset = mapAssets.value.find((candidate) => candidate.id === gesture.assetId);
  if (!asset) return;
  try {
    await patchMapAsset(asset, { x: asset.x, y: asset.y, scaleX: asset.scaleX, scaleY: asset.scaleY, rotation: asset.rotation });
  } catch {
    Object.assign(asset, gesture.start);
    renderMapAsset(asset);
  }
  if (gesture.groupStarts) {
    // Best-effort, independent per asset - one group member failing to
    // save (e.g. it got locked/deleted by someone else mid-drag) shouldn't
    // roll back the rest of the group's already-valid new positions.
    for (const otherId of gesture.groupStarts.keys()) {
      const other = mapAssets.value.find((a) => a.id === otherId);
      if (!other) continue;
      try {
        await patchMapAsset(other, { x: other.x, y: other.y });
      } catch {
        const start = gesture.groupStarts.get(otherId)!;
        other.x = start.x; other.y = start.y;
        renderMapAsset(other);
      }
    }
  }
}

// --- Asset placement mode: ghost preview follows the pointer, a click
// commits it, Esc/right-click/Cancel abandons it. Sticky keeps it armed for
// repeated placement (trees, rubble, candles...) instead of returning to
// Select after one. ---

function updatePlacementGhostVisual() {
  if (!placementGhost || !placement.value || !scene.value) return;
  const gridSize = scene.value.gridSize;
  const size = gridSize * placement.value.scale;
  const ring = placementGhost.getChildByLabel("ring") as Graphics;
  ring.clear().circle(0, 0, size / 2 + 4).stroke({ width: 2, color: 0xd8a13c, alpha: 0.9 });
  const sprite = placementGhost.getChildByLabel("sprite") as Sprite;
  if (placementTexture) {
    const scaleFactor = size / Math.max(placementTexture.width || 1, placementTexture.height || 1);
    sprite.scale.set(scaleFactor * (placement.value.flipH ? -1 : 1), scaleFactor * (placement.value.flipV ? -1 : 1));
  }
  placementGhost.rotation = placement.value.rotation;
}

function destroyPlacementGhost() {
  if (placementGhost) {
    placementGhost.destroy({ children: true });
    placementGhost = null;
  }
  placementTexture = null;
}

function createPlacementGhost() {
  if (!viewport || !placement.value) return;
  destroyPlacementGhost();
  const container = new Container();
  const ring = new Graphics();
  ring.label = "ring";
  const sprite = new Sprite();
  sprite.label = "sprite";
  sprite.anchor.set(0.5);
  sprite.visible = false;
  container.addChild(ring, sprite);
  container.alpha = 0.65;
  viewport.addChild(container);
  placementGhost = container;
  updatePlacementGhostVisual();
  const thumbnailUrl = placement.value.thumbnailUrl;
  if (thumbnailUrl) {
    void Assets.load(thumbnailUrl).then((texture) => {
      if (placementGhost !== container) return; // placement changed/ended while this was loading
      placementTexture = texture;
      sprite.texture = texture;
      sprite.visible = true;
      updatePlacementGhostVisual();
    }).catch(() => { /* ghost stays ring-only - still positionable/placeable */ });
  }
}

function startPlacement(payload: AssetBrowserPayload) {
  if (!scene.value) return;
  placement.value = {
    assetFileId: payload.assetFileId,
    name: payload.name,
    thumbnailUrl: payload.thumbnailUrl,
    category: payload.category,
    rotation: 0,
    scale: 1,
    flipH: false,
    flipV: false,
    sticky: false,
    snap: scene.value.snapToGrid,
    randomRotation: false,
    randomScale: false,
  };
  mode.value = "select";
  selectedTokenId.value = null;
  selectedMapAssetId.value = null;
  clearGroupSelection();
  // Let every click fall straight through to the stage while placing -
  // tokens/dropped items/other props shouldn't intercept the click to
  // select themselves instead of the placement committing there. Same
  // eventMode="none" technique already used to keep fog from swallowing
  // token clicks (see the layer setup in onMounted).
  if (tokenLayer) tokenLayer.eventMode = "none";
  if (itemLayer) itemLayer.eventMode = "none";
  if (mapAssetLayer) mapAssetLayer.eventMode = "none";
  createPlacementGhost();
}

function stopPlacement() {
  destroyPlacementGhost();
  placement.value = null;
  if (tokenLayer) tokenLayer.eventMode = "passive";
  if (itemLayer) itemLayer.eventMode = "passive";
  if (mapAssetLayer) mapAssetLayer.eventMode = "passive";
}

async function commitPlacement(gx: number, gy: number) {
  if (!scene.value || !placement.value) return;
  const current = placement.value;
  const x = current.snap ? Math.round(gx) : Math.round(gx * 100) / 100;
  const y = current.snap ? Math.round(gy) : Math.round(gy * 100) / 100;
  const created = await api.post<SceneMapAsset>(`/scenes/${scene.value.id}/map-assets`, {
    assetFileId: current.assetFileId,
    x,
    y,
    scale: current.scale,
    rotation: current.rotation,
    flipH: current.flipH,
    flipV: current.flipV,
  });
  if (!mapAssets.value.some((a) => a.id === created.id)) mapAssets.value.push(created);
  renderMapAsset(created);
  assetsDrawerRef.value?.addRecent({ id: current.assetFileId, name: current.name, thumbnailUrl: current.thumbnailUrl, category: current.category });
  if (!placement.value || placement.value.assetFileId !== current.assetFileId) return; // cancelled mid-request
  if (current.sticky) {
    if (current.randomRotation) placement.value.rotation = Math.random() * Math.PI * 2;
    if (current.randomScale) placement.value.scale = Math.max(0.1, Math.min(10, current.scale * (0.8 + Math.random() * 0.4)));
    updatePlacementGhostVisual();
  } else {
    stopPlacement();
  }
}

// Initiative bonus shown as the placeholder hint - the server rolls the real
// d20 + bonus itself (sheet initiative, or the stat block's) when the GM
// leaves the box blank.
function initiativeBonusFor(token: Token): number {
  const character = characterForToken(token);
  if (character) return character.computed.initiativeBonus;
  const data = monsterForToken(token)?.data as { initiativeBonus?: number | null; abilities?: Record<string, number> } | undefined;
  if (!data) return 0;
  return data.initiativeBonus ?? abilityModifier(data.abilities?.dexterity ?? 10);
}
function openAddToCombat(token: Token) {
  addToCombatBonus.value = initiativeBonusFor(token);
  addToCombatInitiative.value = null;
  showAddToCombat.value = true;
}
async function confirmAddToCombat(token: Token) {
  if (!scene.value) return;
  // Omit initiative entirely unless the GM typed an explicit override, so
  // the server rolls 1d20 + the token's real bonus - previously this
  // always sent the bare bonus as the literal turn-order value, so a
  // reinforcement's placement in the order was never actually rolled (and
  // an unlinked monster token, bonus 0, always landed on initiative 0).
  const initiative = addToCombatInitiative.value ?? undefined;
  if (combat.value) {
    combat.value = await api.post(`/scenes/${scene.value.id}/combat/participants`, { tokenId: token.id, initiative });
  } else {
    combat.value = await api.post(`/scenes/${scene.value.id}/combat`, { participants: [{ tokenId: token.id, initiative }] });
  }
  showAddToCombat.value = false;
}

async function addCondition(character: CharacterSheet, token: Token) {
  if (!newConditionName.value.trim()) return;
  const created = await api.post<CharacterSheet["conditions"][number]>(`/characters/${character.id}/conditions`, { name: newConditionName.value.trim() });
  character.conditions.push(created);
  newConditionName.value = "";
  renderToken(token);
}
async function removeCondition(character: CharacterSheet, conditionId: string, token: Token) {
  await api.delete(`/characters/${character.id}/conditions/${conditionId}`);
  character.conditions = character.conditions.filter((c) => c.id !== conditionId);
  renderToken(token);
}

const MIN_ZOOM = 0.2;
const MAX_ZOOM = 4;

let app: Application | null = null;
let socket: GameSocket | null = null;
let viewport: Container | null = null;
let gridLayer: Graphics | null = null;
let mapSprite: Sprite | null = null;
let fogLayer: Graphics | null = null;
let fogBlur: BlurFilter | null = null;
let actionLayer: Graphics | null = null;
let wallLayer: Graphics | null = null;
let measureLayer: Graphics | null = null;
let pingLayer: Container | null = null;
let tokenLayer: Container | null = null;
const tokenSprites = new Map<string, Container>();
const portraitTexturePromises = new Map<string, Promise<Texture>>();
let itemLayer: Container | null = null;
const droppedItemSprites = new Map<string, Container>();
// Decorative asset-library props (e.g. Forgotten Adventures art) placed on
// the map - a separate layer below tokenLayer so props never obscure them.
let mapAssetLayer: Container | null = null;
let mapAssetTransformLayer: Container | null = null;
const mapAssetSprites = new Map<string, Container>();
const assetHandles = new Map<AssetHandle | "rotate", Graphics>();
let transformOutline: Graphics | null = null;

function ensureAssetTransformOverlay() {
  if (!mapAssetTransformLayer || transformOutline) return;
  transformOutline = new Graphics();
  transformOutline.eventMode = "none";
  mapAssetTransformLayer.addChild(transformOutline);
  for (const name of ["nw", "n", "ne", "e", "se", "s", "sw", "w", "rotate"] as const) {
    const handle = new Graphics();
    handle.eventMode = "static";
    handle.cursor = name === "rotate" ? "grab" : `${name}-resize`;
    handle.on("pointerdown", (event) => {
      const asset = selectedMapAsset.value;
      if (asset) beginAssetGesture(name === "rotate" ? "rotate" : "resize", asset, event, name === "rotate" ? undefined : name);
    });
    mapAssetTransformLayer.addChild(handle);
    assetHandles.set(name, handle);
  }
}

function updateAssetTransformOverlay() {
  if (!mapAssetTransformLayer || !viewport || !scene.value || scene.value.role !== "gm") return;
  ensureAssetTransformOverlay();
  const asset = selectedMapAsset.value;
  const container = asset ? mapAssetSprites.get(asset.id) : null;
  mapAssetTransformLayer.visible = !!asset && !!container && mode.value === "select";
  if (!asset || !container || !mapAssetTransformLayer.visible || !transformOutline) return;
  const sprite = container.getChildByLabel("sprite") as Sprite;
  const width = Math.abs(sprite.width), height = Math.abs(sprite.height);
  const screenScale = Math.max(0.01, viewport.scale.x);
  const line = 1.5 / screenScale, visible = 10 / screenScale, hit = 22 / screenScale, rotateOffset = 32 / screenScale;
  mapAssetTransformLayer.position.copyFrom(container.position);
  mapAssetTransformLayer.rotation = container.rotation;
  transformOutline.clear()
    .rect(-width / 2, -height / 2, width, height).stroke({ width: line, color: asset.locked ? 0x8b91a0 : 0xe0a83e, alpha: 0.95 })
    .moveTo(0, -height / 2).lineTo(0, -height / 2 - rotateOffset).stroke({ width: line, color: 0xe0a83e, alpha: 0.9 });
  const positions: Record<AssetHandle | "rotate", [number, number]> = {
    nw: [-width / 2, -height / 2], n: [0, -height / 2], ne: [width / 2, -height / 2], e: [width / 2, 0],
    se: [width / 2, height / 2], s: [0, height / 2], sw: [-width / 2, height / 2], w: [-width / 2, 0],
    rotate: [0, -height / 2 - rotateOffset],
  };
  for (const [name, handle] of assetHandles) {
    const [x, y] = positions[name];
    handle.position.set(x, y);
    handle.clear().rect(-hit / 2, -hit / 2, hit, hit).fill({ color: 0, alpha: 0.001 });
    if (name === "rotate") handle.circle(0, 0, visible / 2).fill({ color: 0x111720 }).stroke({ width: line, color: 0xe0a83e });
    else handle.rect(-visible / 2, -visible / 2, visible, visible).fill({ color: 0xf4d58c }).stroke({ width: line, color: 0x21170b });
    handle.visible = !asset.locked;
  }
}

function showTokenFeedback(tokenId: string, message: string, color: number) {
  const tokenContainer = tokenSprites.get(tokenId);
  if (!tokenContainer || !tokenLayer) return;
  const label = new Text({
    text: message,
    style: { fill: color, fontFamily: "Georgia, serif", fontSize: 18, fontWeight: "bold", stroke: { color: 0x080b0d, width: 4 } },
  });
  label.anchor.set(0.5, 1);
  label.x = tokenContainer.x;
  label.y = tokenContainer.y - (scene.value?.gridSize ?? 50) * 0.55;
  tokenLayer.addChild(label);
  const started = performance.now();
  const animate = (now: number) => {
    const progress = Math.min(1, (now - started) / 1200);
    label.y -= 0.35;
    label.alpha = 1 - Math.max(0, (progress - 0.55) / 0.45);
    if (progress < 1 && !label.destroyed) requestAnimationFrame(animate);
    else if (!label.destroyed) label.destroy();
  };
  requestAnimationFrame(animate);
}

function loadPortraitTexture(url: string): Promise<Texture> {
  const cached = portraitTexturePromises.get(url);
  if (cached) return cached;
  const pending = new Promise<Texture>((resolve, reject) => {
    const image = new Image();
    image.decoding = "async";
    image.onload = () => resolve(Texture.from(image));
    image.onerror = () => reject(new Error(`Browser could not decode ${url}`));
    image.src = url;
  });
  portraitTexturePromises.set(url, pending);
  // A transient failure must be retryable after a refresh/re-render.
  pending.catch(() => portraitTexturePromises.delete(url));
  return pending;
}
let placementGhost: Container | null = null;
let placementTexture: Texture | null = null;
let dragTarget: Container | null = null;
let dragTokenId: string | null = null;
let dragMoved = false;
let pendingWallStart: { x: number; y: number } | null = null;
const selectedWallIndex = ref<number | null>(null);
const newWallType = ref<WallType>("solid");
const WALL_TYPES: { id: WallType; label: string }[] = [
  { id: "solid", label: "Solid" },
  { id: "door", label: "Door" },
  { id: "window", label: "Window" },
  { id: "terrain", label: "Terrain" },
  { id: "invisible", label: "Invisible" },
];
let measureStart: { x: number; y: number } | null = null;

const wallNodeScreen = ref({ x1: 0, y1: 0, x2: 0, y2: 0 });
let wallNodeRaf = 0;
let wallNodeDragEnd: "start" | "end" | null = null;

function recomputeWallNodeScreen() {
  if (!viewport || selectedWallIndex.value === null || !scene.value) return;
  const wall = scene.value.walls[selectedWallIndex.value];
  if (!wall) return;
  const p1 = cellToPixel(wall.x1, wall.y1);
  const p2 = cellToPixel(wall.x2, wall.y2);
  const scale = viewport.scale.x;
  wallNodeScreen.value = {
    x1: viewport.x + p1.x * scale,
    y1: viewport.y + p1.y * scale,
    x2: viewport.x + p2.x * scale,
    y2: viewport.y + p2.y * scale,
  };
}

watch(selectedWallIndex, (i) => {
  cancelAnimationFrame(wallNodeRaf);
  if (i === null) return;
  const tick = () => {
    recomputeWallNodeScreen();
    if (selectedWallIndex.value !== null) wallNodeRaf = requestAnimationFrame(tick);
  };
  tick();
});

function onWallNodeMouseDown(end: "start" | "end", e: MouseEvent) {
  e.preventDefault();
  e.stopPropagation();
  wallNodeDragEnd = end;
  window.addEventListener("pointermove", onWallNodeMouseMove);
  window.addEventListener("pointerup", onWallNodeMouseUp);
}
function onWallNodeMouseMove(e: MouseEvent) {
  if (!wallNodeDragEnd || !viewport || !canvasContainer.value || selectedWallIndex.value === null || !scene.value) return;
  const rect = canvasContainer.value.getBoundingClientRect();
  const worldX = (e.clientX - rect.left - viewport.x) / viewport.scale.x;
  const worldY = (e.clientY - rect.top - viewport.y) / viewport.scale.y;
  const gx = Math.round((worldX - scene.value.gridOffsetX) / scene.value.gridSize);
  const gy = Math.round((worldY - scene.value.gridOffsetY) / scene.value.gridSize);
  const wall = scene.value.walls[selectedWallIndex.value];
  if (!wall) return;
  if (wallNodeDragEnd === "start") {
    wall.x1 = gx;
    wall.y1 = gy;
  } else {
    wall.x2 = gx;
    wall.y2 = gy;
  }
  drawWalls();
}
function onWallNodeMouseUp() {
  wallNodeDragEnd = null;
  window.removeEventListener("pointermove", onWallNodeMouseMove);
  window.removeEventListener("pointerup", onWallNodeMouseUp);
  if (scene.value) void patchWalls(scene.value.walls);
}

let fogDragStart: { x: number; y: number; pixelX: number; pixelY: number } | null = null;

function cellsInRect(x1: number, y1: number, x2: number, y2: number): string[] {
  const minX = Math.floor(Math.min(x1, x2));
  const maxX = Math.floor(Math.max(x1, x2));
  const minY = Math.floor(Math.min(y1, y2));
  const maxY = Math.floor(Math.max(y1, y2));
  const cells: string[] = [];
  for (let x = minX; x <= maxX; x++) {
    for (let y = minY; y <= maxY; y++) cells.push(`${x},${y}`);
  }
  return cells;
}

async function applyFogPatch(revealedCells: string[]) {
  if (!scene.value) return;
  const updated = await api.patch<{ revealedCells: string[] }>(`/scenes/${scene.value.id}/fog`, { revealedCells });
  scene.value.revealedCells = updated.revealedCells;
  drawFog();
}

async function applyFogRect(x1: number, y1: number, x2: number, y2: number, reveal: boolean) {
  if (!scene.value) return;
  const cells = new Set(scene.value.revealedCells);
  for (const c of cellsInRect(x1, y1, x2, y2)) {
    if (reveal) cells.add(c);
    else cells.delete(c);
  }
  await applyFogPatch([...cells]);
}

async function revealAllFog() {
  if (!scene.value) return;
  const cells: string[] = [];
  for (let x = 0; x < scene.value.width; x++) {
    for (let y = 0; y < scene.value.height; y++) cells.push(`${x},${y}`);
  }
  await applyFogPatch(cells);
}

async function resetFog() {
  await applyFogPatch([]);
}

let isPanning = false;
// True while two fingers are on the map (pinch zoom/pan) - single-pointer
// tools must ignore pointer events until every finger has lifted.
let pinching = false;
let pinchCleanup: (() => void) | null = null;
let canvasResizeObserver: ResizeObserver | null = null;
let panStart = { x: 0, y: 0 };
let spaceHeld = false;
let onKeyDown: ((e: KeyboardEvent) => void) | null = null;
let onKeyUp: ((e: KeyboardEvent) => void) | null = null;

function canMove(token: Token): boolean {
  if (!scene.value) return false;
  return scene.value.role === "gm" || token.ownerUserId === auth.user?.id;
}

// The grid is drawn shifted by (gridOffsetX, gridOffsetY) relative to the
// map image, so a GM can line Crooked Moon's grid up with a grid already baked
// into the art. This offset is purely a rendering concern - token/fog/wall
// coordinates stay in plain grid-cell units, unaffected by it.
function cellToPixel(gx: number, gy: number): { x: number; y: number } {
  const s = scene.value!;
  return { x: s.gridOffsetX + gx * s.gridSize, y: s.gridOffsetY + gy * s.gridSize };
}

// Move: the movement left this turn. Attack: the chosen attack's reach or
// long range (the server applies long-range Disadvantage itself).
function actionRangeCells(action: QuickAction): number {
  if (!scene.value) return 0;
  if (action.label === "Move") return Math.floor(movementRemainingFeet.value / scene.value.feetPerCell);
  if (action.label === "Attack") return Math.max(1, Math.floor(attackReachFeet(selectedAttack.value) / scene.value.feetPerCell));
  return 1;
}

function squareDistance(a: { x: number; y: number }, b: { x: number; y: number }): number {
  return Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y));
}

function lineOfEffectBlocked(actor: Token, target: Token): boolean {
  const from = { x: actor.x + 0.5, y: actor.y + 0.5 };
  const to = { x: target.x + 0.5, y: target.y + 0.5 };
  return !!scene.value?.walls.some((wall) => {
    const type = wall.type ?? "solid";
    const blocks = type !== "window" && type !== "terrain" && !(type === "door" && wall.doorOpen);
    return blocks && segmentsCross(from, to, { x: wall.x1, y: wall.y1 }, { x: wall.x2, y: wall.y2 });
  });
}

function movementBlocked(actor: Token, x: number, y: number): string | null {
  if (!scene.value) return "Scene unavailable";
  if (x < 0 || y < 0 || x >= scene.value.width || y >= scene.value.height) return "Outside the map";
  if (scene.value.tokens.some((token) => token.id !== actor.id && Math.floor(token.x) === x && Math.floor(token.y) === y)) return "That space is occupied";
  const from = { x: actor.x + 0.5, y: actor.y + 0.5 }, to = { x: x + 0.5, y: y + 0.5 };
  const blocked = scene.value.walls.some((wall) => {
    const type = wall.type ?? "solid";
    const blocks = type !== "terrain" && !(type === "door" && wall.doorOpen);
    return blocks && segmentsCross(from, to, { x: wall.x1, y: wall.y1 }, { x: wall.x2, y: wall.y2 });
  });
  return blocked ? "A wall or closed door blocks that path" : null;
}

function drawActionOverlay() {
  actionLayer?.clear();
  const pending = pendingAction.value;
  const actor = scene.value?.tokens.find((token) => token.id === pending?.actorTokenId);
  if (!pending || !actor || !scene.value || !actionLayer) return;
  if (pending.stage === "choose-position") {
    const range = actionRangeCells(pending.action);
    for (let x = Math.floor(actor.x - range); x <= Math.ceil(actor.x + range); x++) {
      for (let y = Math.floor(actor.y - range); y <= Math.ceil(actor.y + range); y++) {
        const distance = squareDistance(actor, { x, y });
        if (distance > range || (x === Math.floor(actor.x) && y === Math.floor(actor.y))) continue;
        const p = cellToPixel(x, y);
        const invalid = movementBlocked(actor, x, y);
        actionLayer.rect(p.x + 2, p.y + 2, scene.value.gridSize - 4, scene.value.gridSize - 4)
          .fill({ color: invalid ? 0x7f2828 : 0x6f9d62, alpha: invalid ? 0.1 : 0.22 })
          .stroke({ width: 1, color: invalid ? 0xa3443e : 0xd5ae5c, alpha: invalid ? 0.25 : 0.62 });
      }
    }
  }
  if (pending.destination) {
    const start = cellToPixel(actor.x + 0.5, actor.y + 0.5);
    const end = cellToPixel(pending.destination.x + 0.5, pending.destination.y + 0.5);
    actionLayer.moveTo(start.x, start.y).lineTo(end.x, end.y).stroke({ width: 4, color: 0xe0b458, alpha: 0.85 });
    actionLayer.circle(end.x, end.y, 10).fill({ color: 0xe0b458, alpha: 0.25 }).stroke({ width: 3, color: 0xf0c66d });
  }
}

function chooseActionDestination(x: number, y: number) {
  const pending = pendingAction.value;
  const actor = scene.value?.tokens.find((token) => token.id === pending?.actorTokenId);
  if (!pending || !actor || pending.stage !== "choose-position" || !scene.value) return;
  const gx = Math.floor(x), gy = Math.floor(y);
  const cells = squareDistance(actor, { x: gx, y: gy });
  const error = cells > actionRangeCells(pending.action) ? "That's farther than your remaining movement" : movementBlocked(actor, gx, gy);
  if (error) { pendingActionError.value = error; return; }
  pendingAction.value = { ...pending, stage: "confirm", destination: { x: gx, y: gy, distance: Math.round(cells * scene.value.feetPerCell) } };
  pendingActionError.value = null;
  drawActionOverlay();
}

function chooseActionTarget(token: Token): boolean {
  const pending = pendingAction.value;
  const actor = scene.value?.tokens.find((candidate) => candidate.id === pending?.actorTokenId);
  if (!pending || !actor || token.id === actor.id) return false;
  // Interact only works on dropped items (see the "choose-object" branch
  // in each item sprite's own pointerdown handler) - without this, clicking
  // a creature/token while interacting silently fell through to a plain
  // token selection, with no feedback that it wasn't a valid target.
  if (pending.stage === "choose-object") {
    pendingActionError.value = `${token.name} isn't something you can interact with - pick a dropped item nearby instead.`;
    return true;
  }
  if (pending.stage !== "choose-target") return false;
  const distance = tokenDistanceFeet(actor, token);
  if (distance > attackReachFeet(selectedAttack.value)) {
    pendingActionError.value = `${token.name} is out of range (${distance} ft.).`;
    return true;
  }
  if (lineOfEffectBlocked(actor, token)) {
    pendingActionError.value = `Line of effect to ${token.name} is blocked.`;
    return true;
  }
  pendingAction.value = { ...pending, stage: "confirm", targetTokenId: token.id };
  targetedTokenId.value = token.id;
  pendingActionError.value = null;
  drawActionOverlay();
  for (const candidate of scene.value?.tokens ?? []) renderToken(candidate);
  return true;
}

function confirmPendingAction() {
  const pending = pendingAction.value;
  const actor = scene.value?.tokens.find((token) => token.id === pending?.actorTokenId);
  if (!pending || !actor) return;
  if (!canAct.value || (scene.value?.role !== "gm" && combat.value && actor.id !== activeCombatantTokenId.value)) {
    pendingActionError.value = "Wait for your turn.";
    return;
  }
  if (!canAffordAction(pending.action)) return;
  if (pending.droppedItemId) {
    void confirmPickup();
    return;
  }
  if (pending.destination) {
    socket?.send({ type: "token:move", tokenId: actor.id, x: pending.destination.x, y: pending.destination.y });
    spendAction(pending.action, pending.destination.distance);
    cancelPendingAction();
    return;
  }
  if (pending.targetTokenId) {
    const attack = attackOptionsFor(actor).find((option) => option.key === attackChoice.value);
    if (!attack) { pendingActionError.value = NO_ATTACK_CHOSEN; return; }
    socket?.send(attackMessage(actor.id, pending.targetTokenId, attack));
    spendAction(pending.action);
    cancelPendingAction();
  }
}

// What Fit/Fill/100% frame the camera on: the uploaded map image's own
// bounds, and nothing else. The configured grid can be (and often is)
// larger than the map - e.g. the default 30x20 cells stays put even when a
// GM uploads a small battle map - so including it here was the actual bug:
// Fit was framing "map + grid, whichever is bigger" instead of "the map",
// making an uploaded image look tiny inside a mostly-empty viewport. Walls,
// tokens, and fog are deliberately excluded too - a GM placing a token
// just off the map's edge shouldn't zoom the camera out to include it.
// Falls back to the grid extent only when there's no map to fit to at all.
function mapBounds(): { minX: number; minY: number; maxX: number; maxY: number } {
  if (mapSprite) {
    return {
      minX: mapSprite.x,
      minY: mapSprite.y,
      maxX: mapSprite.x + mapSprite.width,
      maxY: mapSprite.y + mapSprite.height,
    };
  }
  const s = scene.value!;
  return {
    minX: Math.min(0, s.gridOffsetX),
    minY: Math.min(0, s.gridOffsetY),
    maxX: Math.max(0, s.gridOffsetX + s.width * s.gridSize),
    maxY: Math.max(0, s.gridOffsetY + s.height * s.gridSize),
  };
}

function drawGrid() {
  if (!scene.value || !gridLayer) return;
  gridLayer.clear();
  if (!scene.value.gridVisible) return;
  const { gridSize, width, height, gridOffsetX, gridOffsetY, gridOpacity } = scene.value;
  const gridRight = gridOffsetX + width * gridSize;
  const gridBottom = gridOffsetY + height * gridSize;

  // The grid should read as "the map's grid," not a texture over the whole
  // (often much larger) configured world - so when a map is uploaded, only
  // draw the portion of each line that actually overlaps it. Off-map space
  // stays plain background instead of being grid-lined out to the edges of
  // a world nobody is looking at. Cell dimensions/positions are unaffected
  // - this only trims what gets drawn, not the underlying grid math.
  const clipMinX = mapSprite ? Math.max(mapSprite.x, gridOffsetX) : gridOffsetX;
  const clipMaxX = mapSprite ? Math.min(mapSprite.x + mapSprite.width, gridRight) : gridRight;
  const clipMinY = mapSprite ? Math.max(mapSprite.y, gridOffsetY) : gridOffsetY;
  const clipMaxY = mapSprite ? Math.min(mapSprite.y + mapSprite.height, gridBottom) : gridBottom;
  if (clipMaxX <= clipMinX || clipMaxY <= clipMinY) return;

  gridLayer.setStrokeStyle({ width: 1, color: 0x2c3040, alpha: gridOpacity / 100 });
  for (let x = 0; x <= width; x++) {
    const lineX = gridOffsetX + x * gridSize;
    if (lineX < clipMinX || lineX > clipMaxX) continue;
    gridLayer.moveTo(lineX, clipMinY).lineTo(lineX, clipMaxY);
  }
  for (let y = 0; y <= height; y++) {
    const lineY = gridOffsetY + y * gridSize;
    if (lineY < clipMinY || lineY > clipMaxY) continue;
    gridLayer.moveTo(clipMinX, lineY).lineTo(clipMaxX, lineY);
  }
  gridLayer.stroke();
}

function drawFog() {
  if (!scene.value || !fogLayer) return;
  fogLayer.clear();

  // A GM always sees the true map underneath, but still needs to see the
  // fog *shape* to use the Fog tool sensibly - a faint reference tint
  // rather than a fully opaque mask. "Preview as Player" swaps to the
  // real, fully-opaque view a player currently has.
  const isGm = scene.value.role === "gm";
  const { gridSize, width, height, revealedCells } = scene.value;
  const explored = new Set(revealedCells);
  const playerView = !isGm || previewAsPlayer.value;
  const visibleNow = playerView ? computeCurrentVisibleCells() : new Set<string>();
  for (let x = 0; x < width; x++) {
    for (let y = 0; y < height; y++) {
      const key = `${x},${y}`;
      if (playerView && visibleNow.has(key)) continue;
      const p = cellToPixel(x, y);
      if (!playerView) {
        if (!explored.has(key)) fogLayer.rect(p.x, p.y, gridSize, gridSize).fill({ color: 0x101722, alpha: 0.28 });
      } else if (explored.has(key)) {
        // Terrain memory: recognizable but cold, dark, and never a source
        // of live token/object information.
        fogLayer.rect(p.x, p.y, gridSize, gridSize).fill({ color: 0x07111c, alpha: 0.64 });
      } else {
        // Tiny deterministic alpha variation keeps the unknown edge from
        // reading as a perfectly flat computer-cut shape.
        const grain = ((x * 31 + y * 17) % 7) / 700;
        fogLayer.rect(p.x, p.y, gridSize, gridSize).fill({ color: 0x02060b, alpha: 0.985 - grain });
      }
    }
  }
  fogLayer.filters = playerView && fogBlur ? [fogBlur] : [];
  updateLiveEntityVisibility(visibleNow, playerView);
}

function wallBlocksSight(wall: Wall): boolean {
  const type = wall.type ?? "solid";
  return type === "solid" || type === "invisible" || (type === "door" && !wall.doorOpen);
}

function segmentsCross(a: { x: number; y: number }, b: { x: number; y: number }, c: { x: number; y: number }, d: { x: number; y: number }): boolean {
  const orientation = (p: typeof a, q: typeof a, r: typeof a) => {
    const value = (q.y - p.y) * (r.x - q.x) - (q.x - p.x) * (r.y - q.y);
    return value === 0 ? 0 : value > 0 ? 1 : 2;
  };
  const onSegment = (p: typeof a, q: typeof a, r: typeof a) => q.x <= Math.max(p.x, r.x) && q.x >= Math.min(p.x, r.x) && q.y <= Math.max(p.y, r.y) && q.y >= Math.min(p.y, r.y);
  const o1 = orientation(a, b, c), o2 = orientation(a, b, d), o3 = orientation(c, d, a), o4 = orientation(c, d, b);
  return (o1 !== o2 && o3 !== o4) || (o1 === 0 && onSegment(a, c, b)) || (o2 === 0 && onSegment(a, d, b)) || (o3 === 0 && onSegment(c, a, d)) || (o4 === 0 && onSegment(c, b, d));
}

function computeCurrentVisibleCells(): Set<string> {
  const visible = new Set<string>();
  if (!scene.value) return visible;
  const isPreview = scene.value.role === "gm" && previewAsPlayer.value;
  // Vision ownership is deliberately independent of selection, targeting,
  // and initiative. An enemy becoming the active combatant must never remove
  // a player's view through their own character token.
  const sources = isPreview
    ? scene.value.tokens.filter((token) => !token.gmOnly && !!token.characterId && token.visionRadius != null)
    : ownedCharacterTokens.value.filter((token) => token.visionRadius != null);
  for (const token of sources) {
    const ox = Math.floor(token.x), oy = Math.floor(token.y), radius = token.visionRadius ?? 0;
    const origin = { x: ox + 0.5, y: oy + 0.5 };
    for (let dx = -Math.ceil(radius); dx <= Math.ceil(radius); dx++) {
      for (let dy = -Math.ceil(radius); dy <= Math.ceil(radius); dy++) {
        const x = ox + dx, y = oy + dy;
        if (x < 0 || y < 0 || x >= scene.value.width || y >= scene.value.height) continue;
        const target = { x: x + 0.5, y: y + 0.5 };
        if (Math.hypot(dx, dy) > radius) continue;
        if (scene.value.walls.some((wall) => wallBlocksSight(wall) && segmentsCross(origin, target, { x: wall.x1, y: wall.y1 }, { x: wall.x2, y: wall.y2 }))) continue;
        visible.add(`${x},${y}`);
      }
    }
  }
  return visible;
}

function updateLiveEntityVisibility(visible: Set<string>, playerView: boolean) {
  for (const token of scene.value?.tokens ?? []) {
    const sprite = tokenSprites.get(token.id);
    if (sprite) sprite.visible = !playerView || visible.has(`${Math.floor(token.x)},${Math.floor(token.y)}`);
  }
  for (const item of droppedItems.value) {
    const sprite = droppedItemSprites.get(item.id);
    if (sprite) sprite.visible = !playerView || visible.has(`${Math.floor(item.x)},${Math.floor(item.y)}`);
  }
  for (const check of sceneChecks.value) {
    const sprite = sceneCheckSprites.get(check.id);
    if (sprite) sprite.visible = (!playerView || visible.has(`${Math.floor(check.x)},${Math.floor(check.y)}`)) && !(playerView && check.hidden);
  }
}

function wallColor(type: WallType | undefined): number {
  switch (type ?? "solid") {
    case "door":
      return 0xc9a15a;
    case "window":
      return 0x7fb3d5;
    case "terrain":
      return 0x9acd32;
    case "invisible":
      return 0x6b7280;
    default:
      return 0xd16060;
  }
}

function drawWalls() {
  if (!scene.value || !wallLayer) return;
  const layer = wallLayer;
  layer.clear();
  const isGm = scene.value.role === "gm";

  scene.value.walls.forEach((wall, i) => {
    const type = wall.type ?? "solid";
    // Invisible walls are a GM-only boundary marker by design - a player
    // should feel the effect (blocked movement/vision) without ever seeing
    // the line that causes it.
    if (type === "invisible" && !isGm) return;

    const p1 = cellToPixel(wall.x1, wall.y1);
    const p2 = cellToPixel(wall.x2, wall.y2);
    const selected = isGm && selectedWallIndex.value === i;
    const alpha = type === "invisible" ? 0.5 : type === "door" && wall.doorOpen ? 0.45 : 1;
    layer.setStrokeStyle({ width: selected ? 5 : 3, color: selected ? 0xffffff : wallColor(type), alpha });
    layer.moveTo(p1.x, p1.y).lineTo(p2.x, p2.y).stroke();
  });
}

// Point-to-segment distance in grid-cell units, used to hit-test a click
// against existing walls (for selecting one, or toggling a door) before
// falling back to "start placing a new wall".
function distanceToWall(gx: number, gy: number, wall: Wall): number {
  const abx = wall.x2 - wall.x1;
  const aby = wall.y2 - wall.y1;
  const apx = gx - wall.x1;
  const apy = gy - wall.y1;
  const lenSq = abx * abx + aby * aby;
  const t = lenSq === 0 ? 0 : Math.max(0, Math.min(1, (apx * abx + apy * aby) / lenSq));
  const closestX = wall.x1 + t * abx;
  const closestY = wall.y1 + t * aby;
  return Math.hypot(gx - closestX, gy - closestY);
}

function findWallNear(gx: number, gy: number): number | null {
  if (!scene.value) return null;
  const threshold = 0.25;
  let best: number | null = null;
  let bestDist = threshold;
  scene.value.walls.forEach((wall, i) => {
    const dist = distanceToWall(gx, gy, wall);
    if (dist < bestDist) {
      bestDist = dist;
      best = i;
    }
  });
  return best;
}

async function patchWalls(walls: Wall[]) {
  if (!scene.value) return;
  const updated = await api.patch<{ walls: Wall[] }>(`/scenes/${scene.value.id}/walls`, { walls });
  scene.value.walls = updated.walls;
  drawWalls();
}

async function toggleDoor(index: number) {
  if (!scene.value || scene.value.role !== "gm") return;
  const walls = scene.value.walls.map((w, i) => (i === index ? { ...w, doorOpen: !w.doorOpen } : w));
  await patchWalls(walls);
}

async function setSelectedWallType(type: WallType) {
  if (!scene.value || selectedWallIndex.value === null) return;
  const i = selectedWallIndex.value;
  const walls = scene.value.walls.map((w, wi) => (wi === i ? { ...w, type } : w));
  await patchWalls(walls);
}

async function deleteSelectedWall() {
  if (!scene.value || selectedWallIndex.value === null) return;
  const walls = scene.value.walls.filter((_, i) => i !== selectedWallIndex.value);
  selectedWallIndex.value = null;
  await patchWalls(walls);
}

function showPing(x: number, y: number) {
  if (!scene.value || !pingLayer) return;
  const gridSize = scene.value.gridSize;
  const p = cellToPixel(x, y);
  const ring = new Graphics();
  ring.circle(0, 0, gridSize * 0.6).stroke({ width: 4, color: 0xc9a15a });
  ring.x = p.x + gridSize / 2;
  ring.y = p.y + gridSize / 2;
  pingLayer.addChild(ring);

  const start = performance.now();
  const duration = 1400;
  function animate() {
    const t = (performance.now() - start) / duration;
    if (t >= 1) {
      ring.destroy();
      return;
    }
    ring.alpha = 1 - t;
    ring.scale.set(1 + t * 0.6);
    requestAnimationFrame(animate);
  }
  requestAnimationFrame(animate);
}

function removeTokenSprite(tokenId: string) {
  const container = tokenSprites.get(tokenId);
  if (container) {
    container.destroy({ children: true });
    tokenSprites.delete(tokenId);
  }
}

// --- Map checks (scene_checks): clickable "Search the desk"-style spots ---
// A GM places them with the Checks tool; anyone clicks one to roll their
// token's check/save against its DC. GMs receive the full check (DC,
// outcome texts, condition); players only the public fields.
type SceneCheckResult = Extract<ServerGameEvent, { type: "scene-check:result" }>;
interface CheckForm {
  id: string | null;
  x: number;
  y: number;
  label: string;
  prompt: string;
  roll: string; // "skill:perception" | "ability:strength" | "save:dexterity"
  dc: number;
  successText: string;
  failureText: string;
  failureCondition: string;
  failureConditionRounds: number | "" | null;
  hidden: boolean;
  rangeFeet: number | null;
  passiveReveal: boolean;
  groupCheck: boolean;
}
const sceneChecks = ref<SceneCheckView[]>([]);
const sceneCheckSprites = new Map<string, Container>();
const openCheck = ref<SceneCheckView | null>(null);
const checkRollMode = ref<RollMode>("normal");
const checkRollTokenId = ref<string | null>(null);
const checkRolling = ref(false);
const checkRollError = ref<string | null>(null);
const checkResult = ref<SceneCheckResult | null>(null);
type GroupResult = Extract<ServerGameEvent, { type: "scene-check:group-result" }>;
const checkGroupResult = ref<GroupResult | null>(null);
// Why the roll mode was preselected ("Poisoned", "Bram is helping").
const checkRollModeReason = ref<string | null>(null);
// Pending Help actions on map checks, by check id -> helper token.
const checkHelpers = ref<Record<string, { tokenId: string; name: string }>>({});
// Bumped on every check roll so the Journal's discovery log refetches.
const checkLogRevision = ref(0);
// Screen position of the open map check's marker (the popover sits beside
// it); null = centre the popover (journal checks have no marker).
const checkPopoverAnchor = ref<{ x: number; y: number; flip: boolean; arrowTop: number } | null>(null);
let checkPopoverRaf = 0;
const checkRollButton = ref<HTMLButtonElement | null>(null);
const checkCloseButton = ref<HTMLButtonElement | null>(null);
const checkPopoverEl = ref<HTMLDivElement | null>(null);
// Set when the open check came from a journal entry's inline [[...]] check
// rather than a map marker - it rolls by entry + index instead of check id.
const openJournalCheckRef = ref<{ entryId: string; index: number } | null>(null);
const checkEditor = ref<CheckForm | null>(null);
const checkEditorError = ref<string | null>(null);
const savingCheck = ref(false);
let checkRollTimer: ReturnType<typeof setTimeout> | null = null;

function checkRollName(check: { ability: AbilityName; skill: string | null; savingThrow: boolean }): string {
  if (check.savingThrow) return `${ABILITY_ABBREVIATIONS[check.ability]} saving throw`;
  if (check.skill) return `${skillLabel(check.skill)} check`;
  return `${ABILITY_ABBREVIATIONS[check.ability]} check`;
}

// Where a map check stands: not tried yet, tried without success, found
// (an individual success or a passed group check), or a failed group check.
type CheckState = "open" | "tried" | "found" | "failed";
function checkState(check: SceneCheckView): CheckState {
  if (check.resolvedAt) return check.resolvedSuccess ? "found" : "failed";
  return check.attempts.length ? "tried" : "open";
}

// Same distance rule as the server (rules/dnd/combat.ts tokenDistanceFeet):
// adjacent = one square, diagonals count as one.
function checkDistanceFeet(token: Token, check: { x: number; y: number }): number {
  const feet = scene.value?.feetPerCell ?? 5;
  const cx = Math.floor(check.x), cy = Math.floor(check.y);
  const gapX = Math.max(0, Math.max(token.x, cx) - Math.min(token.x + token.size, cx + 1));
  const gapY = Math.max(0, Math.max(token.y, cy) - Math.min(token.y + token.size, cy + 1));
  return (Math.max(Math.ceil(gapX), Math.ceil(gapY)) + 1) * feet;
}

// The party for group checks: visible player-owned character tokens.
const partyTokenCount = computed(() => (scene.value?.tokens ?? []).filter((t) => !!t.characterId && !!t.ownerUserId && !t.gmOnly).length);
const isMapCheckOpen = computed(() => !!openCheck.value && !openJournalCheckRef.value);
const checkRollToken = computed(() => scene.value?.tokens.find((t) => t.id === checkRollTokenId.value) ?? null);
const openCheckHelper = computed(() => (isMapCheckOpen.value && openCheck.value ? checkHelpers.value[openCheck.value.id] ?? null : null));

// Why the chosen token can't roll this map check right now (players only -
// the GM can always roll, for anyone, from anywhere).
const checkBlockedReason = computed((): string | null => {
  const check = openCheck.value;
  const token = checkRollToken.value;
  if (!check || !isMapCheckOpen.value || scene.value?.role === "gm") return null;
  if (check.resolvedAt) {
    if (check.groupCheck) return "The party has already settled this check.";
    const finder = check.attempts.find((a) => a.success)?.tokenName;
    return finder ? `${finder} already found what's here.` : "This check is already done.";
  }
  if (!token) return null;
  if (check.attempts.some((a) => a.tokenId === token.id)) return `${token.name} has already tried this. Someone else can, or ask the GM.`;
  if (check.rangeFeet !== null) {
    const distance = checkDistanceFeet(token, check);
    if (distance > check.rangeFeet) return `Move within ${check.rangeFeet} ft to try this - ${token.name} is ${distance} ft away.`;
  }
  return null;
});
const checkHelpBlockedReason = computed((): string | null => {
  const check = openCheck.value;
  const token = checkRollToken.value;
  if (!check || !token || !isMapCheckOpen.value || scene.value?.role === "gm") return null;
  if (check.rangeFeet !== null && checkDistanceFeet(token, check) > check.rangeFeet) return `Move within ${check.rangeFeet} ft to help.`;
  return null;
});
const canHelpOpenCheck = computed(() => {
  const check = openCheck.value;
  return !!check && isMapCheckOpen.value && !check.groupCheck && !check.resolvedAt && !!checkRollTokenId.value && !checkResult.value;
});

// Roll mode suggested by the roller's conditions and any pending Help (the
// player can still change it - the GM has the final word at the table).
function suggestedCheckMode(token: Token | null, check: SceneCheckView): { mode: RollMode; reason: string | null } {
  const reasons: { mode: RollMode; why: string }[] = [];
  const names = new Set((token ? characterForToken(token)?.conditions ?? [] : []).map((c) => c.name.toLowerCase()));
  if (!check.savingThrow) {
    if (names.has("poisoned")) reasons.push({ mode: "disadvantage", why: "Poisoned" });
    if (names.has("frightened")) reasons.push({ mode: "disadvantage", why: "Frightened (if the source is in sight)" });
  } else if (check.ability === "dexterity" && names.has("restrained")) {
    reasons.push({ mode: "disadvantage", why: "Restrained" });
  }
  const helper = checkHelpers.value[check.id];
  if (helper && token && helper.tokenId !== token.id && !check.groupCheck) reasons.push({ mode: "advantage", why: `${helper.name} is helping` });
  const adv = reasons.some((r) => r.mode === "advantage");
  const dis = reasons.some((r) => r.mode === "disadvantage");
  const mode: RollMode = adv && dis ? "normal" : adv ? "advantage" : dis ? "disadvantage" : "normal";
  if (!reasons.length) return { mode, reason: null };
  const label = reasons.map((r) => r.why).join(", ");
  return { mode, reason: adv && dis ? `${label} - they cancel out` : `${mode === "advantage" ? "Advantage" : "Disadvantage"}: ${label}` };
}
function applySuggestedCheckMode() {
  if (!openCheck.value) return;
  const { mode, reason } = suggestedCheckMode(checkRollToken.value, openCheck.value);
  checkRollMode.value = mode;
  checkRollModeReason.value = reason;
}
watch(checkRollTokenId, () => { if (openCheck.value && !checkResult.value) applySuggestedCheckMode(); });

function recomputeCheckPopoverAnchor() {
  const check = openCheck.value;
  const wrap = canvasContainer.value;
  if (!check || !isMapCheckOpen.value || !viewport || !scene.value || !wrap) {
    checkPopoverAnchor.value = null;
    return;
  }
  const gridSize = scene.value.gridSize;
  const p = cellToPixel(check.x, check.y);
  const markerX = viewport.x + (p.x + gridSize * 0.24) * viewport.scale.x;
  const markerY = viewport.y + (p.y + gridSize * 0.24) * viewport.scale.x;
  const width = Math.min(410, wrap.clientWidth * 0.92);
  const flip = markerX + 24 + width > wrap.clientWidth - 8;
  const x = flip ? Math.max(8, markerX - 24 - width) : markerX + 24;
  const height = checkPopoverEl.value?.offsetHeight ?? 320;
  const y = Math.max(56, Math.min(markerY - 40, wrap.clientHeight - height - 8));
  // The arrow points at the marker even when the popover is pushed up.
  const arrowTop = Math.max(14, Math.min(markerY - y - 6, height - 24));
  checkPopoverAnchor.value = { x, y, flip, arrowTop };
}
watch(() => openCheck.value?.id ?? null, (id) => {
  cancelAnimationFrame(checkPopoverRaf);
  if (!id || !isMapCheckOpen.value) {
    checkPopoverAnchor.value = null;
    return;
  }
  const tick = () => {
    recomputeCheckPopoverAnchor();
    checkPopoverRaf = requestAnimationFrame(tick);
  };
  tick();
});
// After the browser's own mousedown focus handling (a popover opened from a
// map click would otherwise lose focus straight back to the page).
function focusCheckButton() {
  setTimeout(() => (checkResult.value || checkGroupResult.value || checkBlockedReason.value ? checkCloseButton.value : checkRollButton.value ?? checkCloseButton.value)?.focus(), 30);
}

function sendCheckHelp() {
  if (!openCheck.value || !checkRollTokenId.value) return;
  checkRollError.value = null;
  socket?.send({ type: "scene-check:help", checkId: openCheck.value.id, tokenId: checkRollTokenId.value });
}
function settleGroupCheck() {
  if (!openCheck.value) return;
  socket?.send({ type: "scene-check:resolve-group", checkId: openCheck.value.id });
}
async function resetCheck() {
  if (!openCheck.value) return;
  checkRollError.value = null;
  try {
    upsertLocalCheck(await api.post<SceneCheckView>(`/scenes/checks/${openCheck.value.id}/reset`));
    checkResult.value = null;
    checkGroupResult.value = null;
    applySuggestedCheckMode();
    focusCheckButton();
  } catch (err) {
    checkRollError.value = err instanceof Error ? err.message : "Couldn't reset the check.";
  }
}

// Tokens the current user may roll with: a player's own tokens; for a GM,
// any token (characters first).
const checkRollTokens = computed(() => {
  const all = scene.value?.tokens ?? [];
  if (scene.value?.role === "gm") return [...all].sort((a, b) => Number(!!b.characterId) - Number(!!a.characterId) || a.name.localeCompare(b.name));
  return all.filter((t) => t.ownerUserId === auth.user?.id);
});

function renderSceneCheck(check: SceneCheckView) {
  if (!scene.value || !itemLayer) return;
  const gridSize = scene.value.gridSize;
  let container = sceneCheckSprites.get(check.id);
  if (!container) {
    container = new Container();
    const marker = new Graphics();
    marker.label = "marker";
    const glyph = new Text({ text: "?", style: { fill: 0xf1d28d, fontSize: gridSize * 0.22, fontWeight: "700", fontFamily: "Georgia, serif" } });
    glyph.label = "glyph";
    glyph.anchor.set(0.5);
    container.addChild(marker, glyph);
    container.eventMode = "static";
    container.cursor = "pointer";
    container.on("pointerdown", (event) => {
      if (event.button === 2 || pinching) return;
      event.stopPropagation();
      const current = sceneChecks.value.find((c) => c.id === check.id);
      if (!current) return;
      if (scene.value?.role === "gm" && mode.value === "check") openCheckEditor(current);
      else openCheckPopover(current);
    });
    itemLayer.addChild(container);
    sceneCheckSprites.set(check.id, container);
  }
  // A small diamond in the cell's top-left quadrant, so it doesn't sit
  // under a token standing on the same cell (dropped items use the
  // bottom-right corner).
  // ? not tried yet (gold, glowing) · ! tried, nothing found (muted) ·
  // ✓ found (green, faded) · ✗ a failed group check (red, faded).
  const r = gridSize * 0.21;
  const state = checkState(check);
  const colour = state === "found" ? 0x7fc08a : state === "failed" ? 0xd16060 : state === "tried" ? 0xa89670 : 0xe4b75f;
  const marker = container.getChildByLabel("marker") as Graphics;
  marker.clear()
    .circle(0, 0, r * 1.35).fill({ color: colour, alpha: check.hidden || state !== "open" ? 0 : 0.16 })
    .poly([0, -r, r, 0, 0, r, -r, 0]).fill({ color: 0x1a1206, alpha: 0.92 }).stroke({ width: 2.5, color: check.hidden ? 0x8c7c5c : colour });
  const glyph = container.getChildByLabel("glyph") as Text;
  glyph.text = state === "found" ? "✓" : state === "failed" ? "✗" : state === "tried" ? "!" : "?";
  glyph.style.fill = colour;
  glyph.style.fontSize = gridSize * 0.25;
  container.alpha = check.hidden ? 0.55 : state === "found" || state === "failed" ? 0.6 : 1;
  const p = cellToPixel(check.x, check.y);
  container.x = p.x + gridSize * 0.24;
  container.y = p.y + gridSize * 0.24;
}

function removeSceneCheckSprite(checkId: string) {
  const container = sceneCheckSprites.get(checkId);
  if (container) {
    container.destroy({ children: true });
    sceneCheckSprites.delete(checkId);
  }
  if (openCheck.value?.id === checkId) closeCheckPopover();
}

function openJournalCheck({ entryId, check }: { entryId: string; check: JournalCheck }) {
  if (!scene.value) return;
  openCheckPopover({
    id: `journal:${entryId}:${check.index}`,
    sceneId: scene.value.id,
    x: 0,
    y: 0,
    label: check.label,
    prompt: "",
    ability: check.ability,
    skill: check.skill,
    savingThrow: check.savingThrow,
    rangeFeet: null,
    groupCheck: false,
    resolvedAt: null,
    resolvedSuccess: null,
    attempts: [],
    dc: check.dc ?? undefined,
  }, { entryId, index: check.index });
}

function openCheckPopover(check: SceneCheckView, journalRef: { entryId: string; index: number } | null = null) {
  openJournalCheckRef.value = journalRef;
  openCheck.value = check;
  checkResult.value = null;
  checkGroupResult.value = null;
  checkRollError.value = null;
  checkRolling.value = false;
  const candidates = checkRollTokens.value;
  // Prefer the selected token, then the player's active character, then -
  // for a ranged check - whichever of their tokens is close enough.
  const preferred =
    candidates.find((t) => t.id === selectedTokenId.value) ??
    candidates.find((t) => !!activeCharacter.value && t.characterId === activeCharacter.value.id) ??
    (check.rangeFeet !== null && !journalRef ? candidates.find((t) => checkDistanceFeet(t, check) <= check.rangeFeet!) : undefined) ??
    candidates[0];
  checkRollTokenId.value = preferred?.id ?? null;
  applySuggestedCheckMode();
  focusCheckButton();
}

function closeCheckPopover() {
  openCheck.value = null;
  openJournalCheckRef.value = null;
  checkResult.value = null;
  checkGroupResult.value = null;
  checkRolling.value = false;
  if (checkRollTimer) clearTimeout(checkRollTimer);
}

function rollOpenCheck() {
  if (!openCheck.value || !checkRollTokenId.value || checkRolling.value || checkBlockedReason.value) return;
  checkResult.value = null;
  checkRollError.value = null;
  checkRolling.value = true;
  if (openJournalCheckRef.value) {
    socket?.send({ type: "journal-check:roll", entryId: openJournalCheckRef.value.entryId, checkIndex: openJournalCheckRef.value.index, tokenId: checkRollTokenId.value, mode: checkRollMode.value });
  } else {
    socket?.send({ type: "scene-check:roll", checkId: openCheck.value.id, tokenId: checkRollTokenId.value, mode: checkRollMode.value });
  }
  if (checkRollTimer) clearTimeout(checkRollTimer);
  checkRollTimer = setTimeout(() => {
    if (checkRolling.value) {
      checkRolling.value = false;
      checkRollError.value = "No answer from the table - check your connection and try again.";
    }
  }, 8000);
}

function openCheckEditor(check: SceneCheckView | null, x = 0, y = 0) {
  closeCheckPopover();
  checkEditorError.value = null;
  if (check) {
    checkEditor.value = {
      id: check.id,
      x: check.x,
      y: check.y,
      label: check.label,
      prompt: check.prompt,
      roll: check.savingThrow ? `save:${check.ability}` : check.skill ? `skill:${check.skill}` : `ability:${check.ability}`,
      dc: check.dc ?? 10,
      successText: check.successText ?? "",
      failureText: check.failureText ?? "",
      failureCondition: check.failureCondition ?? "",
      failureConditionRounds: check.failureConditionRounds ?? null,
      hidden: check.hidden ?? false,
      rangeFeet: check.rangeFeet,
      passiveReveal: check.passiveReveal ?? false,
      groupCheck: check.groupCheck,
    };
  } else {
    // New checks default to hands-on (10 ft) - players walk over to search.
    checkEditor.value = { id: null, x, y, label: "", prompt: "", roll: "skill:investigation", dc: 12, successText: "", failureText: "", failureCondition: "", failureConditionRounds: null, hidden: false, rangeFeet: 10, passiveReveal: false, groupCheck: false };
  }
}

function checkPayloadFromForm(form: CheckForm) {
  const [kind, name] = form.roll.split(":") as ["skill" | "ability" | "save", string];
  const skill = kind === "skill" ? (name as SkillName) : null;
  const ability = (skill ? SKILLS[skill] : name) as AbilityName;
  const rounds = Number(form.failureConditionRounds);
  return {
    x: form.x,
    y: form.y,
    label: form.label.trim(),
    prompt: form.prompt,
    ability,
    skill,
    savingThrow: kind === "save",
    dc: Math.max(1, Math.min(40, Math.round(Number(form.dc) || 10))),
    successText: form.successText,
    failureText: form.failureText,
    failureCondition: form.failureCondition.trim() || null,
    failureConditionRounds: form.failureCondition.trim() && rounds > 0 ? Math.round(rounds) : null,
    hidden: form.hidden,
    rangeFeet: form.rangeFeet,
    // Passive scores only notice checks (not saves), and only hidden ones.
    passiveReveal: form.hidden && kind !== "save" && form.passiveReveal,
    groupCheck: form.groupCheck,
  };
}

function upsertLocalCheck(check: SceneCheckView) {
  const index = sceneChecks.value.findIndex((c) => c.id === check.id);
  if (index >= 0) sceneChecks.value[index] = check;
  else sceneChecks.value.push(check);
  if (isMapCheckOpen.value && openCheck.value?.id === check.id) openCheck.value = check;
  renderSceneCheck(check);
  drawFog();
}

async function saveCheck() {
  if (!checkEditor.value || !scene.value) return;
  savingCheck.value = true;
  checkEditorError.value = null;
  try {
    const payload = checkPayloadFromForm(checkEditor.value);
    const saved = checkEditor.value.id
      ? await api.patch<SceneCheckView>(`/scenes/checks/${checkEditor.value.id}`, payload)
      : await api.post<SceneCheckView>(`/scenes/${props.id}/checks`, payload);
    upsertLocalCheck(saved);
    checkEditor.value = null;
  } catch (err) {
    checkEditorError.value = err instanceof Error ? err.message : "Couldn't save the check.";
  } finally {
    savingCheck.value = false;
  }
}

async function deleteCheck() {
  const id = checkEditor.value?.id;
  if (!id) return;
  savingCheck.value = true;
  try {
    await api.delete(`/scenes/checks/${id}`);
    sceneChecks.value = sceneChecks.value.filter((c) => c.id !== id);
    removeSceneCheckSprite(id);
    checkEditor.value = null;
  } catch (err) {
    checkEditorError.value = err instanceof Error ? err.message : "Couldn't delete the check.";
  } finally {
    savingCheck.value = false;
  }
}

const droppedItems = ref<DroppedItem[]>([]);
const selectedDroppedItem = ref<DroppedItem | null>(null);
const pickupError = ref<string | null>(null);
const inspectingDroppedItem = ref(false);

// A small ground marker beside wherever it was dropped - offset from the
// cell centre so it doesn't sit exactly under a token's own circle.
function renderDroppedItem(item: DroppedItem) {
  if (!scene.value || !itemLayer) return;
  const gridSize = scene.value.gridSize;
  let container = droppedItemSprites.get(item.id);
  if (!container) {
    container = new Container();
    const marker = new Graphics();
    marker.label = "marker";
    marker.circle(0, 0, gridSize * 0.16).fill(0x2a1f10).stroke({ width: 2, color: 0xd29a3a });
    const fallbackIcon = new Text({ text: "▤", style: { fill: 0xd29a3a, fontSize: gridSize * 0.16 } });
    fallbackIcon.label = "icon";
    fallbackIcon.anchor.set(0.5);
    container.addChild(marker, fallbackIcon);
    void Assets.load(publicAssetUrl(inventoryItemIconUrl(item))).then((texture) => {
      if (container?.destroyed) return;
      fallbackIcon.visible = false;
      const icon = new Sprite(texture);
      icon.anchor.set(0.5);
      icon.width = gridSize * .23;
      icon.height = gridSize * .23;
      container?.addChild(icon);
    }).catch(() => { /* the text glyph remains as a resilient fallback */ });
    container.eventMode = "static";
    container.cursor = "pointer";
    container.on("pointerdown", (event) => {
      if (pendingAction.value?.stage === "choose-object") {
        const actor = scene.value?.tokens.find((token) => token.id === pendingAction.value?.actorTokenId);
        if (!actor || Math.hypot(item.x - actor.x, item.y - actor.y) > 1.5) pendingActionError.value = "Move closer to interact with that item.";
        else {
          pendingAction.value = { ...pendingAction.value, stage: "confirm", droppedItemId: item.id };
          selectedDroppedItem.value = item;
          pendingActionError.value = null;
        }
        event.stopPropagation();
        return;
      }
      selectedDroppedItem.value = item;
      pickupError.value = null;
      inspectingDroppedItem.value = false;
      event.stopPropagation();
    });
    itemLayer.addChild(container);
    droppedItemSprites.set(item.id, container);
  }
  const p = cellToPixel(item.x, item.y);
  container.x = p.x + gridSize * 0.78;
  container.y = p.y + gridSize * 0.78;
}

function removeDroppedItemSprite(itemId: string) {
  const container = droppedItemSprites.get(itemId);
  if (container) {
    container.destroy({ children: true });
    droppedItemSprites.delete(itemId);
  }
  if (selectedDroppedItem.value?.id === itemId) closeDroppedItemPopover();
}

function closeDroppedItemPopover() {
  selectedDroppedItem.value = null;
  pickupError.value = null;
  inspectingDroppedItem.value = false;
}

// A decorative asset-library prop (e.g. Forgotten Adventures art) placed on
// the map - modeled on renderDroppedItem's Container+Assets.load pattern,
// but full-sized (scaled to a grid cell, not a small ground-marker icon)
// and on its own layer below tokenLayer so it never obscures a token.
function renderMapAsset(mapAsset: SceneMapAsset) {
  if (!scene.value || !mapAssetLayer) return;
  const gridSize = scene.value.gridSize;
  let container = mapAssetSprites.get(mapAsset.id);
  let sprite: Sprite;
  if (!container) {
    container = new Container();
    sprite = new Sprite();
    sprite.label = "sprite";
    sprite.anchor.set(0.5);
    // Same ring-highlight visual language the placement ghost already uses
    // for "this is the thing that's active" - toggled by the selection
    // watcher below, not drawn here (selection can change without this
    // asset's own data changing, so renderMapAsset alone wouldn't catch it).
    const selectionRing = new Graphics();
    selectionRing.label = "selectionRing";
    selectionRing.visible = false;
    container.addChild(sprite, selectionRing);
    container.eventMode = "static";
    container.cursor = "pointer";
    container.on("pointerdown", (event) => {
      selectedTokenId.value = null;
      targetedTokenId.value = null;
      event.stopPropagation();
      if ((event as any).shiftKey) {
        toggleGroupSelect(mapAsset.id);
      } else if (!groupSelectedMapAssetIds.value.has(mapAsset.id)) {
        // Only collapse to a single selection when this asset is outside
        // the current group - a plain click-and-drag on an already-selected
        // member (the common case: shift-click to build a group, release
        // shift, then drag) must not wipe the group before
        // beginAssetGesture below gets a chance to read it.
        selectedMapAssetId.value = mapAsset.id;
        clearGroupSelection();
      }
      beginAssetGesture("move", mapAsset, event);
    });
    mapAssetLayer.addChild(container);
    mapAssetSprites.set(mapAsset.id, container);
  } else {
    sprite = container.getChildByLabel("sprite") as Sprite;
  }

  const p = cellToPixel(mapAsset.x, mapAsset.y);
  container.x = p.x + gridSize / 2;
  container.y = p.y + gridSize / 2;
  container.rotation = mapAsset.rotation;
  container.zIndex = ({ floor: -10000, objects: 0, overhead: 10000 }[mapAsset.layer] ?? 0) + mapAsset.zIndex;

  const thumbnailPath = mapAsset.assetFile?.thumbnailPath;
  const applySpriteTransform = (texture: Texture) => {
    const scaleFactor = gridSize / Math.max(texture.width || 1, texture.height || 1);
    sprite.scale.set(scaleFactor * mapAsset.scaleX * (mapAsset.flipH ? -1 : 1), scaleFactor * mapAsset.scaleY * (mapAsset.flipV ? -1 : 1));
  };
  if (sprite.texture && sprite.texture !== Texture.EMPTY) applySpriteTransform(sprite.texture);
  if (thumbnailPath) {
    void Assets.load(backendAssetUrl(`/asset-library/${thumbnailPath}`)!).then((texture) => {
      if (container?.destroyed) return;
      sprite.texture = texture;
      applySpriteTransform(texture);
    }).catch(() => { /* leaves an empty sprite - still selectable/movable */ });
  }
}

function removeMapAssetSprite(mapAssetId: string) {
  const container = mapAssetSprites.get(mapAssetId);
  if (container) {
    container.destroy({ children: true });
    mapAssetSprites.delete(mapAssetId);
  }
}

// Picking up moves the dropped item back into the active character's
// inventory (unequipped); the server broadcasts dropped-item:removed.
async function confirmPickup() {
  if (!selectedDroppedItem.value || !activeCharacter.value || !scene.value) return;
  pickupError.value = null;
  try {
    await api.post(`/scenes/${scene.value.id}/dropped-items/${selectedDroppedItem.value.id}/pickup`, {
      characterId: activeCharacter.value.id,
    });
    if (pendingAction.value?.action.label === "Interact") {
      spendAction(pendingAction.value.action);
      cancelPendingAction();
    }
    closeDroppedItemPopover();
    inventoryRevision.value++;
  } catch (err) {
    pickupError.value = err instanceof Error ? err.message : "Couldn't pick that up.";
  }
}

// GM tidy-up: remove a dropped item from the map entirely.
async function discardDroppedItem() {
  if (!selectedDroppedItem.value || !scene.value) return;
  await api.delete(`/scenes/${scene.value.id}/dropped-items/${selectedDroppedItem.value.id}`);
  closeDroppedItemPopover();
}

// Every visual piece is redrawn on every call, not just at creation - token
// size, the scene's grid size, selection, targeting, and conditions can all
// change after a token already has a sprite, and a stale one-time radius
// baked in at creation time would silently stop matching (e.g. after a GM
// resizes the grid or a token via the toolbar).
function renderToken(token: Token) {
  if (!scene.value || !tokenLayer) return;
  const gridSize = scene.value.gridSize;
  const radius = (gridSize / 2) * token.size * 0.85;

  let container = tokenSprites.get(token.id);
  let targetRing: Graphics, selectRing: Graphics, hiddenRing: Graphics, circle: Graphics, portrait: Sprite, portraitMask: Graphics, initials: Text, nameLabel: Text, hpBarBg: Graphics, hpBarFill: Graphics, mpBarBg: Graphics, mpBarFill: Graphics, conditionDots: Container;

  if (!container) {
    container = new Container();
    targetRing = new Graphics();
    targetRing.label = "targetRing";
    selectRing = new Graphics();
    selectRing.label = "selectRing";
    hiddenRing = new Graphics();
    hiddenRing.label = "hiddenRing";
    circle = new Graphics();
    circle.label = "circle";
    portrait = new Sprite();
    portrait.label = "portrait";
    portrait.anchor.set(0.5);
    portrait.visible = false;
    portraitMask = new Graphics();
    portraitMask.label = "portraitMask";
    portrait.mask = portraitMask;
    initials = new Text({ text: "", style: { fill: 0xf1d28d, fontWeight: "bold", stroke: { color: 0x050709, width: 3 } } });
    initials.label = "initials";
    initials.anchor.set(0.5);
    nameLabel = new Text({ text: "", style: { fill: 0xe8e9ed, fontSize: 12, fontWeight: "600" } });
    nameLabel.label = "nameLabel";
    nameLabel.anchor.set(0.5, 1);
    hpBarBg = new Graphics();
    hpBarBg.label = "hpBarBg";
    hpBarFill = new Graphics();
    hpBarFill.label = "hpBarFill";
    mpBarBg = new Graphics();
    mpBarBg.label = "mpBarBg";
    mpBarFill = new Graphics();
    mpBarFill.label = "mpBarFill";
    conditionDots = new Container();
    conditionDots.label = "conditionDots";

    container.addChild(targetRing, selectRing, hiddenRing, circle, portrait, portraitMask, initials, nameLabel, hpBarBg, hpBarFill, mpBarBg, mpBarFill, conditionDots);
    container.eventMode = "static";
    container.on("pointerdown", (event) => {
      if (chooseActionTarget(token)) {
        event.stopPropagation();
        return;
      }
      selectedTokenId.value = token.id;
      selectedMapAssetId.value = null;
      clearGroupSelection();
      // Always stop here once this is treated as a token click - otherwise
      // the event keeps bubbling to the stage's own pointerdown handler,
      // whose Select-mode branch treats any click it sees as having missed
      // every token and immediately clears the selection just set above.
      // That's invisible for a GM (canMove is always true for them) but
      // meant a player could never keep a token they don't control
      // selected - e.g. to inspect a monster or target it - since the
      // selection would set and clear within the same click.
      event.stopPropagation();
      if (mode.value !== "select" || !canMove(token)) return;
      dragTarget = container!;
      dragTokenId = token.id;
      dragMoved = false;
    });
    tokenLayer.addChild(container);
    tokenSprites.set(token.id, container);
  } else {
    targetRing = container.getChildByLabel("targetRing") as Graphics;
    selectRing = container.getChildByLabel("selectRing") as Graphics;
    hiddenRing = container.getChildByLabel("hiddenRing") as Graphics;
    circle = container.getChildByLabel("circle") as Graphics;
    portrait = container.getChildByLabel("portrait") as Sprite;
    portraitMask = container.getChildByLabel("portraitMask") as Graphics;
    initials = container.getChildByLabel("initials") as Text;
    nameLabel = container.getChildByLabel("nameLabel") as Text;
    hpBarBg = container.getChildByLabel("hpBarBg") as Graphics;
    hpBarFill = container.getChildByLabel("hpBarFill") as Graphics;
    mpBarBg = container.getChildByLabel("mpBarBg") as Graphics;
    mpBarFill = container.getChildByLabel("mpBarFill") as Graphics;
    conditionDots = container.getChildByLabel("conditionDots") as Container;
  }
  container.cursor = canMove(token) ? "grab" : "pointer";

  const p = cellToPixel(token.x, token.y);
  container.x = p.x + gridSize / 2;
  container.y = p.y + gridSize / 2;

  const isMine = token.ownerUserId === auth.user?.id;
  const character = characterForToken(token);
  const ringColor = isMine ? 0xd8a13c : character ? 0x5b91a8 : 0xa74d3d;
  circle.clear().circle(0, 0, radius).fill(0x0a1015).stroke({ width: 3, color: ringColor });
  portraitMask.clear().circle(0, 0, radius - 3).fill(0xffffff);

  // The circle mask clips the portrait to the same disc the plain-color
  // circle already draws, so a token with an image reads as "a round
  // portrait with a colored rim" rather than a square photo pasted onto
  // the map. Textures are cached per URL by Pixi's Assets loader, so
  // re-running this on every redraw of an already-loaded portrait is
  // cheap - only a genuinely new/changed image URL triggers a real load.
  const portraitUrl = token.image ?? character?.image ?? null;
  if (portraitUrl) {
    // Pixi's resolver is more reliable with a canonical absolute URL for
    // server-hosted uploads. Keep the initials visible until the texture is
    // actually ready: hiding them before an async load left a featureless
    // black disc whenever loading was slow or rejected.
    const imageUrl = backendAssetUrl(portraitUrl)!;
    initials.visible = !portrait.visible;
    loadPortraitTexture(imageUrl).then((texture) => {
      const currentToken = scene.value?.tokens.find((t) => t.id === token.id);
      if (!currentToken) return;
      const currentContainer = tokenSprites.get(token.id);
      const currentPortrait = currentContainer?.getChildByLabel("portrait") as Sprite | undefined;
      if (!currentPortrait) return;
      currentPortrait.texture = texture;
      const scale = ((radius - 3) * 2) / Math.min(texture.width || 1, texture.height || 1);
      currentPortrait.scale.set(scale);
      currentPortrait.visible = true;
      const currentInitials = currentContainer?.getChildByLabel("initials") as Text | undefined;
      if (currentInitials) currentInitials.visible = false;
    }).catch((error: unknown) => {
      // A missing/corrupt portrait should degrade to readable initials, not
      // an unexplained black token. Keep the failure visible to developers.
      console.warn(`Unable to load token portrait: ${imageUrl}`, error);
      const currentContainer = tokenSprites.get(token.id);
      const currentInitials = currentContainer?.getChildByLabel("initials") as Text | undefined;
      if (currentInitials) currentInitials.visible = true;
    });
  } else {
    portrait.visible = false;
    initials.visible = true;
  }

  initials.text = token.name.slice(0, 2).toUpperCase();
  initials.style.fontSize = Math.max(8, radius);

  nameLabel.text = token.name;
  nameLabel.style.fill = isMine ? 0xf1d28d : 0xf0eee8;
  nameLabel.style.fontSize = Math.max(11, radius * 0.45);
  nameLabel.style.dropShadow = { color: 0x000000, alpha: 0.9, blur: 3, distance: 1, angle: Math.PI / 2 };
  nameLabel.y = -radius - 6;

  selectRing.clear();
  if (selectedTokenId.value === token.id) {
    selectRing.circle(0, 0, radius + 6).stroke({ width: 4, color: 0xf0bd55 });
    selectRing.circle(0, 0, radius + 11).stroke({ width: 2, color: 0xf0bd55, alpha: 0.35 });
  }

  targetRing.clear();
  if (targetedTokenId.value === token.id) targetRing.circle(0, 0, radius + 9).stroke({ width: 3, color: 0xd16060 });
  else if (pendingAction.value?.stage === "choose-target" && token.id !== pendingAction.value.actorTokenId) {
    const actor = scene.value?.tokens.find((candidate) => candidate.id === pendingAction.value?.actorTokenId);
    if (actor) {
      const inRange = Math.hypot(token.x - actor.x, token.y - actor.y) <= actionRangeCells(pendingAction.value.action);
      targetRing.circle(0, 0, radius + 7).stroke({ width: inRange ? 3 : 2, color: inRange ? 0xd16060 : 0x713c3c, alpha: inRange ? 0.9 : 0.35 });
    }
  }

  // GMs see every token including gm-only ones (filtered out for players
  // server-side already) - a thin dashed-looking grey ring is the only
  // visual cue distinguishing "hidden from players" at a glance.
  hiddenRing.clear();
  if (token.gmOnly) hiddenRing.circle(0, 0, radius + 2).stroke({ width: 2, color: 0x6b7280, alpha: 0.85 });

  const barWidth = radius * 1.8;
  const barY = radius + 6;
  hpBarBg.clear();
  hpBarFill.clear();
  mpBarBg.clear();
  mpBarFill.clear();
  // Hit points: every character token, and monster tokens for the GM only
  // (players judge a monster's health from the fiction, not a bar). The
  // second bar (mpBar*) shows temporary HP when a character has any.
  const hp = tokenHp(token);
  const showHp = !!hp && hp.max > 0 && (!!character || scene.value.role === "gm");
  if (hp && showHp) {
    const fraction = Math.max(0, Math.min(1, hp.current / hp.max));
    hpBarBg.roundRect(-barWidth / 2 - 1, barY - 1, barWidth + 2, 7, 2).fill(0x05080a).stroke({ width: 1, color: 0x67717a });
    const hpColor = fraction > 0.5 ? 0x6ac47a : fraction > 0.2 ? 0xd9a441 : 0xd16060;
    hpBarFill.roundRect(-barWidth / 2, barY, barWidth * fraction, 5, 2).fill(hpColor);
    if (hp.temp > 0) {
      const tempFraction = Math.min(1, hp.temp / hp.max);
      mpBarBg.roundRect(-barWidth / 2 - 1, barY + 7, barWidth + 2, 4, 1).fill(0x05080a);
      mpBarFill.roundRect(-barWidth / 2, barY + 7.5, barWidth * tempFraction, 3, 1).fill(0x7fb0d8);
    }
  }

  conditionDots.removeChildren();
  const dotY = barY + (showHp ? 16 : 0);
  // 2024 SRD conditions; anything else (curses, GM rulings) gets "?".
  const conditionStyles: Record<string, { glyph: string; color: number }> = {
    blinded: { glyph: "B", color: 0x5b6470 }, charmed: { glyph: "C", color: 0xd77fb0 },
    deafened: { glyph: "D", color: 0x7d8690 }, exhaustion: { glyph: "E", color: 0x8b7550 },
    frightened: { glyph: "F", color: 0xb48ad6 }, grappled: { glyph: "G", color: 0x9b6c46 },
    incapacitated: { glyph: "I", color: 0xa86a4a }, invisible: { glyph: "V", color: 0xb9d3e0 },
    paralyzed: { glyph: "Z", color: 0xc9b44f }, petrified: { glyph: "S", color: 0x8d8d8d },
    poisoned: { glyph: "P", color: 0x6ea84f }, prone: { glyph: "R", color: 0x78828a },
    restrained: { glyph: "T", color: 0x9a5a3c }, stunned: { glyph: "N", color: 0xe4bd57 },
    unconscious: { glyph: "U", color: 0x655483 },
  };
  for (const [i, condition] of (character?.conditions ?? []).slice(0, 6).entries()) {
    const style = conditionStyles[condition.name.trim().toLowerCase()] ?? { glyph: "?", color: 0xd9a441 };
    const badge = new Container();
    const background = new Graphics().circle(0, 0, 7).fill(style.color).stroke({ width: 1, color: 0x090b0d });
    const glyph = new Text({ text: style.glyph, style: { fill: 0x0a0c0f, fontSize: 9, fontWeight: "bold" } });
    glyph.anchor.set(0.5);
    badge.x = -barWidth / 2 + i * 16 + 7;
    badge.y = dotY;
    badge.label = `cond-${condition.name}`;
    badge.addChild(background, glyph);
    conditionDots.addChild(badge);
  }
}

function handleEvent(event: ServerGameEvent) {
  if (event.type === "token:moved") {
    const token = scene.value?.tokens.find((t) => t.id === event.tokenId);
    if (token) {
      token.x = event.x;
      token.y = event.y;
      renderToken(token);
      drawFog();
    }
  } else if (event.type === "token:created") {
    refreshSceneListSoon();
    // A GM's own client also receives this broadcast for tokens it just
    // created (needed so a GM's OTHER connected clients/tabs learn about
    // it too) - guard against double-adding the one this client already
    // has from its own POST response / scene re-fetch.
    if (scene.value && !scene.value.tokens.some((t) => t.id === event.token.id)) {
      scene.value.tokens.push(event.token);
    }
    renderToken(event.token);
    drawFog();
  } else if (event.type === "token:updated") {
    if (!scene.value) return;
    const existing = scene.value.tokens.find((t) => t.id === event.token.id);
    if (existing) Object.assign(existing, event.token);
    else scene.value.tokens.push(event.token);
    renderToken(event.token);
    drawFog();
  } else if (event.type === "token:deleted") {
    refreshSceneListSoon();
    if (scene.value) scene.value.tokens = scene.value.tokens.filter((t) => t.id !== event.tokenId);
    removeTokenSprite(event.tokenId);
    if (selectedTokenId.value === event.tokenId) selectedTokenId.value = null;
    if (targetedTokenId.value === event.tokenId) targetedTokenId.value = null;
    drawFog();
  } else if (event.type === "chat:message") {
    log.value.push({ kind: "chat", authorName: event.authorName, text: event.text, at: event.at });
  } else if (event.type === "dice:rolled") {
    log.value.push({ kind: "roll", authorName: event.authorName, expression: event.expression, mode: event.mode, rolls: event.rolls, total: event.total, at: event.at });
    void diceOverlay.value?.playRoll(event.expression, event.rolls);
  } else if (event.type === "check:result") {
    if (sheetCharacterId.value && scene.value?.tokens.some((t) => t.id === event.tokenId && t.characterId === sheetCharacterId.value)) {
      const d20 = event.rolls.length > 1 ? `${event.rolls.join(" / ")}` : `${event.rolls[0]}`;
      sheetNotice.value = {
        kind: "roll",
        text: `${event.label}: ${event.total} (d20 ${d20} ${event.bonus >= 0 ? "+" : "−"} ${Math.abs(event.bonus)})${event.isNatural20 ? " · Natural 20!" : event.isNatural1 ? " · Natural 1" : ""}`,
      };
    }
    log.value.push({
      kind: "check",
      characterName: event.characterName,
      label: event.label,
      ability: event.ability,
      skill: event.skill,
      savingThrow: event.savingThrow,
      bonus: event.bonus,
      rolls: event.rolls,
      total: event.total,
      isNatural20: event.isNatural20,
      isNatural1: event.isNatural1,
      dc: event.dc,
      success: event.success,
      at: event.at,
    });
    showTokenFeedback(event.tokenId, event.isNatural20 ? `NAT 20 · ${event.total}` : event.isNatural1 ? `NAT 1 · ${event.total}` : String(event.total), event.isNatural1 ? 0xa9afb4 : 0xe4b75f);
    void diceOverlay.value?.playRoll("1d20", event.rolls);
  } else if (event.type === "combat:attack-result") {
    log.value.push({
      kind: "attack",
      attackerName: event.attackerName,
      targetName: event.targetName,
      targetTokenId: event.targetTokenId,
      weaponName: event.weaponName,
      mode: event.mode,
      d20Rolls: event.d20Rolls,
      attackBonus: event.attackBonus,
      attackTotal: event.attackTotal,
      targetAc: event.targetAc,
      hit: event.hit,
      critical: event.critical,
      damageExpression: event.damageExpression,
      damageRolls: event.damageRolls,
      damageTotal: event.damageTotal,
      damageType: event.damageType,
      at: event.at,
    });
    showTokenFeedback(event.targetTokenId, event.critical ? "CRITICAL HIT" : event.hit ? "HIT" : "MISS", event.hit ? 0xe4b75f : 0xa9afb4);
    void diceOverlay.value?.playRoll("1d20", event.d20Rolls);
  } else if (event.type === "combat:damage-result") {
    log.value.push({
      kind: "damage",
      targetName: event.targetName,
      source: event.source,
      healing: event.healing,
      amount: event.amount,
      adjustedAmount: event.adjustedAmount,
      temporaryHpLost: event.temporaryHpLost,
      damageType: event.damageType,
      previousHp: event.previousHp,
      newHp: event.newHp,
      maxHp: event.maxHp,
      at: event.at,
    });
    if (event.source.kind === "expression" && /^\s*\d+d\d+\s*([+-]\s*\d+)?\s*$/i.test(event.source.expression)) {
      void diceOverlay.value?.playRoll(event.source.expression, event.source.rolls);
    }
    const change = event.newHp - event.previousHp;
    if (event.healing) showTokenFeedback(event.targetTokenId, `+${change} HP`, 0x6ac47a);
    else {
      if (event.temporaryHpLost > 0) showTokenFeedback(event.targetTokenId, `−${event.temporaryHpLost} TEMP`, 0x7fb0d8);
      setTimeout(() => showTokenFeedback(event.targetTokenId, `−${event.previousHp - event.newHp} HP`, 0xd16060), event.temporaryHpLost > 0 ? 300 : 0);
    }
    // The authoritative sheet/token follows as character:updated or
    // token:updated; patch HP now so the bar moves with the floating text.
    const token = scene.value?.tokens.find((t) => t.id === event.targetTokenId);
    if (token) {
      const character = characterForToken(token);
      if (character) character.currentHp = event.newHp;
      else if (token.maxHp !== null) token.currentHp = event.newHp;
      renderToken(token);
    }
  } else if (event.type === "error") {
    log.value.push({ kind: "error", message: event.message });
    if (checkRolling.value) {
      checkRolling.value = false;
      checkRollError.value = event.message;
      if (checkRollTimer) clearTimeout(checkRollTimer);
    }
    if (sheetCharacterId.value && sheetNotice.value?.text.startsWith("Rolling")) sheetNotice.value = { kind: "error", text: event.message };
  } else if (event.type === "combat:updated") {
    combat.value = event.encounter;
  } else if (event.type === "fog:updated") {
    if (scene.value) scene.value.revealedCells = event.revealedCells;
    drawFog();
  } else if (event.type === "walls:updated") {
    if (scene.value) scene.value.walls = event.walls;
    drawWalls();
    drawFog();
  } else if (event.type === "ping") {
    showPing(event.x, event.y);
    log.value.push({ kind: "chat", authorName: event.authorName, text: `pinged the map`, at: new Date().toISOString() });
  } else if (event.type === "scene:updated") {
    if (!scene.value) return;
    const { type: _type, ...fields } = event;
    Object.assign(scene.value, fields);
    if ("mapImage" in fields) void loadMapImage();
    else sizeMapToPlaySpace();
    drawGrid();
    drawFog();
    for (const token of scene.value.tokens) renderToken(token);
  } else if (event.type === "presence") {
    presenceUsers.value = event.users;
    refreshSceneListSoon();
  } else if (event.type === "dropped-item:created") {
    if (!droppedItems.value.some((i) => i.id === event.item.id)) droppedItems.value.push(event.item);
    renderDroppedItem(event.item);
    drawFog();
  } else if (event.type === "dropped-item:removed") {
    droppedItems.value = droppedItems.value.filter((i) => i.id !== event.itemId);
    removeDroppedItemSprite(event.itemId);
    drawFog();
  } else if (event.type === "scene-check:upserted") {
    upsertLocalCheck(event.check);
  } else if (event.type === "scene-check:deleted") {
    sceneChecks.value = sceneChecks.value.filter((c) => c.id !== event.checkId);
    removeSceneCheckSprite(event.checkId);
  } else if (event.type === "scene-check:help") {
    checkHelpers.value = { ...checkHelpers.value, [event.checkId]: { tokenId: event.helperTokenId, name: event.helperName } };
    const label = sceneChecks.value.find((c) => c.id === event.checkId)?.label ?? "a check";
    log.value.push({ kind: "chat", authorName: event.helperName, text: `is helping with ${label} - the next try has Advantage.`, at: new Date().toISOString() });
    if (openCheck.value?.id === event.checkId && !checkResult.value) applySuggestedCheckMode();
  } else if (event.type === "scene-check:group-result") {
    log.value.push({
      kind: "chat",
      authorName: "Group check",
      text: `${event.label}: ${event.success ? "the party succeeds" : "the party fails"} (${event.successes} of ${event.attempts} succeeded)${event.outcomeText ? ` - ${event.outcomeText}` : ""}`,
      at: event.at,
    });
    checkLogRevision.value++;
    if (openCheck.value?.id === event.checkId) {
      checkGroupResult.value = event;
      focusCheckButton();
    }
  } else if (event.type === "scene-check:noticed") {
    const check = sceneChecks.value.find((c) => c.id === event.checkId);
    if (check) showPing(check.x, check.y);
    log.value.push({ kind: "chat", authorName: event.tokenName, text: `notices something: ${event.label}`, at: event.at });
    showTokenFeedback(event.tokenId, "👁 Noticed", 0xe4b75f);
  } else if (event.type === "quests:changed") {
    void loadQuests();
  } else if (event.type === "scene-check:result") {
    if (event.helpedBy) {
      const { [event.checkId]: _used, ...rest } = checkHelpers.value;
      checkHelpers.value = rest;
    }
    checkLogRevision.value++;
    log.value.push({
      kind: "check",
      characterName: event.characterName,
      label: event.label,
      ability: event.ability,
      skill: event.skill,
      savingThrow: event.savingThrow,
      bonus: event.bonus,
      rolls: event.rolls,
      total: event.total,
      isNatural20: event.isNatural20,
      isNatural1: event.isNatural1,
      dc: event.dc,
      success: event.success,
      outcome: event.outcomeText,
      condition: event.conditionApplied,
      helpedBy: event.helpedBy,
      at: event.at,
    });
    showTokenFeedback(event.tokenId, `${event.success === null ? "" : event.success ? "✓ " : "✗ "}${event.total}`, event.success === null ? 0xe4b75f : event.success ? 0x7fc08a : 0xd16060);
    void diceOverlay.value?.playRoll("1d20", event.rolls);
    if (event.rolledByUserId === auth.user?.id && openCheck.value?.id === event.checkId) {
      checkResult.value = event;
      checkRolling.value = false;
      if (checkRollTimer) clearTimeout(checkRollTimer);
      focusCheckButton();
    }
  } else if (event.type === "map-asset:created") {
    if (!mapAssets.value.some((a) => a.id === event.mapAsset.id)) mapAssets.value.push(event.mapAsset);
    renderMapAsset(event.mapAsset);
  } else if (event.type === "map-asset:updated") {
    const existing = mapAssets.value.find((a) => a.id === event.mapAsset.id);
    if (existing) Object.assign(existing, event.mapAsset);
    else mapAssets.value.push(event.mapAsset);
    renderMapAsset(event.mapAsset);
  } else if (event.type === "map-asset:deleted") {
    mapAssets.value = mapAssets.value.filter((a) => a.id !== event.mapAssetId);
    removeMapAssetSprite(event.mapAssetId);
    deselectMapAsset(event.mapAssetId);
  } else if (event.type === "character:updated") {
    // Covers HP, conditions, inventory, spell slots - anything on the
    // sheet - from any source (the GM editing it directly, a combat
    // action, another of the owner's own tabs). onCharacterUpdated is the
    // same merge path already used for this client's own mutations, so the
    // inventory panel/map HUD/token tooltip all stay consistent regardless
    // of who or what triggered the change.
    onCharacterUpdated(event.character);
    for (const token of scene.value?.tokens.filter((t) => t.characterId === event.character.id) ?? []) {
      renderToken(token);
    }
  }
}

// Bounded so a genuinely broken URL (a 404, a deleted file) doesn't retry
// forever - only transient conditions (a 502, a network blip, the kind of
// server hiccup a storage outage produces) are worth waiting out.
const MAP_LOAD_RETRY_DELAYS_MS = [0, 500, 1000, 2000];

function sleep(ms: number) {
  return new Promise<void>((resolve) => setTimeout(resolve, ms));
}

// A plain fetch() probe ahead of Assets.load, rather than relying on
// whatever error shape Pixi's loader happens to throw - lets a genuine 404
// (a deleted file, a bad URL) fail immediately instead of burning through
// every retry delay, while a 502/network blip (the exact failure mode a
// storage outage produces) gets the bounded retry.
async function loadTextureWithRetry(url: string): Promise<Texture> {
  let lastError: unknown;
  for (let attempt = 0; attempt < MAP_LOAD_RETRY_DELAYS_MS.length; attempt++) {
    if (attempt > 0) await sleep(MAP_LOAD_RETRY_DELAYS_MS[attempt]);
    try {
      const probe = await fetch(url, { cache: "no-store" });
      if (probe.status === 404) throw Object.assign(new Error(`Map image not found: ${url}`), { isNotFound: true });
      if (!probe.ok) throw new Error(`Map image request failed (${probe.status}): ${url}`);
      return await Assets.load(url);
    } catch (err) {
      lastError = err;
      if (err && typeof err === "object" && "isNotFound" in err) break;
    }
  }
  throw lastError;
}

async function loadMapImage() {
  if (!scene.value || !viewport) return;
  if (mapSprite) {
    viewport.removeChild(mapSprite);
    mapSprite.destroy();
    mapSprite = null;
  }
  mapLoadFailedUrl.value = null;
  if (!scene.value.mapImage) return;

  const url = backendAssetUrl(scene.value.mapImage)!;
  let texture: Texture;
  try {
    texture = await loadTextureWithRetry(url);
  } catch {
    // Leave mapSprite null rather than a mysterious black rectangle - the
    // template renders a visible retry state keyed off mapLoadFailedUrl.
    mapLoadFailedUrl.value = url;
    return;
  }
  if (!scene.value || !viewport) return; // scene may have changed while awaiting
  mapSprite = new Sprite(texture);
  mapSprite.alpha = 1;
  sizeMapToPlaySpace();
  viewport.addChildAt(mapSprite, 0);
  applyLayerVisibility(); // a fresh sprite defaults to visible, ignoring the Layers toggle until told
}

// A scene's configured grid is its playable space. Treat the uploaded map
// as that space's background, scaled as large as fits inside the playable
// cells and centred there - uniformly, so the art keeps its own aspect
// ratio instead of being stretched when the grid's width:height doesn't
// match the image's. Grid settings remain authoritative, so resizing or
// offsetting the play space updates the background immediately.
function sizeMapToPlaySpace() {
  if (!scene.value || !mapSprite) return;
  const spaceW = scene.value.width * scene.value.gridSize;
  const spaceH = scene.value.height * scene.value.gridSize;
  const texW = mapSprite.texture.width || spaceW;
  const texH = mapSprite.texture.height || spaceH;
  const scale = Math.min(spaceW / texW, spaceH / texH);
  mapSprite.scale.set(scale);
  mapSprite.x = scene.value.gridOffsetX + (spaceW - texW * scale) / 2;
  mapSprite.y = scene.value.gridOffsetY + (spaceH - texH * scale) / 2;
}

// "fit": the map image, entirely visible, as large as the viewport allows
// (with a little breathing room) - not clamped to 100%, since a small map
// in a big viewport should legitimately zoom in past its native size.
// "fill": the map scaled to cover the viewport, cropping overflow - closer
// to how a physical table would be framed during actual play. "100%":
// native/configured scale, still centred on the map rather than the origin.
type ViewMode = "fit" | "fill" | "100";
const FIT_PADDING = 32;
function applyView(viewMode: ViewMode) {
  if (!scene.value || !viewport || !app) return;
  const b = mapBounds();
  const w = b.maxX - b.minX;
  const h = b.maxY - b.minY;
  if (w <= 0 || h <= 0) return;
  // Frame the map in the part of the canvas that isn't covered by the
  // floating turn bar (top) and tool rail (left), so "centred" means
  // centred in what the user can actually see.
  const inset = canvasOverlayInsets();
  const viewW = Math.max(1, app.screen.width - inset.left - inset.right);
  const viewH = Math.max(1, app.screen.height - inset.top - inset.bottom);
  let scale: number;
  if (viewMode === "100") {
    scale = 1;
  } else if (viewMode === "fill") {
    scale = Math.max(viewW / w, viewH / h);
  } else {
    // Breathing room around the map, but proportionally less on a small
    // screen where 32px a side would waste a big share of a phone's width.
    const pad = Math.min(FIT_PADDING, Math.min(viewW, viewH) * 0.04);
    scale = Math.min((viewW - pad * 2) / w, (viewH - pad * 2) / h);
  }
  scale = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, scale));
  viewport.scale.set(scale);
  viewport.x = inset.left + viewW / 2 - (b.minX + w / 2) * scale;
  viewport.y = inset.top + viewH / 2 - (b.minY + h / 2) * scale;
  zoomPercent.value = Math.round(scale * 100);
}

// How far the floating HUD overlays intrude into the canvas, in CSS px.
// Only overlays pinned to an edge count: the turn bar hugs the top and the
// tool rail hugs the left. Hidden overlays (display:none on phones) measure
// as zero-size and are ignored.
function canvasOverlayInsets(): { top: number; left: number; right: number; bottom: number } {
  const inset = { top: 0, left: 0, right: 0, bottom: 0 };
  const host = canvasContainer.value;
  const wrap = host?.parentElement;
  if (!host || !wrap) return inset;
  const box = host.getBoundingClientRect();
  for (const el of wrap.querySelectorAll<HTMLElement>(".map-hud-bar, .map-toolbar")) {
    const r = el.getBoundingClientRect();
    if (r.width === 0 || r.height === 0) continue;
    const isRail = r.height > r.width;
    if (isRail && r.left - box.left < box.width / 3) inset.left = Math.max(inset.left, r.right - box.left);
    else if (!isRail && r.top - box.top < box.height / 3) inset.top = Math.max(inset.top, r.bottom - box.top);
  }
  // Never let overlays claim more than a third of the view in either axis.
  inset.left = Math.min(inset.left, box.width / 3);
  inset.top = Math.min(inset.top, box.height / 3);
  return inset;
}

// Set once the user zooms or pans by hand; while false, the map re-fits
// itself whenever the canvas changes size (window resize, phone rotation,
// side panel opening/closing).
let viewAdjustedByUser = false;
function fitToView() {
  viewAdjustedByUser = false;
  applyView("fit");
}

function zoomBy(factor: number, anchor?: { x: number; y: number }) {
  if (!viewport || !app) return;
  viewAdjustedByUser = true;
  const centerX = anchor?.x ?? app.screen.width / 2;
  const centerY = anchor?.y ?? app.screen.height / 2;
  const worldX = (centerX - viewport.x) / viewport.scale.x;
  const worldY = (centerY - viewport.y) / viewport.scale.y;
  const newScale = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, viewport.scale.x * factor));
  viewport.scale.set(newScale);
  viewport.x = centerX - worldX * newScale;
  viewport.y = centerY - worldY * newScale;
  zoomPercent.value = Math.round(newScale * 100);
}

async function handleMapUpload(event: Event) {
  const input = event.target as HTMLInputElement;
  const file = input.files?.[0];
  if (!file || !scene.value) return;
  uploadError.value = null;
  mapUploading.value = true;
  try {
    await uploadSceneMap(scene.value.id, file);
  } catch (err) {
    uploadError.value = err instanceof Error ? err.message : "Upload failed";
  } finally {
    mapUploading.value = false;
    input.value = "";
  }
}

onMounted(async () => {
  scene.value = await api.get(`/scenes/${props.id}`);
  if (!scene.value) return;
  partyCharacters.value = await api.get<CharacterSheet[]>(`/campaigns/${scene.value.campaignId}/characters`);
  combat.value = await api.get<CombatEncounterWithParticipants | null>(`/scenes/${props.id}/combat`);
  campaignScenes.value = await api.get<SceneListItem[]>(`/campaigns/${scene.value.campaignId}/scenes`);
  if (scene.value.role === "gm") {
    const pollStorage = async () => {
      try {
        storageHealth.value = await api.get<StorageHealth>("/system/storage");
      } catch {
        // Non-critical - a failed poll just means the banner stays as it
        // was, not worth surfacing its own error.
      }
    };
    void pollStorage();
    storagePoll = setInterval(pollStorage, 60_000);
  }
  if (scene.value.role !== "gm") {
    const campaignId = scene.value.campaignId;
    // "Accessible" here is token-based (see GET /campaigns/:id/scenes),
    // not campaigns.currentSceneId, so this can't just listen for the
    // campaign presence socket's session:updated event instead - a GM
    // moving/recreating a player's token is a different signal than the
    // GM's own "active scene" pointer. 8s (was 2s) trades a little
    // redirect latency for a lot fewer requests; a moved player still
    // notices well within one turn.
    playerScenePoll = setInterval(async () => {
      try {
        const accessible = await api.get<Scene[]>(`/campaigns/${campaignId}/scenes`);
        const nextScene = accessible.find((candidate) => candidate.id !== props.id);
        if (nextScene) {
          enteringSceneName.value = nextScene.name;
          window.setTimeout(() => window.location.assign(`/scenes/${nextScene.id}/play`), 850);
        } else if (!accessible.some((candidate) => candidate.id === props.id)) {
          window.location.assign(`/campaigns/${campaignId}/game`);
        }
      } catch { /* transient polling failures should not interrupt play */ }
    }, 8000);
  }
  {
    const campaignId = scene.value.campaignId;
    partyCharactersPoll = setInterval(async () => {
      try {
        partyCharacters.value = await api.get<CharacterSheet[]>(`/campaigns/${campaignId}/characters`);
        if (scene.value?.role === "gm") campaignScenes.value = await api.get<SceneListItem[]>(`/campaigns/${campaignId}/scenes`);
      } catch { /* transient polling failures should not interrupt play */ }
    }, 15_000);
  }
  monsterCompendium.value = await api.get<CompendiumEntry[]>(`/compendium?type=monster`);
  campaignNpcs.value = await api.get<(Npc | PublicNpc)[]>(`/campaigns/${scene.value.campaignId}/npcs`);
  droppedItems.value = await api.get<DroppedItem[]>(`/scenes/${props.id}/dropped-items`);
  mapAssets.value = await api.get<SceneMapAsset[]>(`/scenes/${props.id}/map-assets`);
  sceneChecks.value = await api.get<SceneCheckView[]>(`/scenes/${props.id}/checks`).catch(() => []);
  void loadQuests();

  await nextTick();
  if (!canvasContainer.value) return;

  app = new Application();
  await app.init({
    resizeTo: canvasContainer.value,
    backgroundColor: 0x1c1f28,
    antialias: true,
    // Render at the screen's real pixel density (capped - a 3x phone
    // would triple the fill cost for little visible gain) and let Pixi
    // keep the canvas's CSS size equal to its container.
    resolution: Math.min(window.devicePixelRatio || 1, 2),
    autoDensity: true,
  });
  canvasContainer.value.appendChild(app.canvas);

  viewport = new Container();
  gridLayer = new Graphics();
  mapAssetLayer = new Container();
  mapAssetLayer.sortableChildren = true;
  mapAssetTransformLayer = new Container();
  mapAssetTransformLayer.eventMode = "passive";
  tokenLayer = new Container();
  fogLayer = new Graphics();
  fogBlur = new BlurFilter({ strength: 22, quality: 2 });
  actionLayer = new Graphics();
  wallLayer = new Graphics();
  measureLayer = new Graphics();
  pingLayer = new Container();
  itemLayer = new Container();
  // These layers are purely visual - grid lines, fog-of-war fills, action-
  // range highlights, wall strokes, the measuring line, ping ripples. None
  // of them ever attach their own pointer listeners; wall selection, fog
  // dragging, measuring and pinging are all driven by the stage-level
  // pointerdown handler below via gridPointFromEvent(event), not by
  // clicking these Graphics objects directly. Left at Pixi's default
  // eventMode, a *filled* Graphics shape (fogLayer's cell rects above all,
  // but potentially any of these) still passes hit-testing on its own
  // geometry once the stage is eventMode "static" - and since fogLayer
  // renders above tokenLayer, an unexplored fog tile would silently win
  // every hit test over the token underneath it, making tokens completely
  // unclickable wherever fog (or these other overlays) happens to cover
  // them. eventMode "none" removes them from hit-testing entirely so
  // clicks fall through to the interactive token/item sprites beneath.
  for (const layer of [gridLayer, fogLayer, actionLayer, wallLayer, measureLayer, pingLayer]) layer.eventMode = "none";
  viewport.addChild(gridLayer, mapAssetLayer, tokenLayer, itemLayer, fogLayer, actionLayer, wallLayer, measureLayer, pingLayer, mapAssetTransformLayer);
  app.stage.addChild(viewport);
  app.ticker.add(updateAssetTransformOverlay);
  app.stage.eventMode = "static";
  app.stage.hitArea = app.screen;
  app.renderer.on("resize", () => {
    if (app) app.stage.hitArea = app.screen;
  });

  onKeyDown = (e: KeyboardEvent) => {
    if (e.code === "Space") {
      spaceHeld = true;
      return;
    }
    const target = e.target as HTMLElement | null;
    // A focused checkbox/radio/button isn't "typing" - Escape (to cancel a
    // pending action or close a panel) and the tool-switch shortcuts should
    // still work right after clicking one, only text entry should block them.
    const NON_TEXT_INPUT_TYPES = new Set(["checkbox", "radio", "button", "submit", "range", "color"]);
    const typing =
      !!target &&
      ((target.tagName === "INPUT" && !NON_TEXT_INPUT_TYPES.has((target as HTMLInputElement).type)) ||
        target.tagName === "TEXTAREA" ||
        target.isContentEditable);
    if (typing) return;

    if (assetGesture && e.key === "Escape") {
      restoreAssetGesture();
      return;
    }

    if (placement.value) {
      if (e.key === "Escape") {
        stopPlacement();
        return;
      }
      const key = e.key.toLowerCase();
      if (key === "r") {
        placement.value.rotation += (e.shiftKey ? -1 : 1) * (Math.PI / 12); // 15°
        updatePlacementGhostVisual();
        return;
      }
      if (key === "h") {
        placement.value.flipH = !placement.value.flipH;
        updatePlacementGhostVisual();
        return;
      }
      if (key === "v") {
        placement.value.flipV = !placement.value.flipV;
        updatePlacementGhostVisual();
        return;
      }
      if (e.key === "[") {
        placement.value.scale = Math.max(0.1, Math.round((placement.value.scale - 0.1) * 10) / 10);
        updatePlacementGhostVisual();
        return;
      }
      if (e.key === "]") {
        placement.value.scale = Math.min(10, Math.round((placement.value.scale + 0.1) * 10) / 10);
        updatePlacementGhostVisual();
        return;
      }
    }

    const selectedAsset = selectedMapAsset.value;
    if (selectedAsset && scene.value?.role === "gm") {
      const key = e.key.toLowerCase();
      if ((e.ctrlKey || e.metaKey) && key === "d") {
        e.preventDefault();
        if (!selectedAsset.locked) void duplicateMapAsset(selectedAsset);
        return;
      }
      if ((e.key === "Delete" || e.key === "Backspace") && !selectedAsset.locked) {
        e.preventDefault(); void deleteMapAsset(selectedAsset); return;
      }
      if (key === "h" && !selectedAsset.locked) { void patchMapAsset(selectedAsset, { flipH: !selectedAsset.flipH }); return; }
      if (key === "v" && !selectedAsset.locked) { void patchMapAsset(selectedAsset, { flipV: !selectedAsset.flipV }); return; }
      if (key === "r" && !selectedAsset.locked) { void patchMapAsset(selectedAsset, { rotation: selectedAsset.rotation + Math.PI / 12 }); return; }
      if (["arrowleft", "arrowright", "arrowup", "arrowdown"].includes(key) && !selectedAsset.locked) {
        e.preventDefault();
        const step = e.shiftKey ? 1 : scene.value.snapToGrid ? 1 : 0.1;
        const dx = key === "arrowleft" ? -step : key === "arrowright" ? step : 0;
        const dy = key === "arrowup" ? -step : key === "arrowdown" ? step : 0;
        void patchMapAsset(selectedAsset, { x: Math.round((selectedAsset.x + dx) * 100) / 100, y: Math.round((selectedAsset.y + dy) * 100) / 100 });
        return;
      }
    }

    if (e.key === "Escape" && (openCheck.value || checkEditor.value)) {
      closeCheckPopover();
      checkEditor.value = null;
      return;
    }
    // Map shortcuts are off while a check popover is open; Enter rolls even
    // if focus has wandered off the Roll button (e.g. back onto the map).
    if (openCheck.value) {
      const onButton = target?.tagName === "BUTTON" || target?.tagName === "SELECT";
      if (e.key === "Enter" && !onButton && !checkResult.value && !checkGroupResult.value) rollOpenCheck();
      return;
    }

    if (e.key === "Escape") {
      cancelPendingAction();
      pendingWallStart = null;
      showAddToken.value = false;
      showTokenBrowser.value = false;
      showAssetsDrawer.value = false;
      showInventoryBag.value = false;
      closeCharacterSheet();
      selectedTokenId.value = null;
      selectedMapAssetId.value = null;
      clearGroupSelection();
      selectedWallIndex.value = null;
      drawWalls();
      if (aligning.value) stopAlign(false);
      return;
    }
    if (e.key === "Delete" && selectedWallIndex.value !== null && scene.value?.role === "gm") {
      void deleteSelectedWall();
      return;
    }
    if (e.key.toLowerCase() === "t" && scene.value?.role === "gm") {
      showTokenBrowser.value = true;
      return;
    }
    const tool = visibleTools.value.find((t) => t.key === e.key.toLowerCase());
    if (tool) {
      mode.value = tool.id;
      pendingWallStart = null;
    }
  };
  onKeyUp = (e: KeyboardEvent) => {
    if (e.code === "Space") spaceHeld = false;
  };
  window.addEventListener("keydown", onKeyDown);
  window.addEventListener("keyup", onKeyUp);

  watch(mode, (m) => {
    if (m !== "wall" && selectedWallIndex.value !== null) {
      selectedWallIndex.value = null;
      drawWalls();
    }
    if (!canvasContainer.value) return;
    const cursors: Record<Mode, string> = { select: "default", pan: "grab", measure: "crosshair", ping: "crosshair", wall: "crosshair", fog: "crosshair", check: "copy" };
    canvasContainer.value.style.cursor = cursors[m];
  });

  watch(previewAsPlayer, drawFog);

  const onWheel = (e: WheelEvent) => {
    e.preventDefault();
    const rect = app!.canvas.getBoundingClientRect();
    zoomBy(e.deltaY < 0 ? 1.1 : 1 / 1.1, { x: e.clientX - rect.left, y: e.clientY - rect.top });
  };
  app.canvas.addEventListener("wheel", onWheel, { passive: false });
  app.canvas.addEventListener("mousedown", (e) => {
    if (e.button === 1) e.preventDefault(); // stop the browser's middle-click autoscroll icon
  });

  function gridPointFromEvent(event: { getLocalPosition: (target: Container) => { x: number; y: number } }) {
    const local = event.getLocalPosition(viewport!);
    const s = scene.value!;
    return {
      x: (local.x - s.gridOffsetX) / s.gridSize,
      y: (local.y - s.gridOffsetY) / s.gridSize,
      pixelX: local.x,
      pixelY: local.y,
    };
  }

  app.stage.on("pointerdown", (event) => {
    if (!scene.value || pinching) return;

    if (placement.value) {
      if (event.button === 2) {
        stopPlacement();
        return;
      }
      const point = gridPointFromEvent(event);
      void commitPlacement(point.x, point.y);
      return;
    }

    if (event.button === 2 && pendingAction.value) {
      cancelPendingAction();
      return;
    }

    if (event.button === 1 || (mode.value === "select" && spaceHeld) || mode.value === "pan") {
      isPanning = true;
      panStart = { x: event.global.x - viewport!.x, y: event.global.y - viewport!.y };
      return;
    }

    const point = gridPointFromEvent(event);

    if (pendingAction.value?.stage === "choose-position") {
      chooseActionDestination(point.x, point.y);
      return;
    }

    if (mode.value === "wall" && scene.value.role === "gm") {
      if (!pendingWallStart) {
        const hit = findWallNear(point.x, point.y);
        if (hit !== null) {
          selectedWallIndex.value = selectedWallIndex.value === hit ? null : hit;
          drawWalls();
          return;
        }
        selectedWallIndex.value = null;
        pendingWallStart = { x: Math.round(point.x), y: Math.round(point.y) };
      } else {
        const snapped = { x: Math.round(point.x), y: Math.round(point.y) };
        const newWall: Wall = { x1: pendingWallStart.x, y1: pendingWallStart.y, x2: snapped.x, y2: snapped.y, type: newWallType.value, doorOpen: false };
        pendingWallStart = null;
        void patchWalls([...scene.value.walls, newWall]);
      }
    } else if (mode.value === "measure") {
      measureStart = { x: point.pixelX, y: point.pixelY };
    } else if (mode.value === "fog" && scene.value.role === "gm") {
      fogDragStart = { x: point.x, y: point.y, pixelX: point.pixelX, pixelY: point.pixelY };
    } else if (mode.value === "check" && scene.value.role === "gm") {
      openCheckEditor(null, Math.floor(point.x), Math.floor(point.y));
    } else if (mode.value === "ping") {
      socket?.send({ type: "ping", x: Math.round(point.x), y: Math.round(point.y) });
    } else if (mode.value === "select") {
      // A door is clickable straight from Select mode, GM only - no need
      // to switch to the Walls tool just to let people in or out.
      const hit = scene.value.role === "gm" ? findWallNear(point.x, point.y) : null;
      const hitWall = hit !== null ? scene.value.walls[hit] : null;
      if (hitWall && (hitWall.type ?? "solid") === "door") {
        void toggleDoor(hit!);
        return;
      }
      selectedTokenId.value = null; // clicked empty space - deselect
      // A shift-click that misses every asset shouldn't wipe an in-progress
      // group selection - only a plain click clears it.
      if (!(event as any).shiftKey) {
        selectedMapAssetId.value = null;
        clearGroupSelection();
      }
      // This handler only ever sees clicks that missed every token (a
      // token's own pointerdown stops propagation before it reaches here -
      // see renderToken), so a plain left-click-drag on empty map space is
      // free to pan, same as the Pan tool or middle-click already did.
      isPanning = true;
      panStart = { x: event.global.x - viewport!.x, y: event.global.y - viewport!.y };
    }
  });

  app.stage.on("pointermove", (event) => {
    if (pinching) return;
    if (assetGesture && viewport && scene.value) {
      const asset = mapAssets.value.find((candidate) => candidate.id === assetGesture!.assetId);
      if (!asset) return;
      const point = event.getLocalPosition(viewport);
      const startCenter = assetPixelCenter({ ...asset, x: assetGesture.start.x, y: assetGesture.start.y });
      if (assetGesture.kind === "move") {
        const next = assetGridPosition(startCenter.x + point.x - assetGesture.pointerX, startCenter.y + point.y - assetGesture.pointerY);
        asset.x = next.x; asset.y = next.y;
        assetTransformReadout.value = `${(asset.x * scene.value.feetPerCell).toFixed(1)} ft, ${(asset.y * scene.value.feetPerCell).toFixed(1)} ft`;
        if (assetGesture.groupStarts) {
          const dx = next.x - assetGesture.start.x;
          const dy = next.y - assetGesture.start.y;
          for (const [otherId, otherStart] of assetGesture.groupStarts) {
            const other = mapAssets.value.find((a) => a.id === otherId);
            if (!other) continue;
            other.x = otherStart.x + dx;
            other.y = otherStart.y + dy;
            renderMapAsset(other);
          }
        }
      } else if (assetGesture.kind === "rotate") {
        let rotation = assetGesture.start.rotation + Math.atan2(point.y - startCenter.y, point.x - startCenter.x) - assetGesture.startAngle;
        if (event.shiftKey) rotation = Math.round(rotation / (Math.PI / 12)) * (Math.PI / 12);
        asset.rotation = rotation;
        assetTransformReadout.value = `${Math.round(rotation * 180 / Math.PI)}°`;
      } else {
        const handle = assetGesture.handle!;
        const cos = Math.cos(-assetGesture.start.rotation), sin = Math.sin(-assetGesture.start.rotation);
        const dx = point.x - startCenter.x, dy = point.y - startCenter.y;
        const localX = dx * cos - dy * sin, localY = dx * sin + dy * cos;
        const startW = assetGesture.baseWidth * assetGesture.start.scaleX;
        const startH = assetGesture.baseHeight * assetGesture.start.scaleY;
        const sx = handle.includes("e") ? 1 : handle.includes("w") ? -1 : 0;
        const sy = handle.includes("s") ? 1 : handle.includes("n") ? -1 : 0;
        const anchorX = sx ? -sx * startW / 2 : 0;
        const anchorY = sy ? -sy * startH / 2 : 0;
        let width = sx ? Math.max(6, Math.abs(localX - anchorX)) : startW;
        let height = sy ? Math.max(6, Math.abs(localY - anchorY)) : startH;
        const ratio = startW / Math.max(1, startH);
        if (assetAspectLocked.value) {
          if (sx && sy) {
            if (width / height > ratio) height = width / ratio; else width = height * ratio;
          } else if (sx) height = width / ratio;
          else if (sy) width = height * ratio;
        }
        if (scene.value.snapToGrid) {
          if (sx) width = Math.max(6, Math.round(width / scene.value.gridSize) * scene.value.gridSize);
          if (sy) height = Math.max(6, Math.round(height / scene.value.gridSize) * scene.value.gridSize);
          if (assetAspectLocked.value) { if (sx) height = width / ratio; else width = height * ratio; }
        }
        const dragX = sx ? anchorX + sx * width : 0;
        const dragY = sy ? anchorY + sy * height : 0;
        const centerLocalX = sx ? (anchorX + dragX) / 2 : 0;
        const centerLocalY = sy ? (anchorY + dragY) / 2 : 0;
        const rcos = Math.cos(assetGesture.start.rotation), rsin = Math.sin(assetGesture.start.rotation);
        const center = assetGridPosition(startCenter.x + centerLocalX * rcos - centerLocalY * rsin, startCenter.y + centerLocalX * rsin + centerLocalY * rcos, false);
        asset.x = center.x; asset.y = center.y;
        asset.scaleX = Math.max(0.05, Math.min(50, width / assetGesture.baseWidth));
        asset.scaleY = Math.max(0.05, Math.min(50, height / assetGesture.baseHeight));
        assetTransformReadout.value = `${(width / scene.value.gridSize * scene.value.feetPerCell).toFixed(1)} × ${(height / scene.value.gridSize * scene.value.feetPerCell).toFixed(1)} ft`;
      }
      renderMapAsset(asset);
      return;
    }
    if (placement.value && placementGhost && viewport && scene.value) {
      const point = gridPointFromEvent(event);
      const gx = placement.value.snap ? Math.round(point.x) : point.x;
      const gy = placement.value.snap ? Math.round(point.y) : point.y;
      const p = cellToPixel(gx, gy);
      placementGhost.x = p.x + scene.value.gridSize / 2;
      placementGhost.y = p.y + scene.value.gridSize / 2;
      return;
    }
    if (isPanning && viewport) {
      // Only an actual drag counts as the user taking over the camera - a
      // plain click on empty map space must not switch off auto-fit.
      viewAdjustedByUser = true;
      viewport.x = event.global.x - panStart.x;
      viewport.y = event.global.y - panStart.y;
      return;
    }
    if (dragTarget && viewport) {
      const local = event.getLocalPosition(viewport);
      dragTarget.x = local.x;
      dragTarget.y = local.y;
      dragMoved = true;
      return;
    }
    if (mode.value === "measure" && measureStart && measureLayer && scene.value) {
      const local = event.getLocalPosition(viewport!);
      const gridSize = scene.value.gridSize;
      const dx = (local.x - measureStart.x) / gridSize;
      const dy = (local.y - measureStart.y) / gridSize;
      const distance = Math.round(Math.hypot(dx, dy) * scene.value.feetPerCell);
      measureText.value = `${distance} ft`;
      measureLayer.clear();
      measureLayer.setStrokeStyle({ width: 3, color: 0xc9a15a });
      measureLayer.moveTo(measureStart.x, measureStart.y).lineTo(local.x, local.y).stroke();
    }
    if (mode.value === "fog" && fogDragStart && measureLayer) {
      const local = event.getLocalPosition(viewport!);
      measureLayer.clear();
      const color = fogSubMode.value === "reveal" ? 0x6ac47a : 0x0a0b0f;
      measureLayer
        .rect(
          Math.min(fogDragStart.pixelX, local.x),
          Math.min(fogDragStart.pixelY, local.y),
          Math.abs(local.x - fogDragStart.pixelX),
          Math.abs(local.y - fogDragStart.pixelY),
        )
        .fill({ color, alpha: 0.25 })
        .stroke({ width: 2, color });
    }
  });

  const endDrag = () => {
    if (!dragTarget || !dragTokenId || !scene.value || !socket) {
      dragTarget = null;
      dragTokenId = null;
      return;
    }
    if (dragMoved) {
      const { gridSize, gridOffsetX, gridOffsetY, snapToGrid } = scene.value;
      const rawX = (dragTarget.x - gridOffsetX - gridSize / 2) / gridSize;
      const rawY = (dragTarget.y - gridOffsetY - gridSize / 2) / gridSize;
      const gx = snapToGrid ? Math.round(rawX) : Math.round(rawX * 100) / 100;
      const gy = snapToGrid ? Math.round(rawY) : Math.round(rawY * 100) / 100;
      const movedTokenId = dragTokenId;
      const priorX = scene.value.tokens.find((t) => t.id === movedTokenId)?.x;
      const priorY = scene.value.tokens.find((t) => t.id === movedTokenId)?.y;
      socket.send({ type: "token:move", tokenId: movedTokenId, x: gx, y: gy });
      // A rejected move (e.g. a wall blocking a player) never gets a
      // token:moved confirmation - the dragged sprite would otherwise be
      // left visually sitting at the invalid drop point forever. If the
      // underlying data position hasn't changed shortly after, snap the
      // sprite back to it.
      setTimeout(() => {
        const token = scene.value?.tokens.find((t) => t.id === movedTokenId);
        if (token && token.x === priorX && token.y === priorY) renderToken(token);
      }, 400);
    }
    dragTarget = null;
    dragTokenId = null;
  };
  const endMeasure = () => {
    measureStart = null;
    measureText.value = "";
    measureLayer?.clear();
  };
  const endPan = () => {
    isPanning = false;
  };
  const endFogDrag = (event: { getLocalPosition: (target: Container) => { x: number; y: number } }) => {
    if (!fogDragStart || !scene.value || !viewport) return;
    const local = event.getLocalPosition(viewport);
    const gx = (local.x - scene.value.gridOffsetX) / scene.value.gridSize;
    const gy = (local.y - scene.value.gridOffsetY) / scene.value.gridSize;
    void applyFogRect(fogDragStart.x, fogDragStart.y, gx, gy, fogSubMode.value === "reveal");
    fogDragStart = null;
    measureLayer?.clear();
  };
  app.stage.on("pointerup", (event) => {
    if (assetGesture) void commitAssetGesture();
    endDrag();
    endMeasure();
    endPan();
    endFogDrag(event);
  });
  app.stage.on("pointerupoutside", (event) => {
    if (assetGesture) void commitAssetGesture();
    endDrag();
    endMeasure();
    endPan();
    endFogDrag(event);
  });

  // Two-finger pinch zoom + pan for touch screens. The pointerdown listener
  // runs in the capture phase on the canvas's container, so it sees the
  // second finger before Pixi does and can keep it away from the token/stage
  // handlers entirely. Pixi listens for moves/ups on document/window, so
  // those are filtered by the `pinching` guard in the stage handlers above.
  const touchPoints = new Map<number, { x: number; y: number }>();
  let pinchLast: { dist: number; midX: number; midY: number } | null = null;
  const canvasPoint = (e: PointerEvent) => {
    const rect = app!.canvas.getBoundingClientRect();
    return { x: e.clientX - rect.left, y: e.clientY - rect.top };
  };
  const pinchMetrics = () => {
    const [a, b] = [...touchPoints.values()];
    return { dist: Math.max(1, Math.hypot(a.x - b.x, a.y - b.y)), midX: (a.x + b.x) / 2, midY: (a.y + b.y) / 2 };
  };
  const onPinchPointerDown = (e: PointerEvent) => {
    if (e.pointerType !== "touch") return;
    touchPoints.set(e.pointerId, canvasPoint(e));
    if (touchPoints.size < 2) return;
    // An asset drag/rotate/resize in progress wins over a pinch - aborting
    // it half-way would leave the asset at a half-applied transform.
    if (assetGesture) return;
    e.stopPropagation();
    if (!pinching) {
      pinching = true;
      // Abandon whatever the first finger started.
      isPanning = false;
      if (dragTarget && dragTokenId) {
        const token = scene.value?.tokens.find((t) => t.id === dragTokenId);
        dragTarget = null;
        dragTokenId = null;
        dragMoved = false;
        if (token) renderToken(token);
      }
      endMeasure();
      fogDragStart = null;
      measureLayer?.clear();
    }
    if (touchPoints.size === 2) pinchLast = pinchMetrics();
  };
  const onPinchPointerMove = (e: PointerEvent) => {
    if (!touchPoints.has(e.pointerId)) return;
    touchPoints.set(e.pointerId, canvasPoint(e));
    if (!pinching || touchPoints.size !== 2 || !pinchLast || !viewport) return;
    const next = pinchMetrics();
    viewport.x += next.midX - pinchLast.midX;
    viewport.y += next.midY - pinchLast.midY;
    zoomBy(next.dist / pinchLast.dist, { x: next.midX, y: next.midY });
    pinchLast = next;
  };
  const onPinchPointerUp = (e: PointerEvent) => {
    if (!touchPoints.delete(e.pointerId)) return;
    if (touchPoints.size === 2) pinchLast = pinchMetrics();
    else pinchLast = null;
    // Stay in pinch mode until every finger is up, so lifting one finger
    // doesn't turn the remaining one into an accidental pan or click.
    if (touchPoints.size === 0) pinching = false;
  };
  const pinchTarget = canvasContainer.value!;
  pinchTarget.addEventListener("pointerdown", onPinchPointerDown, { capture: true });
  window.addEventListener("pointermove", onPinchPointerMove, { capture: true });
  window.addEventListener("pointerup", onPinchPointerUp, { capture: true });
  window.addEventListener("pointercancel", onPinchPointerUp, { capture: true });
  pinchCleanup = () => {
    pinchTarget.removeEventListener("pointerdown", onPinchPointerDown, { capture: true });
    window.removeEventListener("pointermove", onPinchPointerMove, { capture: true });
    window.removeEventListener("pointerup", onPinchPointerUp, { capture: true });
    window.removeEventListener("pointercancel", onPinchPointerUp, { capture: true });
    pinching = false;
  };

  drawGrid();
  drawWalls();
  drawFog();
  await loadMapImage();
  for (const token of scene.value.tokens) renderToken(token);
  for (const item of droppedItems.value) renderDroppedItem(item);
  for (const check of sceneChecks.value) renderSceneCheck(check);
  for (const mapAsset of mapAssets.value) renderMapAsset(mapAsset);
  // The sprites are created after the first mask draw, so apply current
  // LOS once more to prevent explored terrain leaking entities on load.
  drawFog();
  await nextTick();
  await new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
  if (canvasContainer.value && app) {
    app.renderer.resize(canvasContainer.value.clientWidth, canvasContainer.value.clientHeight);
  }
  fitToView();

  // Pixi's resizeTo only listens for window resizes; the canvas's box also
  // changes when the layout does (side panel, rotation, mobile browser
  // toolbars), which left the drawing buffer at a stale size.
  if (canvasContainer.value && typeof ResizeObserver !== "undefined") {
    canvasResizeObserver = new ResizeObserver(() => {
      const el = canvasContainer.value;
      if (!el || !app || el.clientWidth === 0 || el.clientHeight === 0) return;
      if (app.screen.width === el.clientWidth && app.screen.height === el.clientHeight) return;
      // Keep whatever was at the centre of the view at the centre.
      const oldCx = app.screen.width / 2, oldCy = app.screen.height / 2;
      app.renderer.resize(el.clientWidth, el.clientHeight);
      if (!viewAdjustedByUser) applyView("fit");
      else if (viewport) {
        viewport.x += el.clientWidth / 2 - oldCx;
        viewport.y += el.clientHeight / 2 - oldCy;
      }
    });
    canvasResizeObserver.observe(canvasContainer.value);
  }

  socket = new GameSocket(props.id);
  socket.onEvent(handleEvent);
  socket.onStatus((status) => {
    connectionStatus.value = status;
    // A reconnect rejoins the room but doesn't replay whatever broadcasts
    // (token moves, HP changes, dropped items) happened while offline -
    // refetch the live state to close that gap. Skip the very first "open"
    // right after mount, which isn't a reconnect.
    if (status === "open" && hasConnectedOnce) void refetchAfterReconnect();
    if (status === "open") hasConnectedOnce = true;
  });
});

// A single top-level onBeforeUnmount, not one nested inside onMounted's
// async callback - Vue can only associate lifecycle hooks with the
// component instance when they're registered synchronously during setup()
// (or synchronously within another hook), and onMounted's callback here is
// async with awaits before this point, so a nested onBeforeUnmount call
// would silently fail to attach (Vue warns "no active component instance")
// and these listeners would leak on every scene navigation.
onBeforeUnmount(() => {
  cancelAnimationFrame(checkPopoverRaf);
  canvasResizeObserver?.disconnect();
  if (playerScenePoll) clearInterval(playerScenePoll);
  if (storagePoll) clearInterval(storagePoll);
  if (partyCharactersPoll) clearInterval(partyCharactersPoll);
  if (checkRollTimer) clearTimeout(checkRollTimer);
  if (sceneListRefreshTimer) clearTimeout(sceneListRefreshTimer);
  socket?.close();
  app?.destroy(true, { children: true });
  if (onKeyDown) window.removeEventListener("keydown", onKeyDown);
  if (onKeyUp) window.removeEventListener("keyup", onKeyUp);
  pinchCleanup?.();
  cancelAnimationFrame(alignRaf);
  cancelAnimationFrame(tokenToolbarRaf);
  cancelAnimationFrame(wallNodeRaf);
  window.removeEventListener("pointermove", onAlignDragMove);
  window.removeEventListener("pointerup", onAlignDragUp);
  window.removeEventListener("pointermove", onWallNodeMouseMove);
  window.removeEventListener("pointerup", onWallNodeMouseUp);
});

function sendChat() {
  if (!chatText.value.trim() || !socket) return;
  socket.send({ type: "chat:message", text: chatText.value });
  chatText.value = "";
}

function rollDice(expression: string) {
  socket?.send({ type: "dice:roll", expression, mode: rollMode.value });
}

// Folds a multi-action penalty into a single combined modifier rather than
// appending a second +/- term - the dice parser (apps/server/src/rules/
// dice.ts) only recognizes one optional [+-]\d+ modifier per expression, so
// "1d20+7" plus a -5 penalty must become "1d20+2", not "1d20+7-5" (which
// wouldn't parse at all). Expressions the simple `NdM[+-]X` shape doesn't
// match are left untouched rather than guessed at.
function applyRollPenalty(expression: string, penalty: number): string {
  if (penalty === 0) return expression;
  const match = expression.trim().match(/^(\d+d\d+)([+-]\d+)?$/i);
  if (!match) return expression;
  const modifier = (match[2] ? Number(match[2]) : 0) + penalty;
  return `${match[1]}${modifier >= 0 ? "+" : ""}${modifier}`;
}

function attackMessage(attackerTokenId: string, targetTokenId: string, attack: AttackOption) {
  return {
    type: "combat:attack" as const,
    attackerTokenId,
    targetTokenId,
    ...(attack.kind === "weapon" ? { weaponItemId: attack.key } : { actionName: attack.key }),
    mode: actionRollMode.value,
  };
}

function sendAttack() {
  if (!selectedToken.value || !targetedToken.value || !selectedAttack.value) return;
  if (!canAct.value || (scene.value?.role !== "gm" && combat.value && selectedToken.value.id !== activeCombatantTokenId.value)) {
    log.value.push({ kind: "error", message: "Wait for your turn." });
    return;
  }
  const attackAction = QUICK_ACTIONS.find((action) => action.label === "Attack")!;
  if (scene.value?.role !== "gm" && !canAffordAction(attackAction)) return;
  socket?.send(attackMessage(selectedToken.value.id, targetedToken.value.id, selectedAttack.value));
  spendAction(attackAction);
}

// Ability check, skill check or saving throw for the selected token; the
// server works out the bonus from the sheet or stat block.
const checkPreviewBonus = computed(() => {
  const token = selectedToken.value;
  if (!token) return null;
  const character = characterForToken(token);
  if (character) {
    if (checkKind.value === "save") return character.computed.savingThrowBonuses[checkAbility.value] ?? null;
    if (checkKind.value === "skill") return character.computed.skillBonuses[checkSkill.value] ?? null;
    return character.computed.abilityModifiers[checkAbility.value] ?? null;
  }
  const data = selectedTokenMonster.value?.data as { abilities?: Record<string, number>; savingThrows?: Record<string, number>; skills?: Record<string, number> } | undefined;
  if (!data) return null;
  const ability = checkKind.value === "skill" ? SKILLS[checkSkill.value] : checkAbility.value;
  const mod = abilityModifier(data.abilities?.[ability] ?? 10);
  if (checkKind.value === "save") return data.savingThrows?.[ability] ?? mod;
  if (checkKind.value === "skill") return data.skills?.[checkSkill.value] ?? mod;
  return mod;
});
function sendCheck() {
  const token = selectedToken.value;
  if (!token) return;
  const kind = checkKind.value;
  const ability = kind === "skill" ? SKILLS[checkSkill.value] : checkAbility.value;
  const label = kind === "skill" ? `${skillLabel(checkSkill.value)} check` : kind === "save" ? `${abilityLabel(ability)} saving throw` : `${abilityLabel(ability)} check`;
  socket?.send({
    type: "check:roll",
    tokenId: token.id,
    label,
    ability,
    ...(kind === "skill" ? { skill: checkSkill.value } : {}),
    savingThrow: kind === "save",
    mode: actionRollMode.value,
  });
}

// GM damage or healing from outside an attack (traps, spells, potions) on
// the selected token - a weapon hit's damage is applied by the server as
// part of the attack itself. Plain numbers work as well as dice.
function sendGmDamage(healing: boolean) {
  const token = selectedToken.value;
  if (!token || !gmDamageExpression.value.trim()) return;
  socket?.send({
    type: "combat:damage",
    targetTokenId: token.id,
    expression: gmDamageExpression.value.trim(),
    ...(!healing && gmDamageType.value ? { damageType: gmDamageType.value } : {}),
    healing,
  });
}

async function handleAddToken() {
  if (!scene.value) return;
  const character = partyCharacters.value.find((c) => c.id === newTokenCharacterId.value);
  const center = screenCenterWorld();
  const target = worldToGridCell(center.x, center.y);
  const free = findEmptyCell(target.x, target.y);
  await api.post(`/scenes/${scene.value.id}/tokens`, {
    name: character?.name ?? newTokenName.value,
    characterId: character?.id ?? null,
    ownerUserId: character?.ownerUserId ?? null,
    image: character?.image ?? null,
    gmOnly: newTokenGmOnly.value,
    visionRadius: newTokenVisionRadius.value,
    x: free.x,
    y: free.y,
  });
  newTokenName.value = "";
  newTokenCharacterId.value = null;
  newTokenGmOnly.value = false;
  newTokenVisionRadius.value = 6;
  showAddToken.value = false;
  // Re-fetch so the new token (and its id) shows up; the WS token:created
  // broadcast will keep everyone else in sync going forward.
  scene.value = await api.get(`/scenes/${scene.value.id}`);
  for (const token of scene.value!.tokens) renderToken(token);
}

async function uploadSceneMap(sceneId: string, file: File) {
  const formData = new FormData();
  formData.append("file", file);
  const response = await fetch(apiUrl(`/scenes/${sceneId}/map`), { method: "POST", body: formData, credentials: "include" });
  const body = await response.json();
  if (!response.ok) throw new Error(body.error ?? body.message ?? "Upload failed");

  if (scene.value?.id === sceneId) {
    scene.value.mapImage = body.mapImage;
    await loadMapImage();
    fitToView();
  }
  return body.mapImage as string;
}

async function handleCreateScene() {
  if (!scene.value || !newSceneName.value.trim()) return;
  const created = await api.post<Scene>(`/campaigns/${scene.value.campaignId}/scenes`, { name: newSceneName.value });
  newSceneName.value = "";
  showCreateScene.value = false;
  pendingMapUploadSceneId.value = created.id;
  showMapUploadPrompt.value = true;
}

async function skipMapUploadForNewScene() {
  const sceneId = pendingMapUploadSceneId.value;
  showMapUploadPrompt.value = false;
  pendingMapUploadSceneId.value = null;
  if (!sceneId) return;
  await router.push({ name: "game", params: { id: sceneId } });
}

async function goToNewSceneAndUpload() {
  const sceneId = pendingMapUploadSceneId.value;
  showMapUploadPrompt.value = false;
  if (!sceneId) return;
  await nextTick();
  newSceneMapInput.value?.click();
}

async function handleNewSceneMapUpload(event: Event) {
  const input = event.target as HTMLInputElement;
  const file = input.files?.[0];
  const sceneId = pendingMapUploadSceneId.value;
  if (!file || !sceneId) return;

  uploadError.value = null;
  mapUploading.value = true;
  try {
    await uploadSceneMap(sceneId, file);
    pendingMapUploadSceneId.value = null;
    await router.push({ name: "game", params: { id: sceneId } });
  } catch (err) {
    uploadError.value = err instanceof Error ? err.message : "Upload failed";
  } finally {
    mapUploading.value = false;
    input.value = "";
  }
}

async function startCombat() {
  if (!scene.value) return;
  // initiative is deliberately omitted here - the server rolls 1d20 + each
  // token's real initiative bonus (see rollInitiativeFor), the same as
  // calling for initiative at a real table rather than the GM typing in
  // numbers by hand.
  const participants = scene.value.tokens.map((t) => ({ tokenId: t.id }));
  combat.value = await api.post(`/scenes/${scene.value.id}/combat`, { participants });
  showStartCombat.value = false;
}

async function nextTurn() {
  if (!scene.value) return;
  combat.value = await api.post(`/scenes/${scene.value.id}/combat/next`);
}

// Ending clears initiative and the turn order for everyone - ask first so a
// stray click mid-fight doesn't wipe it.
function confirmEndCombat() {
  if (window.confirm("End this encounter? Initiative and the turn order will be cleared.")) void endCombat();
}

async function endCombat() {
  if (!scene.value) return;
  await api.delete(`/scenes/${scene.value.id}/combat`);
  combat.value = null;
}
</script>

<template>
  <div
    v-if="scene"
    class="vtt-layout"
    :class="{ 'scenes-collapsed': scenesCollapsed, 'sidebar-collapsed': sidebarCollapsed, 'no-active-character': !activeCharacter, 'player-scene': scene.role !== 'gm' }"
  >
    <aside v-if="scene.role === 'gm'" class="vtt-scenes card" :class="{ collapsed: scenesCollapsed }">
      <div style="display: flex; align-items: center; justify-content: space-between">
        <h3 v-if="!scenesCollapsed" style="margin: 0; font-size: 0.95rem">Scenes</h3>
        <div style="display: flex; gap: 0.3rem">
          <button v-if="scene.role === 'gm' && !scenesCollapsed" class="secondary" style="padding: 0.2rem 0.5rem" @click="showCreateScene = true">+</button>
          <button class="secondary" style="padding: 0.2rem 0.5rem" :title="scenesCollapsed ? 'Expand scene list' : 'Collapse scene list'" @click="toggleScenesCollapsed">
            {{ scenesCollapsed ? "»" : "«" }}
          </button>
        </div>
      </div>
      <nav style="margin-top: 0.5rem; display: flex; flex-direction: column; gap: 0.3rem">
        <RouterLink
          v-for="s in sortedCampaignScenes"
          :key="s.id"
          class="scene-list-item"
          :class="{ active: s.id === scene.id, 'has-players': scenePlayerCount(s) > 0 }"
          :to="{ name: 'game', params: { id: s.id } }"
          :title="scenePlayersTitle(s)"
        >
          <span v-if="scenePlayerCount(s) > 0" class="scene-players-badge" :class="{ live: (s.playersOnline ?? 0) > 0 }" :aria-label="`${scenePlayerCount(s)} players here`">{{ scenePlayerCount(s) }}</span>
          <span class="scene-thumb" :style="s.mapImage ? { backgroundImage: `url(${backendAssetUrl(s.mapImage)})` } : {}">
            <span v-if="!s.mapImage" class="scene-thumb-placeholder">▦</span>
          </span>
          <span v-if="!scenesCollapsed" class="scene-thumb-label">{{ s.id === scene.id ? "★ " : "" }}{{ s.name }}</span>
        </RouterLink>
      </nav>
    </aside>

    <div v-if="enteringSceneName" class="scene-entry-transition" role="status" aria-live="assertive">
      <span>Entering</span>
      <strong>{{ enteringSceneName }}</strong>
    </div>

    <div class="vtt-header">
      <div class="vtt-breadcrumb">
        <RouterLink :to="{ name: 'campaign-detail', params: { id: scene.campaignId } }">Campaign</RouterLink>
        <span>›</span>
        <span>{{ scene.name }}</span>
      </div>
      <div class="vtt-title-row">
        <h1>{{ scene.name }}</h1>
        <span class="vtt-title-edit" aria-hidden="true">✎</span>
        <div class="vtt-header-controls">
          <span v-if="scene.role === 'gm'" class="gm-session-status"><i /> GM Table · {{ presenceUsers.length }} connected</span>
          <button v-if="scene.role === 'gm'" class="secondary" :class="{ active: previewAsPlayer }" @click="previewAsPlayer = !previewAsPlayer">◉ Player View</button>
          <span v-if="connectionStatus === 'reconnecting'" class="connection-badge reconnecting" title="Connection lost - retrying">⟳ Reconnecting…</span>
          <span v-else-if="connectionStatus === 'connecting'" class="connection-badge reconnecting" title="Connecting">⟳ Connecting…</span>
          <div v-if="presenceUsers.length" class="presence-strip" :title="presenceUsers.join(', ')">
            <span v-for="(name, i) in presenceUsers.slice(0, 5)" :key="i" class="presence-avatar">{{ name.slice(0, 2).toUpperCase() }}</span>
            <span v-if="presenceUsers.length > 5" class="presence-overflow">+{{ presenceUsers.length - 5 }}</span>
            <span class="presence-count">{{ presenceUsers.length }} online</span>
          </div>
          <!-- Grid and snap are GM settings; players just see the scale. -->
          <template v-if="scene.role === 'gm'">
            <span class="vtt-control-label">Grid</span>
            <button class="secondary scene-grid-control" title="Open Scene Settings" @click="openSceneSettings('grid')">{{ scene.feetPerCell }} ft⌄</button>
            <span class="vtt-control-label">Snap</span>
            <button class="secondary scene-grid-control" title="Open Scene Settings" @click="openSceneSettings('grid')">Snap {{ scene.snapToGrid ? "on" : "off" }}⌄</button>
          </template>
          <span v-else class="scene-scale-badge" title="Distance per grid square">1 square = {{ scene.feetPerCell }} ft</span>
          <div class="layers-header-wrap">
            <button class="secondary layers-header-button" @click="showLayersPopover = !showLayersPopover">☷ Layers</button>
            <div v-if="showLayersPopover" class="layers-popover">
              <label v-for="layer in LAYER_KEYS" :key="layer" style="flex-direction: row; align-items: center; gap: 0.5rem; text-transform: capitalize">
                <input v-model="layerVisibility[layer]" type="checkbox" style="width: auto" />
                {{ layer }}
              </label>
            </div>
          </div>
        </div>
      </div>
    </div>

    <div class="vtt-canvas-wrap">
      <div ref="canvasContainer" class="vtt-canvas-inner" @contextmenu.prevent @dragover.prevent @drop.prevent="onCanvasDrop" />
      <DiceOverlay ref="diceOverlay" />

      <!-- A map check's popover sits beside its marker so the room stays in
           view; a journal check (no marker) is centred. The scrim is clear:
           clicking anywhere off the popover closes it. Enter rolls (the Roll
           button has focus), Esc closes. -->
      <div v-if="openCheck" class="check-popover-scrim" :class="{ centred: !checkPopoverAnchor }" @pointerdown.self="closeCheckPopover">
        <div
          ref="checkPopoverEl"
          class="modal check-popover"
          :class="{ anchored: !!checkPopoverAnchor, flipped: checkPopoverAnchor?.flip }"
          :style="checkPopoverAnchor ? { left: `${checkPopoverAnchor.x}px`, top: `${checkPopoverAnchor.y}px`, '--arrow-top': `${checkPopoverAnchor.arrowTop}px` } : undefined"
          role="dialog"
          :aria-label="openCheck.label"
        >
          <h3>{{ openCheck.label }}</h3>
          <span class="muted check-popover-kind">
            {{ checkRollName(openCheck) }}<template v-if="openCheck.groupCheck"> · group check</template><template v-if="openCheck.rangeFeet !== null"> · within {{ openCheck.rangeFeet }} ft</template><template v-if="scene.role === 'gm' && openCheck.dc !== undefined"> · DC {{ openCheck.dc }}</template><template v-if="openCheck.hidden"> · hidden<template v-if="openCheck.passiveReveal"> (passive reveal)</template></template>
          </span>
          <p v-if="openCheck.prompt" class="check-prompt">{{ openCheck.prompt }}</p>

          <ul v-if="isMapCheckOpen && openCheck.attempts.length" class="check-attempts" aria-label="Who has tried">
            <li v-for="attempt in openCheck.attempts" :key="attempt.tokenId + attempt.at" :class="attempt.success === true ? 'is-success' : attempt.success === false ? 'is-failure' : ''">
              <span aria-hidden="true">{{ attempt.success === true ? "✓" : attempt.success === false ? "✗" : "•" }}</span> {{ attempt.tokenName }}
              <small>{{ attempt.success === true ? "succeeded" : attempt.success === false ? "failed" : "rolled" }}</small>
            </li>
          </ul>
          <p v-if="isMapCheckOpen && openCheck.groupCheck && !openCheck.resolvedAt" class="check-group-note">
            Everyone rolls once; the party succeeds if at least half do. {{ openCheck.attempts.length }} of {{ partyTokenCount }} rolled.
          </p>

          <div v-if="checkGroupResult" class="check-result" :class="checkGroupResult.success ? 'is-success' : 'is-failure'" aria-live="polite">
            <div class="check-result-verdict">{{ checkGroupResult.success ? "The party succeeds" : "The party fails" }}</div>
            <div class="check-result-roll">{{ checkGroupResult.successes }} of {{ checkGroupResult.attempts }} succeeded</div>
            <p v-if="checkGroupResult.outcomeText" class="check-result-text">{{ checkGroupResult.outcomeText }}</p>
          </div>
          <div v-else-if="checkResult" class="check-result" :class="checkResult.success === null ? 'is-rolled' : checkResult.success ? 'is-success' : 'is-failure'" aria-live="polite">
            <div class="check-result-verdict">{{ checkResult.success === null ? `Rolled ${checkResult.total}` : checkResult.success ? "Success" : "Failure" }}</div>
            <div class="check-result-roll">
              {{ checkResult.characterName }} rolled d20 [{{ checkResult.rolls.join(", ") }}] {{ formatBonus(checkResult.bonus) }} =
              <strong>{{ checkResult.total }}</strong><template v-if="checkResult.dc !== null"> vs DC {{ checkResult.dc }}</template><template v-if="checkResult.helpedBy"> · helped by {{ checkResult.helpedBy }}</template>
            </div>
            <p v-if="checkResult.outcomeText" class="check-result-text">{{ checkResult.outcomeText }}</p>
            <p v-else-if="openCheck.groupCheck" class="check-result-text muted">Waiting for the rest of the party to roll.</p>
            <p v-if="checkResult.conditionApplied" class="check-result-condition">
              {{ checkResult.characterName }} is now <strong>{{ checkResult.conditionApplied }}</strong>.
            </p>
            <p v-if="isMapCheckOpen" class="check-result-saved muted">Saved to the Journal tab.</p>
          </div>
          <template v-else>
            <label v-if="checkRollTokens.length > 1" class="check-who">
              Who tries?
              <select v-model="checkRollTokenId">
                <option v-for="t in checkRollTokens" :key="t.id" :value="t.id">{{ t.name }}</option>
              </select>
            </label>
            <p v-else-if="!checkRollTokens.length" class="muted">You need a token on this map to try this.</p>
            <p v-if="checkBlockedReason" class="check-blocked" role="status">{{ checkBlockedReason }}</p>
            <template v-else>
              <p v-if="openCheckHelper" class="check-help-note">{{ openCheckHelper.name }} is helping: the next try by someone else has Advantage.</p>
              <div class="check-mode" role="radiogroup" aria-label="Roll mode">
                <button v-for="m in (['disadvantage', 'normal', 'advantage'] as const)" :key="m" type="button" role="radio"
                  :aria-checked="checkRollMode === m" :class="['secondary', { active: checkRollMode === m }]" @click="checkRollMode = m">
                  {{ m === "normal" ? "Normal" : m === "advantage" ? "Advantage" : "Disadvantage" }}
                </button>
              </div>
              <p v-if="checkRollModeReason" class="check-mode-reason muted">{{ checkRollModeReason }}</p>
            </template>
          </template>

          <div v-if="checkRollError" class="error-text" style="font-size: 0.8rem; margin-top: 0.5rem">{{ checkRollError }}</div>
          <div class="modal-actions check-popover-actions">
            <template v-if="scene.role === 'gm' && isMapCheckOpen">
              <button type="button" class="secondary" @click="openCheckEditor(openCheck)">Edit</button>
              <button v-if="openCheck.attempts.length || openCheck.resolvedAt" type="button" class="secondary" title="Forget every attempt so the check can be tried again" @click="resetCheck">Reset</button>
              <button v-if="openCheck.groupCheck && !openCheck.resolvedAt && openCheck.attempts.length" type="button" class="secondary" title="Settle the group check with whoever has rolled" @click="settleGroupCheck">Settle now</button>
            </template>
            <button ref="checkCloseButton" type="button" class="secondary" @click="closeCheckPopover">{{ checkResult || checkGroupResult ? "Done" : "Close" }}</button>
            <button v-if="checkResult && scene.role === 'gm'" type="button" class="secondary" @click="checkResult = null; applySuggestedCheckMode(); focusCheckButton()">Roll again</button>
            <button
              v-if="!checkGroupResult && canHelpOpenCheck && checkRollTokens.length"
              type="button"
              class="secondary"
              :disabled="!!checkHelpBlockedReason || openCheckHelper?.tokenId === checkRollTokenId"
              :title="checkHelpBlockedReason ?? 'Use your action to help: the next person to try this rolls with Advantage'"
              @click="sendCheckHelp"
            >{{ openCheckHelper?.tokenId === checkRollTokenId ? "Helping" : "Help" }}</button>
            <button
              v-if="!checkResult && !checkGroupResult && !checkBlockedReason"
              ref="checkRollButton"
              type="button"
              :disabled="!checkRollTokenId || checkRolling"
              @click="rollOpenCheck"
            >
              {{ checkRolling ? "Rolling…" : `Roll ${checkRollName(openCheck).replace(/ check$/, "")}` }}
            </button>
          </div>
        </div>
      </div>
      <div v-if="scene.role === 'gm' && selectedMapAsset" class="asset-transform-toolbar">
        <strong>{{ assetTransformReadout || selectedMapAsset.assetFile?.name || 'Map asset' }}</strong>
        <button class="secondary" :disabled="selectedMapAsset.locked" @click="patchMapAsset(selectedMapAsset, { rotation: selectedMapAsset.rotation + Math.PI / 12 })">⟳ 15°</button>
        <button class="secondary" :disabled="selectedMapAsset.locked" @click="patchMapAsset(selectedMapAsset, { flipH: !selectedMapAsset.flipH })">↔</button>
        <button class="secondary" :disabled="selectedMapAsset.locked" @click="patchMapAsset(selectedMapAsset, { flipV: !selectedMapAsset.flipV })">↕</button>
        <button class="secondary" :disabled="selectedMapAsset.locked" @click="patchMapAsset(selectedMapAsset, { rotation: 0, scaleX: 1, scaleY: 1, flipH: false, flipV: false })">Reset</button>
        <button class="secondary" :disabled="selectedMapAsset.locked" @click="duplicateMapAsset(selectedMapAsset)">⎘</button>
        <button class="danger" :disabled="selectedMapAsset.locked" @click="deleteMapAsset(selectedMapAsset)">⌫</button>
      </div>

      <div v-if="scene.role === 'gm' && groupSelectedMapAssetIds.size > 1" class="asset-transform-toolbar">
        <strong>{{ groupSelectedMapAssetIds.size }} selected</strong>
        <span class="muted" style="font-size: 0.75rem">Shift+click to add/remove · drag the highlighted one to move the group</span>
        <button class="danger" @click="deleteSelectedMapAssets">⌫ Delete Selected</button>
        <button class="secondary" @click="clearGroupSelection">Clear</button>
      </div>

      <div v-if="mapLoadFailedUrl" class="map-load-error">
        <div class="map-load-error-box">
          <strong>MAP COULD NOT BE LOADED</strong>
          <p>{{ scene?.name }}</p>
          <p class="map-load-error-hint">Connection or server storage may be temporarily unavailable.</p>
          <div class="map-load-error-actions">
            <button @click="loadMapImage">Retry</button>
            <button v-if="scene?.role === 'gm'" class="secondary" @click="openSceneSettings()">Scene Settings</button>
          </div>
          <p v-if="scene?.role === 'gm'" class="map-load-error-url">Failed URL: {{ mapLoadFailedUrl }}</p>
        </div>
      </div>

      <!-- Combat: whose turn it is and what they have left. Outside combat
           there are no turns to track, so the bar just says the party is
           exploring and shows the current quest goal. HP/AC live on the
           bottom character card only. -->
      <div v-if="combat" class="map-hud-bar">
        <span class="map-hud-item hud-round">Round <strong>{{ combat.round }}</strong></span>
        <span class="map-hud-item hud-turn">Turn <strong :title="currentTurnName">{{ currentTurnName }}</strong></span>
        <span class="map-hud-item">Action <span class="pip" :class="{ filled: actionAvailable }" /></span>
        <span class="map-hud-item">Bonus <span class="pip" :class="{ filled: bonusActionAvailable }" /></span>
        <span class="map-hud-item">Reaction <span class="pip" :class="{ filled: canReact }" /></span>
        <span class="map-hud-item">Move <strong>{{ movementRemainingFeet }} ft</strong></span>
        <span class="map-hud-spacer" />
        <button v-if="scene.role === 'gm'" class="hud-end-turn" type="button" @click="nextTurn">⌛ End Turn</button>
      </div>
      <div v-else class="map-hud-bar is-exploring">
        <span class="map-hud-item hud-mode">Exploring</span>
        <span v-if="questGoal" class="map-hud-item hud-goal" :title="`${questGoal.title}${questGoal.description ? ` - ${questGoal.description}` : ''}`">
          <span class="hud-goal-mark" aria-hidden="true">◆</span>
          <strong>{{ questGoal.objective }}</strong>
          <em v-if="questGoal.objective !== questGoal.title">{{ questGoal.title }}</em>
        </span>
        <span v-else-if="scene.role === 'gm'" class="map-hud-item muted hud-goal-empty">No active quest - add one on the campaign page to show the party's goal here</span>
      </div>

      <div v-if="pendingAction" class="map-action-banner" role="status" aria-live="polite">
        <span class="map-action-icon">{{ pendingAction.action.icon }}</span>
        <div>
          <strong>{{ pendingAction.action.label }}</strong>
          <span>{{ actionInstruction(pendingAction) }}</span>
          <small v-if="pendingAction.action.label === 'Move'">{{ movementRemainingFeet }} ft of movement left · Esc or right-click to cancel</small>
          <small v-else-if="pendingAction.action.label === 'Attack' && selectedAttack">{{ selectedAttack.name }} · {{ formatBonus(selectedAttack.attackBonus) }} to hit · {{ actionRollMode === 'normal' ? 'Esc or right-click to cancel' : actionRollMode }}</small>
          <small v-else>{{ economyLabel(pendingAction.action.economy) }} · Esc or right-click to cancel</small>
          <em v-if="pendingActionError">{{ pendingActionError }}</em>
          <em v-else-if="pendingAction.stage === 'choose-spell'">Cast spells and track slots from the character sheet.</em>
        </div>
        <button v-if="pendingAction.stage === 'confirm'" type="button" @click="confirmPendingAction">Confirm {{ pendingAction.action.label }}</button>
        <button type="button" class="secondary" @click="cancelPendingAction">Cancel</button>
      </div>

      <div class="map-toolbar">
        <button
          v-for="tool in visibleTools"
          :key="tool.id"
          class="map-tool"
          :class="{ active: mode === tool.id }"
          :title="`${tool.label} (${tool.key.toUpperCase()})`"
          @click="mode = tool.id; pendingWallStart = null"
        >
          <span class="map-tool-icon">{{ tool.icon }}</span>
          <span class="map-tool-label">{{ tool.label }}</span>
        </button>
        <div v-if="scene.role === 'gm'" class="map-toolbar-divider" />
        <button v-if="scene.role === 'gm'" class="map-tool" title="Tokens (T)" @click="showTokenBrowser = true">
          <span class="map-tool-icon">●</span>
          <span class="map-tool-label">Tokens</span>
        </button>
        <button v-if="scene.role === 'gm'" class="map-tool" title="Assets" @click="showAssetsDrawer = true">
          <span class="map-tool-icon">▧</span>
          <span class="map-tool-label">Assets</span>
        </button>
      </div>

      <span v-if="mode === 'measure' && measureText" class="map-hint badge">{{ measureText }}</span>
      <div v-if="mode === 'wall' && !aligning && selectedWallIndex === null" class="map-hint wall-hint">
        <span class="muted" style="font-size: 0.8rem">{{ pendingWallStart ? "Click the second point." : "Click two points to place a wall, or click an existing wall to select it." }}</span>
        <div style="display: flex; gap: 0.3rem; margin-top: 0.35rem">
          <button
            v-for="wt in WALL_TYPES"
            :key="wt.id"
            class="secondary wall-type-btn"
            :class="{ active: newWallType === wt.id }"
            @click="newWallType = wt.id"
          >
            {{ wt.label }}
          </button>
        </div>
      </div>

      <div v-if="selectedWallIndex !== null && scene.walls[selectedWallIndex]" class="map-hint wall-hint">
        <span class="muted" style="font-size: 0.8rem">Wall type</span>
        <div style="display: flex; gap: 0.3rem; margin-top: 0.35rem; align-items: center">
          <button
            v-for="wt in WALL_TYPES"
            :key="wt.id"
            class="secondary wall-type-btn"
            :class="{ active: (scene.walls[selectedWallIndex].type ?? 'solid') === wt.id }"
            @click="setSelectedWallType(wt.id)"
          >
            {{ wt.label }}
          </button>
          <span style="width: 1px; align-self: stretch; background: var(--border)" />
          <label v-if="(scene.walls[selectedWallIndex].type ?? 'solid') === 'door'" style="flex-direction: row; align-items: center; gap: 0.3rem; font-size: 0.8rem">
            <input type="checkbox" style="width: auto" :checked="scene.walls[selectedWallIndex].doorOpen" @change="toggleDoor(selectedWallIndex)" />
            Open
          </label>
          <button class="secondary" title="Delete wall (Delete)" @click="deleteSelectedWall">⌫</button>
        </div>
      </div>

      <template v-if="selectedWallIndex !== null">
        <div class="wall-node" :style="{ left: wallNodeScreen.x1 + 'px', top: wallNodeScreen.y1 + 'px' }" @pointerdown="onWallNodeMouseDown('start', $event)" />
        <div class="wall-node" :style="{ left: wallNodeScreen.x2 + 'px', top: wallNodeScreen.y2 + 'px' }" @pointerdown="onWallNodeMouseDown('end', $event)" />
      </template>

      <div v-if="mode === 'check' && scene.role === 'gm'" class="map-hint wall-hint">
        <span class="muted" style="font-size: 0.78rem">Click a cell to place a check players can roll · click a ◆ to edit it · {{ sceneChecks.length }} on this map</span>
      </div>

      <div v-if="mode === 'fog' && scene.role === 'gm'" class="map-hint wall-hint">
        <div style="display: flex; gap: 0.3rem">
          <button class="secondary wall-type-btn" :class="{ active: fogSubMode === 'reveal' }" @click="fogSubMode = 'reveal'">Reveal</button>
          <button class="secondary wall-type-btn" :class="{ active: fogSubMode === 'hide' }" @click="fogSubMode = 'hide'">Hide</button>
          <span style="width: 1px; align-self: stretch; background: var(--border)" />
          <button class="secondary wall-type-btn" @click="revealAllFog">Reveal All</button>
          <button class="secondary wall-type-btn" @click="resetFog">Reset</button>
        </div>
        <span class="muted" style="font-size: 0.78rem; margin-top: 0.3rem">Drag a rectangle to {{ fogSubMode }} it.</span>
      </div>

      <div class="zoom-controls">
        <button class="secondary" @click="zoomBy(1 / 1.2)">−</button>
        <span class="zoom-pct">{{ zoomPercent }}%</span>
        <button class="secondary" @click="zoomBy(1.2)">+</button>
        <span style="width: 1px; align-self: stretch; background: var(--border)" />
        <button class="secondary" @click="applyView('fit')">Fit</button>
        <button class="secondary" @click="applyView('fill')">Fill</button>
        <button class="secondary" @click="applyView('100')">100%</button>
      </div>

      <template v-if="aligning">
        <div class="align-instructions">
          Drag the box onto a known grid square on your map. Drag the gold handle to resize it to match.
          <div style="display: flex; gap: 0.5rem; margin-top: 0.5rem; justify-content: center">
            <button @click="stopAlign(true)">Save Alignment</button>
            <button class="secondary" @click="stopAlign(false)">Cancel</button>
          </div>
        </div>
        <div
          class="align-box"
          :style="{ left: alignBox.x + 'px', top: alignBox.y + 'px', width: alignBox.w + 'px', height: alignBox.h + 'px' }"
          @pointerdown="onAlignBoxMouseDown"
        >
          <div class="align-token-preview" />
          <div class="align-handle" @pointerdown="onAlignHandleMouseDown" />
        </div>
      </template>

      <div
        v-if="selectedToken"
        class="token-toolbar"
        :style="{ left: tokenToolbarScreen.x + 'px', top: tokenToolbarScreen.y + 'px' }"
        @mousedown.stop
      >
        <template v-if="renamingToken">
          <input v-model="renameDraft" type="text" style="width: 130px" autofocus @keyup.enter="confirmRenameToken(selectedToken)" @keyup.escape="renamingToken = false" />
          <button class="token-toolbar-btn" title="Save" @click="confirmRenameToken(selectedToken)">✓</button>
        </template>
        <template v-else-if="showAddToCombat">
          <input
            v-model.number="addToCombatInitiative"
            type="number"
            style="width: 90px"
            :title="`Leave blank to roll 1d20${addToCombatBonus >= 0 ? '+' : ''}${addToCombatBonus}`"
            :placeholder="`Roll (${addToCombatBonus >= 0 ? '+' : ''}${addToCombatBonus})`"
          />
          <button class="token-toolbar-btn" title="Confirm" @click="confirmAddToCombat(selectedToken)">✓</button>
          <button class="token-toolbar-btn" title="Cancel" @click="showAddToCombat = false">✕</button>
        </template>
        <template v-else-if="showConditionsPopover">
          <div class="token-toolbar-conditions">
            <span v-for="c in selectedTokenCharacter?.conditions ?? []" :key="c.id" class="badge">
              {{ c.name }}
              <button class="condition-x" title="Remove" @click="removeCondition(selectedTokenCharacter!, c.id, selectedToken)">×</button>
            </span>
            <input
              v-model="newConditionName"
              type="text"
              placeholder="Add condition…"
              list="srd-condition-names"
              style="width: 120px"
              @keyup.enter="addCondition(selectedTokenCharacter!, selectedToken)"
            />
            <datalist id="srd-condition-names">
              <option v-for="name in SRD_CONDITION_NAMES" :key="name" :value="name" />
            </datalist>
          </div>
        </template>
        <template v-else>
          <button v-if="selectedToken.characterId" class="token-toolbar-btn" title="Open Sheet" @click="openCharacterSheet(selectedToken.characterId)">❐</button>
          <button class="token-toolbar-btn" :class="{ active: targetedTokenId === selectedToken.id }" title="Target" @click="toggleTarget(selectedToken)">⌖</button>
          <template v-if="scene.role === 'gm'">
            <button class="token-toolbar-btn" :title="selectedToken.gmOnly ? 'Reveal to players' : 'Hide from players'" @click="toggleTokenVisibility(selectedToken)">
              {{ selectedToken.gmOnly ? "○" : "◑" }}
            </button>
            <button class="token-toolbar-btn" title="Rename" @click="startRenameToken(selectedToken)">✎</button>
            <button v-if="selectedTokenCharacter" class="token-toolbar-btn" title="Conditions" @click="showConditionsPopover = true">⚑</button>
            <button class="token-toolbar-btn" title="Add to Combat" @click="openAddToCombat(selectedToken)">⚔</button>
            <button class="token-toolbar-btn" title="Duplicate" @click="duplicateToken(selectedToken)">⎘</button>
            <button class="token-toolbar-btn" title="Delete" @click="deleteToken(selectedToken)">⌫</button>
          </template>
        </template>
      </div>

      <div v-if="selectedTokenCharacter" class="token-hud">
        <div class="token-hud-name">
          {{ selectedTokenCharacter.name }}
          <span class="muted">— {{ classSummary(selectedTokenCharacter) }}</span>
        </div>
        <div class="token-hud-stats">
          <span v-for="ability in ABILITY_NAMES" :key="ability"><strong>{{ ABILITY_ABBREVIATIONS[ability] }}</strong> {{ formatBonus(selectedTokenCharacter.computed.abilityModifiers[ability] ?? 0) }}</span>
          <span><strong>HP</strong> {{ selectedTokenCharacter.currentHp }} / {{ selectedTokenCharacter.maxHp }}<template v-if="selectedTokenCharacter.temporaryHp"> +{{ selectedTokenCharacter.temporaryHp }}</template></span>
          <span><strong>AC</strong> {{ selectedTokenCharacter.computed.armorClass }}</span>
        </div>
        <button class="secondary" @click="openCharacterSheet(selectedTokenCharacter.id)">Open Sheet</button>
      </div>
    </div>

    <div v-if="selectedDroppedItem" class="modal-backdrop" @click.self="closeDroppedItemPopover">
      <div class="modal ground-item-popover">
        <h3>{{ selectedDroppedItem.label }}</h3>
        <span class="muted">Dropped by {{ selectedDroppedItem.droppedByName ?? "someone" }}</span>

        <template v-if="inspectingDroppedItem">
          <p style="font-size: 0.8rem">
            <template v-if="selectedDroppedItem.item">{{ String(selectedDroppedItem.item.data.category ?? 'Item') }} · </template>
            <template v-if="selectedDroppedItem.quantity > 1">×{{ selectedDroppedItem.quantity }} · </template>
            {{ selectedDroppedItem.weight > 0 ? `${Math.round(selectedDroppedItem.weight * selectedDroppedItem.quantity * 100) / 100} lb` : "Weightless" }}
            <template v-if="selectedDroppedItem.charges !== null"> · {{ selectedDroppedItem.charges }}/{{ selectedDroppedItem.maxCharges }} charges</template>
            <template v-if="selectedDroppedItem.acBonus !== 0"> · {{ selectedDroppedItem.acBonus > 0 ? "+" : "" }}{{ selectedDroppedItem.acBonus }} AC</template>
          </p>
          <p v-if="selectedDroppedItem.item?.data.description">{{ String(selectedDroppedItem.item.data.description) }}</p>
          <RouterLink v-if="selectedDroppedItem.item" :to="{ name: 'compendium-entry', params: { type: 'item', slug: selectedDroppedItem.item.slug } }">View Compendium Entry</RouterLink>
        </template>

        <div v-if="pickupError" class="error-text" style="font-size: 0.8rem; margin-top: 0.5rem">{{ pickupError }}</div>
        <div class="modal-actions" style="margin-top: 0.8rem">
          <button type="button" class="secondary" @click="inspectingDroppedItem = !inspectingDroppedItem">{{ inspectingDroppedItem ? "Hide Details" : "Inspect" }}</button>
          <button type="button" :disabled="!activeCharacter" :title="activeCharacter ? `Add to ${activeCharacter.name}'s inventory` : 'Select a character first'" @click="confirmPickup">Pick Up</button>
          <button v-if="scene.role === 'gm'" type="button" class="danger" @click="discardDroppedItem">Discard</button>
          <button type="button" class="secondary" @click="closeDroppedItemPopover">Close</button>
        </div>
      </div>
    </div>

    <div v-if="checkEditor" class="modal-backdrop" @click.self="checkEditor = null">
      <form class="modal check-editor" @submit.prevent="saveCheck">
        <h3>{{ checkEditor.id ? "Edit check" : "New check" }} <small class="muted">cell {{ checkEditor.x }}, {{ checkEditor.y }}</small></h3>
        <label>Label <input v-model="checkEditor.label" type="text" required maxlength="80" placeholder="Search the desk" /></label>
        <label>What players see <textarea v-model="checkEditor.prompt" rows="2" maxlength="2000" placeholder="A heavy oak desk. The drawers are locked." /></label>
        <div class="check-editor-row">
          <label>Roll
            <select v-model="checkEditor.roll">
              <optgroup label="Skill checks">
                <option v-for="skill in SKILL_NAMES" :key="skill" :value="`skill:${skill}`">{{ skillLabel(skill) }} ({{ ABILITY_ABBREVIATIONS[SKILLS[skill]] }})</option>
              </optgroup>
              <optgroup label="Saving throws">
                <option v-for="ability in ABILITY_NAMES" :key="`save-${ability}`" :value="`save:${ability}`">{{ ABILITY_ABBREVIATIONS[ability] }} saving throw</option>
              </optgroup>
              <optgroup label="Ability checks">
                <option v-for="ability in ABILITY_NAMES" :key="`ability-${ability}`" :value="`ability:${ability}`">{{ ABILITY_ABBREVIATIONS[ability] }} check</option>
              </optgroup>
            </select>
          </label>
          <label class="check-dc">DC <input v-model.number="checkEditor.dc" type="number" min="1" max="40" required /></label>
        </div>
        <label>On success <textarea v-model="checkEditor.successText" rows="2" maxlength="4000" placeholder="Shown only to whoever rolled (and you)." /></label>
        <label>On failure <textarea v-model="checkEditor.failureText" rows="2" maxlength="4000" /></label>
        <div class="check-editor-row">
          <label>Condition on failure <input v-model="checkEditor.failureCondition" type="text" list="check-condition-names" maxlength="60" placeholder="None" /></label>
          <label class="check-dc">Rounds <input v-model.number="checkEditor.failureConditionRounds" type="number" min="1" max="1000" placeholder="∞" :disabled="!checkEditor.failureCondition.trim()" /></label>
        </div>
        <datalist id="check-condition-names"><option v-for="c in SRD_CONDITION_NAMES" :key="c" :value="c" /></datalist>
        <div class="check-editor-row">
          <label>Players must be within
            <select v-model="checkEditor.rangeFeet">
              <option :value="null">Anywhere on the map</option>
              <option v-for="feet in [5, 10, 15, 30, 60]" :key="feet" :value="feet">{{ feet }} ft</option>
            </select>
          </label>
        </div>
        <label class="check-hidden"><input v-model="checkEditor.groupCheck" type="checkbox" /> Group check <small class="muted">- everyone rolls once; the party succeeds if at least half do</small></label>
        <label class="check-hidden"><input v-model="checkEditor.hidden" type="checkbox" /> Hidden from players</label>
        <label v-if="checkEditor.hidden && !checkEditor.roll.startsWith('save:')" class="check-hidden check-indent">
          <input v-model="checkEditor.passiveReveal" type="checkbox" /> Reveal when a character's passive score meets the DC <small class="muted">(within 30 ft, in sight)</small>
        </label>
        <div v-if="checkEditorError" class="error-text" style="font-size: 0.8rem">{{ checkEditorError }}</div>
        <div class="modal-actions">
          <button v-if="checkEditor.id" type="button" class="danger" :disabled="savingCheck" @click="deleteCheck">Delete</button>
          <button type="button" class="secondary" @click="checkEditor = null">Cancel</button>
          <button type="submit" :disabled="savingCheck">{{ savingCheck ? "Saving…" : "Save" }}</button>
        </div>
      </form>
    </div>

    <TokenBrowser
      :open="showTokenBrowser"
      :party-characters="partyCharacters"
      :monsters="monsterCompendium"
      :npcs="campaignNpcs"
      @close="showTokenBrowser = false"
      @add="placeTokenFromBrowser($event)"
      @open-custom="showTokenBrowser = false; showAddToken = true"
    />

    <AssetsDrawer
      ref="assetsDrawerRef"
      :open="showAssetsDrawer"
      @close="showAssetsDrawer = false"
      @place="startPlacement($event)"
    />

    <div v-if="placement" class="placement-toolbar">
      <span class="placement-toolbar-label">PLACING: {{ placement.name }}</span>
      <button class="secondary" title="Rotate 15° (R)" @click="placement.rotation += Math.PI / 12; updatePlacementGhostVisual()">⟳ Rotate</button>
      <button class="secondary" title="Flip horizontal (H)" @click="placement.flipH = !placement.flipH; updatePlacementGhostVisual()">⇋ Flip H</button>
      <button class="secondary" title="Flip vertical (V)" @click="placement.flipV = !placement.flipV; updatePlacementGhostVisual()">⇵ Flip V</button>
      <div class="placement-toolbar-scale">
        <button class="secondary" title="Scale down ([)" @click="placement.scale = Math.max(0.1, Math.round((placement.scale - 0.1) * 10) / 10); updatePlacementGhostVisual()">−</button>
        <span>{{ placement.scale.toFixed(1) }}×</span>
        <button class="secondary" title="Scale up (])" @click="placement.scale = Math.min(10, Math.round((placement.scale + 0.1) * 10) / 10); updatePlacementGhostVisual()">+</button>
      </div>
      <button class="secondary" :class="{ active: placement.snap }" title="Snap to grid" @click="placement.snap = !placement.snap">Snap</button>
      <button class="secondary" :class="{ active: placement.sticky }" title="Keep placing this asset until Esc" @click="placement.sticky = !placement.sticky">📌 Sticky</button>
      <button class="secondary" :class="{ active: placement.randomRotation }" title="Randomize rotation on each sticky placement" @click="placement.randomRotation = !placement.randomRotation">🎲 Rotation</button>
      <button class="secondary" :class="{ active: placement.randomScale }" title="Randomize scale on each sticky placement" @click="placement.randomScale = !placement.randomScale">🎲 Scale</button>
      <button class="danger" title="Cancel (Esc)" @click="stopPlacement">✕ Cancel</button>
    </div>

    <div v-if="sheetCharacterId" class="sheet-overlay-backdrop" @click.self="closeCharacterSheet">
      <div class="sheet-overlay-shell" role="dialog" aria-modal="true" aria-label="Character sheet">
        <div class="sheet-overlay-bar">
          <div class="roll-mode-toggle" role="group" aria-label="Roll mode">
            <button type="button" class="secondary" :class="{ active: actionRollMode === 'advantage' }" :aria-pressed="actionRollMode === 'advantage'" title="Advantage" @click="actionRollMode = actionRollMode === 'advantage' ? 'normal' : 'advantage'">Adv</button>
            <button type="button" class="secondary" :class="{ active: actionRollMode === 'disadvantage' }" :aria-pressed="actionRollMode === 'disadvantage'" title="Disadvantage" @click="actionRollMode = actionRollMode === 'disadvantage' ? 'normal' : 'disadvantage'">Dis</button>
          </div>
          <span v-if="sheetNotice" class="sheet-overlay-notice" :class="sheetNotice.kind" role="status">{{ sheetNotice.text }}</span>
          <span v-else class="sheet-overlay-hint">Click a modifier, save or skill to roll it for the table.</span>
          <button class="sheet-overlay-close" type="button" aria-label="Close character sheet" @click="closeCharacterSheet">×</button>
        </div>
        <div class="sheet-overlay-body">
          <CharacterSheetView :key="sheetCharacterId" :id="sheetCharacterId" rollable @roll="rollFromSheet" @updated="onSheetUpdated" />
        </div>
      </div>
    </div>

    <div v-if="showInventoryBag" class="inventory-bag-backdrop" @click.self="showInventoryBag = false">
      <div class="inventory-bag-shell" role="dialog" aria-modal="true" :aria-label="`${activeCharacter?.name ?? 'Character'} inventory`">
        <button class="inventory-bag-close" type="button" aria-label="Close inventory" @click="showInventoryBag = false">×</button>
        <CharacterInventoryPanel
          :key="`bag-${inventoryRevision}`"
          variant="bag"
          :character="activeCharacter"
          :is-gm="scene.role === 'gm'"
          :scene-id="scene.id"
          :refresh-token="inventoryRevision"
          @character-updated="onCharacterUpdated"
          @inventory-changed="inventoryRevision++"
        />
      </div>
    </div>

    <button class="sidebar-collapse-button" type="button" :title="sidebarCollapsed ? 'Open side panel' : 'Collapse side panel'" @click="sidebarCollapsed = !sidebarCollapsed">
      <span class="sidebar-collapse-glyph">{{ sidebarCollapsed ? "‹" : "›" }}</span>
      <span class="sidebar-collapse-label">{{ sidebarCollapsed ? (scene.role === 'gm' ? "☰ Inspector" : "☰ Panel") : "✕ Close" }}</span>
    </button>

    <div class="vtt-sidebar">
      <template v-if="scene.role === 'gm'">
        <div class="gm-inspector-title">
          <strong>GM Inspector</strong>
          <div><button class="secondary" @click="sidebarTab = 'combat'">Inspector</button><button class="secondary" @click="sidebarTab = 'chat'">Chat</button><button class="secondary" @click="sidebarTab = 'journal'">Notes</button></div>
        </div>
        <div
          v-if="storageHealth && storageHealth.status !== 'healthy'"
          class="storage-banner"
          :class="storageHealth.status"
        >
          <span v-if="storageHealth.status === 'low-storage'">
            ⚠ Server storage low<template v-if="storageHealth.availableBytes !== null"> — {{ (storageHealth.availableBytes / 1024 / 1024 / 1024).toFixed(1) }} GB remaining</template>
          </span>
          <span v-else>
            ⚠ SERVER STORAGE CRITICAL — new maps/assets can't be uploaded until space is freed. Existing gameplay may continue.
          </span>
        </div>
        <template v-if="sidebarTab !== 'chat' && sidebarTab !== 'journal'">
        <div v-if="selectedToken" class="gm-inspector">
          <div class="gm-inspector-identity">
            <span class="gm-inspector-portrait" :style="selectedToken.image ? { backgroundImage: `url(${backendAssetUrl(selectedToken.image)})` } : {}">{{ selectedToken.image ? '' : initials(selectedToken.name) }}</span>
            <div><small>Selected token</small><h2>{{ selectedToken.name }}</h2><span :class="selectedToken.gmOnly ? 'error-text' : 'status-healthy'">{{ selectedToken.gmOnly ? 'Hidden from players' : 'Visible to players' }}</span></div>
          </div>
          <div class="gm-inspector-stats">
            <span><small>HP</small><strong>{{ tokenHp(selectedToken) ? `${tokenHp(selectedToken)!.current}/${tokenHp(selectedToken)!.max}` : '—' }}<template v-if="tokenHp(selectedToken)?.temp"> +{{ tokenHp(selectedToken)!.temp }}</template></strong></span>
            <span><small>AC</small><strong>{{ tokenArmorClass(selectedToken) ?? '—' }}</strong></span>
            <span v-if="selectedTokenCharacter"><small>Passive Perc.</small><strong>{{ selectedTokenCharacter.computed.passivePerception }}</strong></span>
            <span v-else-if="selectedTokenMonster"><small>CR</small><strong>{{ String(selectedTokenMonster.data.challengeRating ?? '—') }}</strong></span>
          </div>
          <p v-if="selectedTokenMonster" class="muted gm-inspector-subtitle">
            {{ monsterSummary(selectedTokenMonster) }} ·
            <RouterLink :to="{ name: 'compendium-entry', params: { type: 'monster', slug: selectedTokenMonster.slug } }">stat block</RouterLink>
          </p>
          <section><h4>Position</h4><div class="gm-position"><span>X {{ selectedToken.x }}</span><span>Y {{ selectedToken.y }}</span><span>{{ selectedToken.size }}×</span></div></section>
          <section><h4>Vision</h4><div class="gm-position"><span>{{ selectedToken.visionRadius === null ? 'None' : `${selectedToken.visionRadius! * scene.feetPerCell} ft` }}</span><span>{{ selectedToken.gmOnly ? 'GM only' : 'Players' }}</span></div></section>
          <div class="gm-inspector-actions">
            <button @click="openAddToCombat(selectedToken)">⚔ Add to Combat</button>
            <button class="secondary" @click="toggleTokenVisibility(selectedToken)">{{ selectedToken.gmOnly ? '◉ Reveal' : '◉ Hide' }}</button>
            <button v-if="selectedTokenCharacter" class="secondary" @click="showConditionsPopover = true">⚑ Conditions</button>
            <button v-if="selectedToken.characterId" class="secondary" @click="openCharacterSheet(selectedToken.characterId)">❐ Open Sheet</button>
            <button v-if="selectedTokenCharacter" class="secondary" @click="showInventoryBag = true">▤ Open Inventory</button>
            <button class="secondary" @click="duplicateToken(selectedToken)">⎘ Duplicate</button>
            <button class="danger" @click="deleteToken(selectedToken)">⌫ Delete</button>
          </div>
        </div>
        <div v-else-if="selectedMapAsset" class="gm-inspector">
          <div class="gm-inspector-identity">
            <span class="gm-inspector-portrait" :style="selectedMapAsset.assetFile?.thumbnailPath ? { backgroundImage: `url(${backendAssetUrl(`/asset-library/${selectedMapAsset.assetFile.thumbnailPath}`)})` } : {}">{{ selectedMapAsset.assetFile?.thumbnailPath ? '' : initials(selectedMapAsset.assetFile?.name ?? 'Asset') }}</span>
            <div><small>Selected map asset</small><h2>{{ selectedMapAsset.assetFile?.name ?? 'Asset' }}</h2><span class="muted">{{ selectedMapAsset.assetFile?.category || '—' }}</span></div>
          </div>
          <section>
            <h4>Position</h4>
            <div class="asset-transform-fields">
              <label>X <input type="number" step="0.1" :value="selectedMapAsset.x" :disabled="selectedMapAsset.locked" @change="patchMapAsset(selectedMapAsset, { x: inspectorNumber($event) })" /></label>
              <label>Y <input type="number" step="0.1" :value="selectedMapAsset.y" :disabled="selectedMapAsset.locked" @change="patchMapAsset(selectedMapAsset, { y: inspectorNumber($event) })" /></label>
            </div>
          </section>
          <section>
            <h4>Transform</h4>
            <div class="asset-transform-fields">
              <label>Width <input type="number" min="0.1" step="0.1" :value="assetDimensionFeet(selectedMapAsset, 'x').toFixed(1)" :disabled="selectedMapAsset.locked" @change="updateAssetDimension(selectedMapAsset, 'x', $event)" /></label>
              <label>Height <input type="number" min="0.1" step="0.1" :value="assetDimensionFeet(selectedMapAsset, 'y').toFixed(1)" :disabled="selectedMapAsset.locked" @change="updateAssetDimension(selectedMapAsset, 'y', $event)" /></label>
              <label>Rotation <input type="number" step="1" :value="Math.round(selectedMapAsset.rotation * 180 / Math.PI)" :disabled="selectedMapAsset.locked" @change="patchMapAsset(selectedMapAsset, { rotation: inspectorNumber($event) * Math.PI / 180 })" /></label>
            </div>
            <label class="asset-transform-toggle"><input v-model="assetAspectLocked" type="checkbox" /> 🔗 Lock aspect ratio</label>
            <label class="asset-transform-toggle"><input type="checkbox" :checked="selectedMapAsset.locked" @change="patchMapAsset(selectedMapAsset, { locked: ($event.target as HTMLInputElement).checked })" /> 🔒 Locked</label>
          </section>
          <section><h4>Layer</h4><div class="asset-transform-fields">
            <label>Layer <select :value="selectedMapAsset.layer" :disabled="selectedMapAsset.locked" @change="patchMapAsset(selectedMapAsset, { layer: ($event.target as HTMLSelectElement).value as SceneMapAsset['layer'] })"><option value="floor">Floor</option><option value="objects">Objects</option><option value="overhead">Overhead</option></select></label>
            <label>Order <input type="number" step="1" :value="selectedMapAsset.zIndex" :disabled="selectedMapAsset.locked" @change="patchMapAsset(selectedMapAsset, { zIndex: inspectorNumber($event) })" /></label>
          </div></section>
          <div class="gm-inspector-actions">
            <button class="secondary" :disabled="selectedMapAsset.locked" @click="patchMapAsset(selectedMapAsset, { flipH: !selectedMapAsset.flipH })">↔ Flip H</button>
            <button class="secondary" :disabled="selectedMapAsset.locked" @click="patchMapAsset(selectedMapAsset, { flipV: !selectedMapAsset.flipV })">↕ Flip V</button>
            <button class="secondary" :disabled="selectedMapAsset.locked" @click="patchMapAsset(selectedMapAsset, { rotation: 0, scaleX: 1, scaleY: 1, flipH: false, flipV: false })">↺ Reset</button>
            <button class="secondary" @click="duplicateMapAsset(selectedMapAsset)">⎘ Duplicate</button>
            <button class="danger" :disabled="selectedMapAsset.locked" @click="deleteMapAsset(selectedMapAsset)">⌫ Delete</button>
          </div>
        </div>
        <div v-else class="gm-inspector gm-inspector-empty">
          <small>Current scene</small><h2>{{ scene.name }}</h2>
          <p>{{ scene.width }}×{{ scene.height }} cells · {{ scene.feetPerCell }} ft grid</p>
          <button @click="showTokenBrowser = true">● Spawn Token</button>
          <button class="secondary" @click="showAssetsDrawer = true">▧ Place Asset</button>
          <button class="secondary" @click="startCombat">⚔ Build Encounter</button>
          <button class="secondary" @click="openSceneSettings()">⚙ Scene Settings</button>
        </div>
        <div class="gm-encounter-mini">
          <div><strong>Encounter Tracker</strong><span>{{ combat ? `Round ${combat.round}` : 'Inactive' }}</span></div>
          <button v-for="(participant, index) in combat?.participants ?? []" :key="participant.id" class="gm-combatant" :class="{ active: index === combat?.turnIndex }" @click="selectedTokenId = participant.tokenId">
            <span>{{ participant.initiative }}</span><strong>{{ tokenName(participant.tokenId) }}</strong><em>{{ index === combat?.turnIndex ? 'Active' : '' }}</em>
          </button>
          <div v-if="combat" class="gm-encounter-actions">
            <button @click="nextTurn">Next Turn</button>
            <button class="danger" @click="confirmEndCombat">End Encounter</button>
          </div>
          <button v-else class="secondary" @click="startCombat">Roll Initiative</button>
        </div>
        </template>
      </template>

      <div v-if="scene.role !== 'gm'" class="sidebar-tabs">
        <button class="secondary" :class="{ active: sidebarTab === 'combat' }" @click="sidebarTab = 'combat'">Combat</button>
        <button class="secondary" :class="{ active: sidebarTab === 'inventory' }" @click="sidebarTab = 'inventory'">Inventory</button>
        <button class="secondary" :class="{ active: sidebarTab === 'chat' }" @click="sidebarTab = 'chat'">Chat</button>
        <button class="secondary" :class="{ active: sidebarTab === 'journal' }" @click="sidebarTab = 'journal'">Journal</button>
      </div>

      <CharacterInventoryPanel
        :key="`panel-${inventoryRevision}`"
        v-if="scene.role !== 'gm' && sidebarTab === 'inventory'"
        :character="activeCharacter"
        :is-gm="scene.role === 'gm'"
        :scene-id="scene.id"
        :refresh-token="inventoryRevision"
        @character-updated="onCharacterUpdated"
        @inventory-changed="inventoryRevision++"
      />

      <div v-if="scene.role !== 'gm' && sidebarTab === 'combat'" class="card sidebar-panel">
        <div style="display: flex; align-items: center; justify-content: space-between">
          <h3 style="margin: 0">Combat</h3>
          <template v-if="scene.role === 'gm'">
            <button v-if="!combat" class="secondary" @click="showStartCombat = !showStartCombat">
              {{ showStartCombat ? "Cancel" : "Start" }}
            </button>
            <button v-else class="secondary" @click="endCombat">End</button>
          </template>
        </div>

        <form v-if="showStartCombat" @submit.prevent="startCombat" style="margin-top: 0.75rem">
          <p class="muted" style="font-size: 0.85rem; margin: 0">
            Rolls 1d20 + initiative bonus for each token on the map ({{ scene.tokens.length }} total).
          </p>
          <button type="submit">Roll Initiative &amp; Begin</button>
        </form>

        <template v-if="combat">
          <p class="muted">Round {{ combat.round }}</p>
          <ol style="padding-left: 1.2rem">
            <li
              v-for="(participant, index) in combat.participants"
              :key="participant.id"
              :style="{ fontWeight: index === combat.turnIndex ? 'bold' : 'normal', color: index === combat.turnIndex ? 'var(--accent)' : 'inherit' }"
            >
              {{ tokenName(participant.tokenId) }} ({{ participant.initiative }})
            </li>
          </ol>
          <button v-if="scene.role === 'gm'" @click="nextTurn">Next Turn</button>
        </template>
        <p v-else-if="!showStartCombat" class="muted">No active combat.</p>
        <p v-if="!selectedToken" class="muted" style="font-size: 0.8rem">Select your token on the map to attack or roll checks and saves.</p>
      </div>

      <!-- Actions for the selected token: shown in the player Combat tab, and
           in the GM Inspector whenever a token is selected (the GM runs
           monsters from here). -->
      <div
        v-if="selectedToken && ((scene.role !== 'gm' && sidebarTab === 'combat') || (scene.role === 'gm' && sidebarTab !== 'chat' && sidebarTab !== 'journal'))"
        class="card sidebar-panel token-actions-panel"
      >
        <div class="token-actions-heading">
          <h3 style="margin: 0">Actions · {{ selectedToken.name }}</h3>
          <div class="roll-mode-toggle" role="group" aria-label="Roll mode">
            <button type="button" class="secondary" :class="{ active: actionRollMode === 'disadvantage' }" :aria-pressed="actionRollMode === 'disadvantage'" title="Disadvantage" @click="actionRollMode = actionRollMode === 'disadvantage' ? 'normal' : 'disadvantage'">Dis</button>
            <button type="button" class="secondary" :class="{ active: actionRollMode === 'normal' }" :aria-pressed="actionRollMode === 'normal'" @click="actionRollMode = 'normal'">Normal</button>
            <button type="button" class="secondary" :class="{ active: actionRollMode === 'advantage' }" :aria-pressed="actionRollMode === 'advantage'" title="Advantage" @click="actionRollMode = actionRollMode === 'advantage' ? 'normal' : 'advantage'">Adv</button>
          </div>
        </div>
        <p v-if="!canMove(selectedToken)" class="muted" style="font-size: 0.78rem; margin: 0.4rem 0 0">You don't control {{ selectedToken.name }}.</p>

        <template v-else>
          <div class="attack-panel">
            <h4 style="margin: 0 0 0.4rem">Attack</h4>
            <p class="muted" style="font-size: 0.78rem; margin: 0 0 0.4rem">
              Target: <strong>{{ targetedToken?.name ?? "target a token (⌖)" }}</strong>
              <template v-if="targetedToken && tokenArmorClass(targetedToken) !== null && scene.role === 'gm'"> · AC {{ tokenArmorClass(targetedToken) }}</template>
              <template v-if="targetedToken"> · {{ tokenDistanceFeet(selectedToken, targetedToken) }} ft</template>
            </p>
            <p v-if="!selectedTokenAttacks.length" class="muted" style="font-size: 0.78rem; margin: 0">
              {{ selectedTokenCharacter ? "No attacks on this sheet." : selectedToken.monsterId ? "This stat block has no attack rolls." : "Link this token to a character or a compendium monster to attack with it." }}
            </p>
            <div v-else class="token-action-row">
              <select v-model="attackChoice" aria-label="Attack" style="flex: 1; min-width: 150px">
                <option v-for="option in selectedTokenAttacks" :key="option.key" :value="option.key">
                  {{ option.name }} ({{ formatBonus(option.attackBonus) }}{{ option.damage ? `, ${option.damage}` : "" }})
                </option>
              </select>
              <button
                :disabled="!targetedToken || !selectedAttack || (scene.role !== 'gm' && !actionAvailable)"
                :title="!targetedToken ? 'Target a token first' : scene.role !== 'gm' && !actionAvailable ? 'Your Action is spent this turn' : undefined"
                @click="sendAttack"
              >Roll Attack</button>
            </div>
            <p v-if="selectedAttack" class="muted" style="font-size: 0.72rem; margin: 0.3rem 0 0">
              <template v-if="selectedAttack.reachFeet">Reach {{ selectedAttack.reachFeet }} ft</template>
              <template v-if="selectedAttack.reachFeet && selectedAttack.range"> · </template>
              <template v-if="selectedAttack.range">Range {{ selectedAttack.range.normal }}/{{ selectedAttack.range.long }} ft</template>
            </p>
          </div>

          <div class="attack-panel" style="margin-top: 0.6rem">
            <h4 style="margin: 0 0 0.4rem">Check or Save</h4>
            <div class="token-action-row">
              <select v-model="checkKind" aria-label="Roll type" style="width: 110px">
                <option value="skill">Skill</option>
                <option value="ability">Ability</option>
                <option value="save">Saving throw</option>
              </select>
              <select v-if="checkKind === 'skill'" v-model="checkSkill" aria-label="Skill" style="flex: 1; min-width: 130px">
                <option v-for="skill in SKILL_NAMES" :key="skill" :value="skill">{{ skillLabel(skill) }} ({{ ABILITY_ABBREVIATIONS[SKILLS[skill]] }})</option>
              </select>
              <select v-else v-model="checkAbility" aria-label="Ability" style="flex: 1; min-width: 130px">
                <option v-for="ability in ABILITY_NAMES" :key="ability" :value="ability">{{ abilityLabel(ability) }}</option>
              </select>
              <button @click="sendCheck">Roll{{ checkPreviewBonus !== null ? ` ${formatBonus(checkPreviewBonus)}` : "" }}</button>
            </div>
          </div>
        </template>

        <div v-if="scene.role === 'gm'" class="attack-panel" style="margin-top: 0.6rem">
          <h4 style="margin: 0 0 0.4rem">Damage or Heal</h4>
          <p class="muted" style="font-size: 0.78rem; margin: 0 0 0.4rem">
            {{ selectedToken.name }}<template v-if="tokenHp(selectedToken)"> · {{ tokenHp(selectedToken)!.current }}/{{ tokenHp(selectedToken)!.max }} HP</template>
            — for traps, spells and potions; a weapon hit applies its own damage.
          </p>
          <div class="token-action-row">
            <input v-model="gmDamageExpression" type="text" inputmode="text" placeholder="2d6+3 or 7" aria-label="Amount or dice" style="flex: 1; min-width: 90px" @keyup.enter="sendGmDamage(false)" />
            <select v-model="gmDamageType" aria-label="Damage type" style="width: 120px">
              <option value="">Untyped</option>
              <option v-for="type in DAMAGE_TYPES" :key="type" :value="type">{{ skillLabel(type) }}</option>
            </select>
          </div>
          <div class="token-action-row" style="margin-top: 0.4rem">
            <button class="danger" :disabled="!gmDamageExpression.trim() || !tokenHp(selectedToken)" @click="sendGmDamage(false)">Damage</button>
            <button class="secondary" :disabled="!gmDamageExpression.trim() || !tokenHp(selectedToken)" @click="sendGmDamage(true)">Heal</button>
          </div>
        </div>
      </div>

      <div v-if="sidebarTab === 'chat'" class="card sidebar-panel">
        <div style="display: flex; align-items: center; justify-content: space-between">
          <h3 style="margin: 0">Table</h3>
          <button class="secondary" style="padding: 0.3rem 0.6rem" @click="showDicePopover = !showDicePopover">🎲 Dice</button>
        </div>

        <div v-if="showDicePopover" class="dice-popover">
          <div style="display: flex; gap: 0.3rem">
            <button class="secondary wall-type-btn" :class="{ active: rollMode === 'normal' }" @click="rollMode = 'normal'">Normal</button>
            <button class="secondary wall-type-btn" :class="{ active: rollMode === 'advantage' }" @click="rollMode = 'advantage'">Advantage</button>
            <button class="secondary wall-type-btn" :class="{ active: rollMode === 'disadvantage' }" @click="rollMode = 'disadvantage'">Disadvantage</button>
          </div>
          <div style="display: flex; gap: 0.4rem; margin-top: 0.5rem">
            <input v-model="diceExpression" type="text" placeholder="1d20+3" style="flex: 1" @keyup.enter="rollDice(diceExpression)" />
            <button @click="rollDice(diceExpression)">Roll</button>
          </div>
          <div style="display: flex; gap: 0.4rem; flex-wrap: wrap; margin-top: 0.5rem">
            <button v-for="die in ['1d4', '1d6', '1d8', '1d10', '1d12', '1d20', '1d100']" :key="die" class="secondary" style="padding: 0.3rem 0.5rem; font-size: 0.85rem" @click="rollDice(die)">
              {{ die }}
            </button>
          </div>
        </div>

        <div class="table-log">
          <div v-for="(entry, i) in log" :key="i" class="chat-row">
            <span v-if="entry.kind !== 'error'" class="chat-avatar">{{ initials(entry.kind === 'check' ? entry.characterName : entry.kind === 'attack' ? entry.attackerName : "authorName" in entry ? entry.authorName : entry.targetName) }}</span>
            <div class="chat-row-body">
              <template v-if="entry.kind === 'chat'">
                <strong>{{ entry.authorName }}</strong><span class="chat-meta">{{ formatTime(entry.at) }}</span>
                <div>{{ entry.text }}</div>
              </template>
              <template v-else-if="entry.kind === 'roll'">
                <div class="roll-card">
                  <div>
                    <strong>{{ entry.authorName }}</strong> rolled <span class="badge">{{ entry.expression }}</span>
                    <span v-if="entry.mode !== 'normal'" class="badge">{{ entry.mode }}</span>
                    <span class="chat-meta">{{ formatTime(entry.at) }}</span>
                  </div>
                  <div class="muted" style="font-size: 0.85rem">[{{ entry.rolls.join(", ") }}] = <strong>{{ entry.total }}</strong></div>
                </div>
              </template>
              <template v-else-if="entry.kind === 'attack'">
                <div class="roll-card">
                  <div>
                    <strong>{{ entry.attackerName }}</strong> → <strong>{{ entry.targetName }}</strong> with {{ entry.weaponName }}
                    <span v-if="entry.mode !== 'normal'" class="badge">{{ entry.mode }}</span>
                    <span class="chat-meta">{{ formatTime(entry.at) }}</span>
                  </div>
                  <div class="muted" style="font-size: 0.85rem">
                    d20 [{{ entry.d20Rolls.join(", ") }}] {{ formatBonus(entry.attackBonus) }} =
                    <strong>{{ entry.attackTotal }}</strong> vs AC {{ entry.targetAc }} —
                    <strong :class="entry.critical ? 'roll-crit' : entry.hit ? 'roll-hit' : 'roll-miss'">{{ entry.critical ? "Critical hit!" : entry.hit ? "Hit" : "Miss" }}</strong>
                  </div>
                  <div v-if="entry.hit" class="muted" style="font-size: 0.85rem">
                    Damage <span v-if="entry.damageExpression" class="badge">{{ entry.damageExpression }}</span>
                    <template v-if="entry.damageRolls.length">[{{ entry.damageRolls.join(", ") }}]</template> =
                    <strong>{{ entry.damageTotal }}</strong><template v-if="entry.damageType"> {{ entry.damageType }}</template>
                    <template v-if="entry.critical"> (dice doubled)</template>
                  </div>
                </div>
              </template>
              <template v-else-if="entry.kind === 'check'">
                <div class="roll-card">
                  <div><strong>{{ entry.characterName }}</strong> · {{ entry.label }} <span class="chat-meta">{{ formatTime(entry.at) }}</span></div>
                  <div class="muted" style="font-size: 0.85rem">
                    d20 [{{ entry.rolls.join(", ") }}] {{ formatBonus(entry.bonus) }} = <strong>{{ entry.total }}</strong>
                    <span v-if="entry.isNatural20" class="roll-crit"> · Natural 20</span><span v-else-if="entry.isNatural1" class="roll-miss"> · Natural 1</span>
                    <template v-if="entry.dc"> vs DC {{ entry.dc }}</template>
                    <template v-if="entry.success === true"> · <span class="roll-crit">Success</span></template>
                    <template v-else-if="entry.success === false"> · <span class="roll-miss">Failure</span></template>
                  </div>
                  <div v-if="entry.helpedBy" class="muted" style="font-size: 0.78rem">Helped by {{ entry.helpedBy }} (Advantage)</div>
                  <div v-if="entry.outcome" class="check-log-outcome">{{ entry.outcome }}</div>
                  <div v-if="entry.condition" class="check-log-outcome"><strong>{{ entry.characterName }}</strong> is now {{ entry.condition }}.</div>
                </div>
              </template>
              <template v-else-if="entry.kind === 'damage'">
                <div class="roll-card">
                  <div>
                    <template v-if="entry.healing"><strong>{{ entry.targetName }}</strong> regains <strong>{{ entry.newHp - entry.previousHp }}</strong> HP</template>
                    <template v-else><strong>{{ entry.targetName }}</strong> takes <strong>{{ entry.adjustedAmount }}</strong><template v-if="entry.damageType"> {{ entry.damageType }}</template> damage</template>
                    ({{ entry.source.kind === "attack" ? entry.source.weaponName : `${entry.source.expression}${entry.source.rolls.length ? `: [${entry.source.rolls.join(", ")}]` : ""}` }}<template v-if="!entry.healing && entry.adjustedAmount !== entry.amount">, {{ entry.amount }} before resistances</template><template v-if="entry.temporaryHpLost > 0">, {{ entry.temporaryHpLost }} to temporary HP</template>)
                    <span class="chat-meta">{{ formatTime(entry.at) }}</span>
                  </div>
                  <div class="muted" style="font-size: 0.85rem">{{ entry.previousHp }} → {{ entry.newHp }} / {{ entry.maxHp }} HP<template v-if="entry.newHp === 0 && !entry.healing"> · down</template></div>
                </div>
              </template>
              <template v-else>
                <span class="error-text">{{ entry.message }}</span>
              </template>
            </div>
          </div>
        </div>

        <form @submit.prevent="sendChat" style="margin-top: 0.75rem">
          <input v-model="chatText" type="text" placeholder="Say something…" />
        </form>
      </div>

      <div v-if="sidebarTab === 'journal'" class="sidebar-panel">
        <JournalList :campaign-id="scene.campaignId" :is-gm="scene.role === 'gm'" :scene-name="scene.name" can-roll :check-log-revision="checkLogRevision" @roll-check="openJournalCheck($event)" />
      </div>
    </div>

    <div class="vtt-toolbar">
      <div
        class="bottom-bar-char"
        :class="{ 'opens-sheet': !!bottomBarSheetId }"
        :role="bottomBarSheetId ? 'button' : undefined"
        :tabindex="bottomBarSheetId ? 0 : undefined"
        :title="bottomBarSheetId ? 'Open the full character sheet' : undefined"
        @click="bottomBarSheetId && openCharacterSheet(bottomBarSheetId)"
        @keydown.enter.prevent="bottomBarSheetId && openCharacterSheet(bottomBarSheetId)"
        @keydown.space.prevent="bottomBarSheetId && openCharacterSheet(bottomBarSheetId)"
      >
        <template v-if="scene.role === 'gm' && selectedToken">
          <span class="bottom-bar-char-portrait" :style="selectedToken.image ? { backgroundImage: `url(${backendAssetUrl(selectedToken.image)})` } : {}">{{ selectedToken.image ? '' : initials(selectedToken.name) }}</span>
          <div><div class="bottom-bar-char-name">{{ selectedToken.name }}</div><div class="bottom-bar-char-hp">Selected token · {{ selectedToken.gmOnly ? 'Hidden' : 'Visible' }} · X {{ selectedToken.x }}, Y {{ selectedToken.y }}</div></div>
        </template>
        <template v-else-if="scene.role === 'gm'">
          <div><div class="bottom-bar-char-name">GM Controls</div><div class="bottom-bar-char-hp">Select a creature to use its actions.</div></div>
        </template>
        <template v-else-if="activeCharacter">
          <span
            class="bottom-bar-char-portrait"
            :class="{ 'has-image': !!activeCharacter.image }"
            :style="activeCharacter.image ? { backgroundImage: `url(${backendAssetUrl(activeCharacter.image)})` } : {}"
          >{{ activeCharacter.image ? "" : initials(activeCharacter.name) }}</span>
          <div>
            <div class="bottom-bar-char-name">
              {{ activeCharacter.name }} — {{ classSummary(activeCharacter) }}
            </div>
            <div class="bottom-bar-char-hp">
              HP {{ activeCharacter.currentHp }}/{{ activeCharacter.maxHp }}<template v-if="activeCharacter.temporaryHp"> +{{ activeCharacter.temporaryHp }}</template> · AC {{ activeCharacter.computed.armorClass }} · {{ activeCharacter.currencyGp }} gp
            </div>
            <div class="bottom-bar-char-status-row">
              <span class="bottom-bar-char-status" :class="hpStatus(activeCharacter).klass">{{ hpStatus(activeCharacter).text }}</span>
              <span v-if="activeCharacter.heroicInspiration" class="bottom-bar-tag is-inspired" title="Heroic Inspiration: reroll any die you roll, once">✦ Inspired</span>
              <span
                v-for="condition in activeCharacter.conditions"
                :key="condition.id"
                class="bottom-bar-tag is-condition"
                :title="condition.source ? `From ${condition.source}` : undefined"
              >{{ condition.name }}<template v-if="condition.durationType === 'rounds' && condition.remainingRounds !== null"> · {{ condition.remainingRounds }} rd</template></span>
            </div>
          </div>
        </template>
        <span v-else class="muted" style="font-size: 0.8rem">No character selected</span>
      </div>

      <div v-if="scene.role !== 'gm' || selectedToken" class="bottom-bar-actions">
        <div v-if="combat" class="bottom-bar-ap">
          <span>Action</span>
          <span class="pip lg" :class="{ filled: actionAvailable }" />
          <span style="margin-left: 0.5rem">Bonus</span>
          <span class="pip lg" :class="{ filled: bonusActionAvailable }" />
          <span style="margin-left: 0.5rem">Reaction</span>
          <span class="pip lg" :class="{ filled: canReact }" />
          <span style="margin-left: 0.5rem">Move {{ movementRemainingFeet }} ft</span>
        </div>
        <div v-else class="bottom-bar-ap bottom-bar-exploring">Exploring · move and act freely until combat starts</div>
        <div class="bottom-bar-quickslots">
          <button
            v-for="action in displayedQuickActions"
            :key="action.label"
            class="quick-action"
            :class="{ selected: pendingAction?.action.label === action.label }"
            type="button"
            :disabled="action.label !== 'Inventory' && (!canAct || !canAffordAction(action))"
            :title="action.label !== 'Inventory' && !canAct ? 'Wait for your turn' : !canAffordAction(action) ? `No ${economyLabel(action.economy)} left this turn` : action.detail"
            @mouseenter="selectedQuickAction = action"
            @focus="selectedQuickAction = action"
            @click="useQuickAction(action)"
          >
            <span class="quick-action-icon">{{ action.icon }}</span>
            <span class="quick-action-label">{{ action.label }}</span>
            <span class="quick-action-cost">{{ action.economy === 'free' ? action.note : economyLabel(action.economy) }}</span>
          </button>
        </div>
      </div>

      <div v-if="scene.role === 'gm' && !selectedToken" class="gm-context-actions">
        <button class="secondary" :class="{ active: mode === 'select' }" @click="mode = 'select'">⌖ Select</button><button class="secondary" :class="{ active: mode === 'ping' }" @click="mode = 'ping'">◎ Ping</button><button class="secondary" :class="{ active: mode === 'fog' }" @click="mode = 'fog'">◫ Reveal Fog</button><button class="secondary" :class="{ active: showTokenBrowser }" @click="showTokenBrowser = true">● Spawn Token</button><button class="secondary" @click="startCombat">⚔ Encounter</button>
      </div>

      <div v-if="selectedQuickAction" class="action-detail-card">
        <div class="action-detail-heading">
          <span>{{ selectedQuickAction.icon }}</span>
          <div><strong>{{ selectedQuickAction.label }}</strong><small>{{ economyLabel(selectedQuickAction.economy) }}</small></div>
        </div>
        <p>{{ selectedQuickAction.detail }}</p>
        <div v-if="selectedQuickAction.economy === 'movement'" class="repeat-penalties">
          <span>{{ movementRemainingFeet }} ft left this turn</span><span>Difficult terrain costs double</span>
        </div>
      </div>

      <div v-if="scene.role === 'gm'" class="bottom-bar-utility">
        <button class="secondary" :class="{ active: previewAsPlayer }" @click="previewAsPlayer = !previewAsPlayer">
          {{ previewAsPlayer ? "◑ Previewing as Player" : "◑ Preview as Player" }}
        </button>
        <button class="secondary" @click="openSceneSettings()">⚙ Scene Settings</button>
      </div>
    </div>

    <div v-if="showAddToken" class="modal-backdrop" @click.self="showAddToken = false">
      <div class="modal">
        <h3 style="margin-top: 0">Add Token</h3>
        <form @submit.prevent="handleAddToken">
          <label>
            Link to a party character (optional)
            <select v-model="newTokenCharacterId">
              <option :value="null">— none —</option>
              <option v-for="c in partyCharacters" :key="c.id" :value="c.id">{{ c.name }}</option>
            </select>
          </label>
          <label v-if="!newTokenCharacterId">
            Token name
            <input v-model="newTokenName" type="text" :required="!newTokenCharacterId" />
          </label>
          <label style="flex-direction: row; align-items: center; gap: 0.5rem">
            <input v-model="newTokenGmOnly" type="checkbox" style="width: auto" />
            Hidden from players
          </label>
          <label>
            Vision radius (grid cells, blank = doesn't reveal fog)
            <input v-model.number="newTokenVisionRadius" type="number" min="0" />
          </label>
          <div style="display: flex; gap: 0.5rem">
            <button type="submit">Add to Scene</button>
            <button type="button" class="secondary" @click="showAddToken = false">Cancel</button>
          </div>
        </form>
      </div>
    </div>

    <div v-if="showCreateScene" class="modal-backdrop" @click.self="showCreateScene = false">
      <div class="modal">
        <h3 style="margin-top: 0">New Scene</h3>
        <form @submit.prevent="handleCreateScene">
          <label>
            Scene name
            <input v-model="newSceneName" type="text" required autofocus />
          </label>
          <div style="display: flex; gap: 0.5rem">
            <button type="submit">Create</button>
            <button type="button" class="secondary" @click="showCreateScene = false">Cancel</button>
          </div>
        </form>
      </div>
    </div>

    <div v-if="showMapUploadPrompt" class="modal-backdrop" @click.self="skipMapUploadForNewScene">
      <div class="modal">
        <h3 style="margin-top: 0">Add a map image?</h3>
        <p class="muted" style="margin-top: 0.25rem; margin-bottom: 1rem">Choose a battle map now, or skip and add one later from Scene Settings.</p>
        <div style="display: flex; gap: 0.5rem">
          <button type="button" @click="goToNewSceneAndUpload">Upload image</button>
          <button type="button" class="secondary" @click="skipMapUploadForNewScene">Skip</button>
        </div>
      </div>
    </div>

    <input ref="newSceneMapInput" type="file" accept="image/jpeg,image/png,image/webp" hidden :disabled="mapUploading" @change="handleNewSceneMapUpload" />

    <div v-if="showSceneSettings" class="modal-backdrop" @click.self="closeSceneSettings">
      <div class="modal" style="width: min(520px, 90vw)">
        <h3 style="margin-top: 0">Scene Settings</h3>
        <div class="settings-tabs">
          <button class="secondary" :class="{ active: settingsTab === 'general' }" @click="settingsTab = 'general'">General</button>
          <button class="secondary" :class="{ active: settingsTab === 'grid' }" @click="settingsTab = 'grid'">Grid</button>
        </div>

        <template v-if="settingsTab === 'general'">
          <label>
            Scene name
            <input v-model="sceneNameForm" type="text" maxlength="120" />
          </label>
          <button type="button" style="align-self: flex-start" :disabled="savingName || !sceneNameForm.trim()" @click="saveSceneName">Rename</button>

          <h4 style="margin: 1.25rem 0 0.4rem">Map</h4>
          <p class="muted" style="font-size: 0.85rem; margin-top: 0">
            JPG, PNG, or WebP, up to 15MB. Rendered at its own resolution - use the Grid tab to line the grid up with it.
          </p>
          <label>
            Map image
            <input type="file" accept="image/jpeg,image/png,image/webp" :disabled="mapUploading" @change="handleMapUpload" />
          </label>
          <p v-if="mapUploading" class="muted">Uploading…</p>
          <p v-if="uploadError" class="error-text">{{ uploadError }}</p>
        </template>

        <template v-else>
          <div class="score-grid">
            <label>
              Grid size (px)
              <input v-model.number="gridForm.gridSize" type="number" min="10" max="500" @input="previewGrid" />
            </label>
            <label>
              Offset X
              <input v-model.number="gridForm.gridOffsetX" type="number" @input="previewGrid" />
            </label>
            <label>
              Offset Y
              <input v-model.number="gridForm.gridOffsetY" type="number" @input="previewGrid" />
            </label>
            <label>
              Width (cells)
              <input v-model.number="gridForm.width" type="number" min="1" max="200" @input="previewGrid" />
            </label>
            <label>
              Height (cells)
              <input v-model.number="gridForm.height" type="number" min="1" max="200" @input="previewGrid" />
            </label>
            <label>
              Distance per square (ft)
              <input v-model.number="gridForm.feetPerCell" type="number" min="0.1" step="0.5" @input="previewGrid" />
            </label>
            <label>
              Grid opacity (%)
              <input v-model.number="gridForm.gridOpacity" type="number" min="0" max="100" @input="previewGrid" />
            </label>
          </div>
          <label style="flex-direction: row; align-items: center; gap: 0.5rem; margin-top: 0.75rem">
            <input v-model="gridForm.gridVisible" type="checkbox" style="width: auto" @change="previewGrid" />
            Show grid lines
          </label>
          <label style="flex-direction: row; align-items: center; gap: 0.5rem">
            <input v-model="gridForm.snapToGrid" type="checkbox" style="width: auto" />
            Snap tokens to grid
          </label>
          <button type="button" class="secondary" style="align-self: flex-start; margin-top: 0.75rem" @click="startAlign">Align Grid Visually</button>
          <p class="muted" style="font-size: 0.8rem">Changes preview live on the map behind this dialog - Save to keep them, or close without saving to discard.</p>
        </template>

        <div style="display: flex; gap: 0.5rem; margin-top: 1rem">
          <button v-if="settingsTab === 'grid'" type="button" :disabled="gridSaving" @click="saveGrid">Save</button>
          <button type="button" class="secondary" @click="closeSceneSettings">Close</button>
        </div>
      </div>
    </div>
  </div>
</template>
