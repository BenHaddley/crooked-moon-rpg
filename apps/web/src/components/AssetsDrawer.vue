<script setup lang="ts">
import { ref, computed, watch, onMounted, onBeforeUnmount } from "vue";
import type { AssetFile, AssetLibrarySummary } from "@crooked-moon/schema";
import { api } from "../api/client.js";
import { backendAssetUrl } from "../api/urls.js";
import {
  isLocalFolderSupported,
  describeLocalFolderSupport,
  connectLocalFolder,
  tryReconnectLocalFolder,
  listLocalAssets,
  getLocalPreviewUrl,
  uploadLocalAssetFile,
  type LocalAssetEntry,
} from "../services/localAssetFolder.js";

export type AssetBrowserPayload = { assetFileId: string; name: string; thumbnailUrl: string | null; category: string };

const props = defineProps<{ open: boolean }>();
const emit = defineEmits<{
  close: [];
  "drag-start": [payload: AssetBrowserPayload];
  place: [payload: AssetBrowserPayload];
}>();

// ---------------------------------------------------------------------
// Filename/category parsing - the library gives us a raw relativePath and
// a folder-derived category; everything human-readable (title, size badge,
// breadcrumb labels) is derived from those client-side rather than a
// schema change, since Forgotten Adventures' own naming is consistent
// enough to parse heuristically ("Coffin_Black_A_Cloth_Purple_1x2.png").
// This intentionally does NOT try to reorder words into "natural" English
// (e.g. moving "Coffin" to the front) - that needs real per-asset
// metadata to do reliably across 60k+ files; cleaning spacing/casing and
// pulling the trailing WxH size code out into its own badge is what's
// actually derivable without guessing.
// ---------------------------------------------------------------------
function stripExt(name: string): string {
  const i = name.lastIndexOf(".");
  return i > 0 ? name.slice(0, i) : name;
}
function humanizeSegment(seg: string): string {
  return seg.replace(/^!/, "").replace(/_/g, " ").trim();
}
function parseAssetDisplay(file: AssetFile): { title: string; shortTitle: string; dims: string | null } {
  const base = stripExt(file.name);
  const tokens = base.split("_").filter(Boolean);
  let dims: string | null = null;
  const last = tokens[tokens.length - 1];
  if (last && /^\d+x\d+$/i.test(last)) {
    dims = last.toLowerCase().replace("x", "×");
    tokens.pop();
  }
  const title = tokens.join(" ") || base;
  // The grid card only has room for a couple of words before every card
  // starts looking identical - the full title (with every colour/material
  // variant word) lives in the hover preview and selected panel instead.
  const shortTitle = tokens.slice(0, 2).join(" ") || title;
  return { title, shortTitle, dims };
}
function categoryLeaf(category: string): string {
  const segments = category.split("/").filter(Boolean);
  const last = segments[segments.length - 1];
  return last ? humanizeSegment(last) : "";
}

// Facets beyond the folder tree - Forgotten Adventures' own filenames
// already encode colour/material/variant words after the base object name
// ("Coffin_Black_A_Cloth_Purple_1x2.png" -> Black/Cloth/Purple), so these
// are mined straight out of the tokens parseAssetDisplay() already knows
// how to split, rather than needing new per-asset metadata or a server
// change. Deliberately scoped to just the currently-loaded page of results
// (not the whole 60k+-file library) - a real, cheap "what shows up a lot in
// what I'm already looking at" facet, not an attempt at a global taxonomy.
function facetTokensFor(file: AssetFile): string[] {
  const base = stripExt(file.name);
  const tokens = base.split("_").filter(Boolean);
  if (tokens.length && /^\d+x\d+$/i.test(tokens[tokens.length - 1])) tokens.pop();
  // Drop the leading object-name token and single-letter variant codes
  // (the "A"/"B" in "Coffin_Black_A_..." - a version marker, not a facet).
  return tokens.slice(1).filter((t) => t.length > 1 && !/^\d+$/.test(t));
}

// ---------------------------------------------------------------------
// Category tree - built client-side from the flat distinct-category list
// (a few hundred rows, fetched once), since each row is just a file's own
// leaf folder - shared path prefixes reconstruct the real hierarchy.
// ---------------------------------------------------------------------
interface CategoryNode {
  raw: string; // full "FA_Assets/..." path used as the server-side filter value
  label: string;
  children: Map<string, CategoryNode>;
}
function buildCategoryTree(categories: string[]): CategoryNode {
  const root: CategoryNode = { raw: "", label: "All", children: new Map() };
  for (const full of categories) {
    const segments = full.split("/").filter(Boolean);
    let node = root;
    let rawPath = "";
    for (let i = 0; i < segments.length; i++) {
      if (i === 0) { rawPath = segments[0]; continue; } // drop the "FA_Assets" root segment itself
      const seg = segments[i];
      rawPath += "/" + seg;
      let child = node.children.get(seg);
      if (!child) {
        child = { raw: rawPath, label: humanizeSegment(seg), children: new Map() };
        node.children.set(seg, child);
      }
      node = child;
    }
  }
  return root;
}
const categoriesFlat = ref<string[]>([]);
const categoryTree = computed(() => buildCategoryTree(categoriesFlat.value));
// Breadcrumb trail of chosen nodes, root-first.
const categoryPath = ref<CategoryNode[]>([]);
const currentCategoryNode = computed(() => categoryPath.value[categoryPath.value.length - 1] ?? categoryTree.value);
const categoryChildren = computed(() => [...currentCategoryNode.value.children.values()].sort((a, b) => a.label.localeCompare(b.label)));
function enterCategory(node: CategoryNode) {
  categoryPath.value = [...categoryPath.value, node];
}
function goToBreadcrumb(index: number) {
  // index -1 = root ("All")
  categoryPath.value = index < 0 ? [] : categoryPath.value.slice(0, index + 1);
}

// One representative thumbnail per visible category folder, so browsing
// categories reads as a shelf of picture tiles instead of a wall of plain
// text buttons - closer to how the grid itself already looks. Fetched
// lazily (one small `limit=1` request per newly-visible category, cached
// forever per session) rather than eagerly for the whole tree, since only
// a handful of tiles are ever on screen at once.
const categoryThumbnails = ref<Map<string, string | null>>(new Map());
const categoryThumbRequested = new Set<string>();
// No { immediate: true } here (deliberately, after a real bug): `library`
// is declared later in this file via `const`, and an immediate watcher
// callback runs synchronously during setup - before that declaration has
// executed - which threw a TDZ ReferenceError on every mount. Not needed
// for correctness either: categoryChildren starts empty (categoriesFlat
// hasn't loaded yet) and only becomes non-empty once real data arrives,
// which the watcher already reacts to on its own.
watch(categoryChildren, (children) => {
  if (!library.value) return;
  for (const node of children) {
    if (categoryThumbRequested.has(node.raw)) continue;
    categoryThumbRequested.add(node.raw);
    api
      .get<{ assets: AssetFile[] }>(`/asset-libraries/${library.value.id}/assets?category=${encodeURIComponent(node.raw)}&limit=1`)
      .then((page) => {
        const thumb = page.assets[0] ? thumbnailUrl(page.assets[0]) : null;
        categoryThumbnails.value = new Map(categoryThumbnails.value).set(node.raw, thumb);
      })
      .catch(() => {});
  }
});

// ---------------------------------------------------------------------
// Small localStorage-backed prefs - per-browser GM conveniences, not
// server state (no multi-device sync needed for "which props do I reuse
// a lot" or "leave the drawer wide").
// ---------------------------------------------------------------------
function loadJSON<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}
function saveJSON(key: string, value: unknown) {
  try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* private mode etc - just don't persist */ }
}

type FavoriteEntry = { id: string; name: string; thumbnailUrl: string | null; category: string };

const pinned = ref(loadJSON("crooked-moon-assets-pinned", false));
watch(pinned, (v) => saveJSON("crooked-moon-assets-pinned", v));
const viewMode = ref<"grid" | "list">(loadJSON("crooked-moon-assets-view", "grid"));
watch(viewMode, (v) => saveJSON("crooked-moon-assets-view", v));
const drawerWidth = ref(loadJSON("crooked-moon-assets-width", 360));
watch(drawerWidth, (v) => saveJSON("crooked-moon-assets-width", v));
// 0 = auto-fit to width (default); 2/3/4 = a fixed column count regardless
// of the current drawer width.
const columns = ref(loadJSON("crooked-moon-assets-columns", 0));
watch(columns, (v) => saveJSON("crooked-moon-assets-columns", v));

const favorites = ref<Map<string, FavoriteEntry>>(new Map(Object.entries(loadJSON<Record<string, FavoriteEntry>>("crooked-moon-assets-favorites", {}))));
function persistFavorites() { saveJSON("crooked-moon-assets-favorites", Object.fromEntries(favorites.value)); }
function isFavorite(id: string): boolean { return favorites.value.has(id); }
function toggleFavorite(file: AssetFile) {
  if (favorites.value.has(file.id)) favorites.value.delete(file.id);
  else favorites.value.set(file.id, { id: file.id, name: file.name, thumbnailUrl: thumbnailUrl(file), category: file.category });
  favorites.value = new Map(favorites.value);
  persistFavorites();
}

// ---------------------------------------------------------------------
// Collections - GM-curated subsets ("Village", "Dungeon", "Tavern"...) of
// a handful of commonly-reused assets out of the 60k+ library. Same
// per-browser localStorage convenience state as Favorites/Recent - no
// multiplayer sync needed for this.
// ---------------------------------------------------------------------
const DEFAULT_COLLECTION_NAMES = ["Village", "Dungeon", "Forest", "Tavern"];
const collections = ref<Record<string, FavoriteEntry[]>>(
  loadJSON("crooked-moon-assets-collections", Object.fromEntries(DEFAULT_COLLECTION_NAMES.map((n) => [n, []]))),
);
function persistCollections() { saveJSON("crooked-moon-assets-collections", collections.value); }
const activeCollection = ref<string | null>(null);
const newCollectionName = ref("");
const showNewCollectionInput = ref(false);
function createCollection(name: string) {
  const trimmed = name.trim();
  if (!trimmed || collections.value[trimmed]) return;
  collections.value = { ...collections.value, [trimmed]: [] };
  persistCollections();
  activeCollection.value = trimmed;
  tab.value = "collection";
  showNewCollectionInput.value = false;
  newCollectionName.value = "";
}
function deleteCollection(name: string) {
  const next = { ...collections.value };
  delete next[name];
  collections.value = next;
  persistCollections();
  if (activeCollection.value === name) { activeCollection.value = null; tab.value = "all"; }
}
function isInCollection(name: string, assetId: string): boolean {
  return !!collections.value[name]?.some((e) => e.id === assetId);
}

// Each starter collection above is an empty shell until this runs once and
// fills it with a handful of real, on-theme assets - picked by matching a
// keyword against the library's own category names (Forgotten Adventures'
// taxonomy uses names like "Core_Settlements"/"Core_Dungeon"/"Core_Nature",
// so this is deliberately loose substring matching, not an exact lookup).
// Guarded by a single "have we ever seeded" flag rather than "is the
// collection currently empty" so a GM who deliberately empties Tavern back
// out never has it silently refilled behind their back later.
const STARTER_COLLECTION_KEYWORDS: Record<string, string[]> = {
  Village: ["settlement", "village", "town"],
  Dungeon: ["dungeon", "cave", "crypt"],
  Forest: ["nature", "forest", "tree", "plant"],
  Tavern: ["tavern", "inn", "furniture"],
};
async function seedStarterCollections() {
  if (!library.value || loadJSON("crooked-moon-assets-collections-seeded", false)) return;
  saveJSON("crooked-moon-assets-collections-seeded", true);
  const seeded = { ...collections.value };
  let changed = false;
  for (const [name, keywords] of Object.entries(STARTER_COLLECTION_KEYWORDS)) {
    if (!seeded[name] || seeded[name].length > 0) continue;
    const matchingCategory = categoriesFlat.value.find((c) => keywords.some((k) => c.toLowerCase().includes(k)));
    if (!matchingCategory) continue;
    try {
      const page = await api.get<{ assets: AssetFile[] }>(
        `/asset-libraries/${library.value.id}/assets?category=${encodeURIComponent(matchingCategory)}&limit=8`,
      );
      if (page.assets.length === 0) continue;
      seeded[name] = page.assets.map((a) => ({ id: a.id, name: a.name, thumbnailUrl: thumbnailUrl(a), category: a.category }));
      changed = true;
    } catch {
      // Best-effort - a failed seed just leaves that one collection empty
      // for the GM to fill in by hand, same as before this feature existed.
    }
  }
  if (changed) {
    collections.value = seeded;
    persistCollections();
  }
}
function toggleInCollection(name: string, asset: AssetFile) {
  const list = collections.value[name] ?? [];
  const exists = list.some((e) => e.id === asset.id);
  const nextList = exists
    ? list.filter((e) => e.id !== asset.id)
    : [...list, { id: asset.id, name: asset.name, thumbnailUrl: thumbnailUrl(asset), category: asset.category }];
  collections.value = { ...collections.value, [name]: nextList };
  persistCollections();
}

const RECENT_LIMIT = 30;
const recent = ref<FavoriteEntry[]>(loadJSON("crooked-moon-assets-recent", []));
function pushRecentEntry(entry: FavoriteEntry) {
  recent.value = [entry, ...recent.value.filter((r) => r.id !== entry.id)].slice(0, RECENT_LIMIT);
  saveJSON("crooked-moon-assets-recent", recent.value);
}
function pushRecent(file: AssetFile) {
  pushRecentEntry({ id: file.id, name: file.name, thumbnailUrl: thumbnailUrl(file), category: file.category });
}
// Called by GameView once a placement actually commits (not when "Place" is
// merely clicked - that only arms placement mode, the asset may still be
// repositioned or cancelled before a map click actually creates it).
defineExpose({
  addRecent(entry: { id: string; name: string; thumbnailUrl: string | null; category: string }) {
    pushRecentEntry(entry);
  },
});

// ---------------------------------------------------------------------
// Library / search / pagination
// ---------------------------------------------------------------------
const library = ref<AssetLibrarySummary | null>(null);
const tab = ref<"all" | "favorites" | "recent" | "collection" | "new">("all");
const search = ref("");
const assets = ref<AssetFile[]>([]);
const nextCursor = ref<string | null>(null);
const loading = ref(false);
let searchDebounce: ReturnType<typeof setTimeout> | null = null;

// ---------------------------------------------------------------------
// Local folder ("My Computer") - browsed entirely client-side via the File
// System Access API, nothing uploads until a specific file is placed. See
// services/localAssetFolder.ts for the browser-API plumbing; this is just
// the drawer state and the source-aware branches in thumbnailUrl()/
// displayedAssets/place() below that let the same grid/list/selected-panel
// markup serve both the server library and a local folder without two
// parallel copies of that rendering. Declared after `search` above since
// filteredLocalEntries reads it eagerly via the immediate watcher below.
// ---------------------------------------------------------------------
const sourceMode = ref<"library" | "local">("library");
const localSupported = isLocalFolderSupported();
const localFolderConnected = ref(false);
const localFolderError = ref<string | null>(null);
const localEntries = ref<LocalAssetEntry[]>([]);
const localPreviewUrls = ref<Map<string, string>>(new Map());
const localUploadedIds = ref<Map<string, string>>(new Map());
const placingLocalId = ref<string | null>(null);
const LOCAL_PAGE_SIZE = 60;
const localVisibleCount = ref(LOCAL_PAGE_SIZE);

async function handleConnectFolder() {
  localFolderError.value = null;
  try {
    const handle = await connectLocalFolder();
    localEntries.value = await listLocalAssets(handle);
    localFolderConnected.value = true;
  } catch (err) {
    localFolderError.value = err instanceof Error ? err.message : "Couldn't access that folder";
  }
}

const filteredLocalEntries = computed(() => {
  const q = search.value.trim().toLowerCase();
  if (!q) return localEntries.value;
  return localEntries.value.filter((e) => e.name.toLowerCase().includes(q) || e.relativePath.toLowerCase().includes(q));
});
const visibleLocalEntries = computed(() => filteredLocalEntries.value.slice(0, localVisibleCount.value));
const localMoreAvailable = computed(() => filteredLocalEntries.value.length > localVisibleCount.value);

function localEntryToAssetFile(entry: LocalAssetEntry): AssetFile {
  return {
    id: entry.relativePath,
    libraryId: "local",
    archiveId: "",
    relativePath: entry.relativePath,
    name: entry.name,
    category: entry.category || "My Computer",
    width: null,
    height: null,
    sizeBytes: 0,
    thumbnailPath: null,
    createdAt: "",
  };
}

// Lazily resolves a local, in-browser preview for whatever's currently
// visible - never the whole folder at once, same "one page at a time"
// shape as the server library's own paginated fetch.
watch(
  visibleLocalEntries,
  (list) => {
    for (const entry of list) {
      if (localPreviewUrls.value.has(entry.relativePath)) continue;
      getLocalPreviewUrl(entry.handle)
        .then((url) => {
          localPreviewUrls.value = new Map(localPreviewUrls.value).set(entry.relativePath, url);
        })
        .catch(() => {});
    }
  },
  { immediate: true },
);

onBeforeUnmount(() => {
  for (const url of localPreviewUrls.value.values()) URL.revokeObjectURL(url);
});

/** Uploads (or reuses a prior upload of) the given local file, returning its real asset_files id. */
async function resolveLocalUpload(entry: LocalAssetEntry): Promise<string> {
  const cached = localUploadedIds.value.get(entry.relativePath);
  if (cached) return cached;
  const { assetFileId } = await uploadLocalAssetFile(entry.handle);
  localUploadedIds.value.set(entry.relativePath, assetFileId);
  return assetFileId;
}

// Only auto-picks a starting source once - a GM who deliberately switches
// back to the (still-empty) library tab afterward shouldn't get fought on
// every open/close of the drawer.
let didAutoSelectSource = false;
async function ensureLibraryLoaded() {
  if (library.value) return;
  const libraries = await api.get<AssetLibrarySummary[]>("/asset-libraries");
  library.value = libraries[0] ?? null;
  if (library.value) {
    categoriesFlat.value = await api.get<string[]>(`/asset-libraries/${library.value.id}/categories`);
    void seedStarterCollections();
  } else if (!didAutoSelectSource && localSupported) {
    // Nothing imported server-side - "Connect Folder" is the actionable
    // thing to put in front of a GM here, not a dead end pointing at
    // Settings for a server-hosted library they may never set up.
    sourceMode.value = "local";
  }
  didAutoSelectSource = true;
}

async function loadPage(reset: boolean) {
  if (!library.value || loading.value || tab.value !== "all") return;
  loading.value = true;
  try {
    const params = new URLSearchParams();
    if (search.value.trim()) params.set("search", search.value.trim());
    if (categoryPath.value.length) params.set("category", currentCategoryNode.value.raw);
    if (!reset && nextCursor.value) params.set("cursor", nextCursor.value);
    params.set("limit", "60");
    const page = await api.get<{ assets: AssetFile[]; nextCursor: string | null }>(`/asset-libraries/${library.value.id}/assets?${params}`);
    assets.value = reset ? page.assets : [...assets.value, ...page.assets];
    nextCursor.value = page.nextCursor;
  } finally {
    loading.value = false;
  }
}

// Distinct from the "Recent" tab (which tracks what a GM has recently
// *placed* on a map, from localStorage) - this is what actually just
// landed *in the library*, straight from the server, so a GM who just ran
// a big import/reindex can jump straight to the new files instead of
// hunting through categories for them. Re-fetched fresh each time the
// drawer opens (see the `open` watcher below) rather than cached
// indefinitely, since an import could easily have finished while the
// drawer was closed.
const newlyAdded = ref<AssetFile[]>([]);
const newlyAddedLoaded = ref(false);
async function loadNewlyAdded() {
  if (!library.value || newlyAddedLoaded.value) return;
  newlyAddedLoaded.value = true;
  newlyAdded.value = await api.get<AssetFile[]>(`/asset-libraries/${library.value.id}/assets/recent?limit=40`);
}

// "Surprise me" - one random asset from the library, scoped to whatever
// category the GM currently has open so a reroll stays relevant instead of
// pulling from the whole 60k+-file library every time. Selecting it (not
// placing it outright) matches how clicking a grid card works elsewhere -
// the GM still gets to look at it and decide before it lands on the map.
const surprising = ref(false);
async function surpriseMe() {
  if (!library.value || surprising.value) return;
  surprising.value = true;
  try {
    const category = categoryPath.value.length ? currentCategoryNode.value.raw : undefined;
    const asset = await api.get<AssetFile>(`/asset-libraries/${library.value.id}/assets/random${category ? `?category=${encodeURIComponent(category)}` : ""}`);
    selectedAsset.value = asset;
  } catch {
    // No assets in scope (e.g. an empty category) - just leave selection
    // as-is rather than showing an error for what's really a no-op.
  } finally {
    surprising.value = false;
  }
}

watch(
  () => props.open,
  async (isOpen) => {
    if (!isOpen) return;
    newlyAddedLoaded.value = false;
    await ensureLibraryLoaded();
    void loadPage(true);
  },
  { immediate: true },
);
watch([search, categoryPath], () => {
  if (searchDebounce) clearTimeout(searchDebounce);
  searchDebounce = setTimeout(() => void loadPage(true), 250);
});
watch(tab, (t) => {
  selectedAsset.value = null;
  if (t === "new") void loadNewlyAdded();
});

const facetSuggestions = computed<string[]>(() => {
  if (sourceMode.value !== "library" || tab.value !== "all") return [];
  const activeWords = new Set(search.value.toLowerCase().trim().split(/\s+/).filter(Boolean));
  const counts = new Map<string, number>();
  for (const asset of assets.value) {
    for (const token of facetTokensFor(asset)) {
      const key = token.toLowerCase();
      if (activeWords.has(key)) continue;
      counts.set(key, (counts.get(key) ?? 0) + 1);
    }
  }
  return [...counts.entries()]
    .filter(([, count]) => count >= 2) // a recurring facet, not a one-off token
    .sort((a, b) => b[1] - a[1])
    .slice(0, 10)
    .map(([word]) => word);
});
function toggleFacet(word: string) {
  search.value = [...search.value.trim().split(/\s+/).filter(Boolean), word].join(" ");
}

function thumbnailUrl(asset: AssetFile): string | null {
  if (asset.libraryId === "local") return localPreviewUrls.value.get(asset.id) ?? null;
  return asset.thumbnailPath ? backendAssetUrl(`/asset-library/${asset.thumbnailPath}`) : null;
}

// Rows actually shown. In local mode this is always the current page of
// the connected folder (search-filtered) - Favorites/Recent/Collections
// are server-library-only concepts, since a local file has no stable id
// across sessions to hang them off. Otherwise, depends on the active tab;
// Favorites/Recent are small, self-contained lists straight from
// localStorage - no pagination/search plumbing needed for those.
const displayedAssets = computed<AssetFile[]>(() => {
  if (sourceMode.value === "local") return visibleLocalEntries.value.map(localEntryToAssetFile);
  if (tab.value === "all") return assets.value;
  if (tab.value === "new") {
    const q = search.value.trim().toLowerCase();
    return q ? newlyAdded.value.filter((f) => f.name.toLowerCase().includes(q)) : newlyAdded.value;
  }
  const source =
    tab.value === "favorites" ? [...favorites.value.values()]
    : tab.value === "collection" ? (activeCollection.value ? collections.value[activeCollection.value] ?? [] : [])
    : recent.value;
  const q = search.value.trim().toLowerCase();
  const filtered = q ? source.filter((r) => r.name.toLowerCase().includes(q)) : source;
  return filtered.map((r) => ({
    id: r.id, libraryId: library.value?.id ?? "", archiveId: "", relativePath: "", name: r.name,
    category: r.category, width: null, height: null, sizeBytes: 0,
    thumbnailPath: r.thumbnailUrl ? r.thumbnailUrl.replace(/^\/asset-library\//, "") : null,
    createdAt: "",
  }));
});

// ---------------------------------------------------------------------
// Selection (click = preview/select, doesn't place yet) + placement
// ---------------------------------------------------------------------
const selectedAsset = ref<AssetFile | null>(null);
function selectAsset(asset: AssetFile) {
  selectedAsset.value = selectedAsset.value?.id === asset.id ? null : asset;
}
function payloadFor(asset: AssetFile): AssetBrowserPayload {
  // Cleaned display title, not the raw filename - this is what GameView
  // shows in its "PLACING: ..." toolbar label and what ends up in Recent.
  return { assetFileId: asset.id, name: parseAssetDisplay(asset).title, thumbnailUrl: thumbnailUrl(asset), category: asset.category };
}
async function place(asset: AssetFile) {
  // Doesn't push to Recent here - "Place" arms GameView's placement mode
  // (ghost preview, click-to-commit), it doesn't create the map asset
  // itself. GameView calls addRecent() above once a click actually commits.
  if (asset.libraryId === "local") {
    const entry = localEntries.value.find((e) => e.relativePath === asset.id);
    if (!entry) return;
    placingLocalId.value = asset.id;
    try {
      const assetFileId = await resolveLocalUpload(entry);
      emit("place", { assetFileId, name: parseAssetDisplay(asset).title, thumbnailUrl: thumbnailUrl(asset), category: asset.category });
      if (!pinned.value) emit("close");
    } catch (err) {
      localFolderError.value = err instanceof Error ? err.message : "Upload failed";
    } finally {
      placingLocalId.value = null;
    }
    return;
  }
  emit("place", payloadFor(asset));
  if (!pinned.value) emit("close");
}
function onDragStart(event: DragEvent, asset: AssetFile) {
  // A local file needs an async upload before it has a real assetFileId to
  // hand off - HTML5 drag events can't await mid-drag, so local-mode cards
  // are click-to-place only (see the template's :draggable binding).
  if (asset.libraryId === "local") return;
  const payload = payloadFor(asset);
  event.dataTransfer?.setData("application/x-crooked-moon-map-asset", JSON.stringify(payload));
  event.dataTransfer!.effectAllowed = "copy";
  pushRecent(asset);
  emit("drag-start", payload);
}

// ---------------------------------------------------------------------
// Hover preview - a larger version of the thumbnail near the cursor,
// since many FA variants (colour/material) only differ subtly.
// ---------------------------------------------------------------------
const hoverAsset = ref<AssetFile | null>(null);
const hoverPos = ref({ x: 0, y: 0 });
let hoverTimer: ReturnType<typeof setTimeout> | null = null;
function onCardEnter(asset: AssetFile, event: MouseEvent) {
  if (hoverTimer) clearTimeout(hoverTimer);
  const target = event.currentTarget as HTMLElement;
  const rect = target.getBoundingClientRect();
  hoverTimer = setTimeout(() => {
    hoverPos.value = { x: rect.right + 8, y: rect.top };
    hoverAsset.value = asset;
  }, 350);
}
function onCardLeave() {
  if (hoverTimer) clearTimeout(hoverTimer);
  hoverAsset.value = null;
}

// ---------------------------------------------------------------------
// Resizable width - drag handle on the panel's right edge.
// ---------------------------------------------------------------------
let resizing = false;
function startResize(event: MouseEvent) {
  resizing = true;
  event.preventDefault();
  const onMove = (e: MouseEvent) => {
    if (!resizing) return;
    drawerWidth.value = Math.min(600, Math.max(340, e.clientX));
  };
  const onUp = () => {
    resizing = false;
    window.removeEventListener("mousemove", onMove);
    window.removeEventListener("mouseup", onUp);
  };
  window.addEventListener("mousemove", onMove);
  window.addEventListener("mouseup", onUp);
}

onMounted(async () => {
  if (props.open) void ensureLibraryLoaded();
  const handle = await tryReconnectLocalFolder();
  if (handle) {
    localEntries.value = await listLocalAssets(handle);
    localFolderConnected.value = true;
  }
});
</script>

<template>
  <div v-if="open" class="assets-drawer-shell">
    <aside class="assets-drawer" :style="{ width: drawerWidth + 'px' }">
      <div class="assets-drawer-resize-handle" @mousedown="startResize" />

      <div class="token-browser-header">
        <h3 style="margin: 0">Assets</h3>
        <div style="display: flex; gap: 0.35rem; align-items: center">
          <button
            class="secondary"
            style="padding: 0.2rem 0.5rem"
            :class="{ active: pinned }"
            :title="pinned ? 'Pinned open - click to auto-close after placing' : 'Unpinned - closes after you place something. Click to pin open.'"
            @click="pinned = !pinned"
          >📌</button>
          <button class="secondary" style="padding: 0.2rem 0.5rem" @click="emit('close')">✕</button>
        </div>
      </div>

      <div v-if="localSupported" class="assets-drawer-tabs">
        <button class="secondary" :class="{ active: sourceMode === 'library' }" @click="sourceMode = 'library'">Forgotten Adventures</button>
        <button class="secondary" :class="{ active: sourceMode === 'local' }" @click="sourceMode = 'local'">💻 My Computer</button>
      </div>

      <div v-if="sourceMode === 'library' && !library" class="muted" style="font-size: 0.85rem; margin-top: 0.75rem">
        <template v-if="!localSupported">No asset library imported yet. {{ describeLocalFolderSupport() }}</template>
        <template v-else>No asset library imported yet - see Settings &gt; Asset Libraries.</template>
      </div>
      <div v-else-if="sourceMode === 'local' && !localFolderConnected" class="assets-local-connect">
        <p class="muted" style="font-size: 0.85rem">
          Browse images straight from your own computer - nothing uploads to the server until you actually place one.
        </p>
        <button @click="handleConnectFolder">📁 Connect Folder</button>
        <p v-if="localFolderError" class="error-text" style="font-size: 0.8rem">{{ localFolderError }}</p>
      </div>
      <template v-else>
        <input v-model="search" type="text" :placeholder="sourceMode === 'local' ? 'Search this folder...' : 'Search assets... (e.g. coffin black)'" style="margin-top: 0.75rem" />

        <div v-if="sourceMode === 'library'" class="assets-drawer-subheader">
          <span class="assets-drawer-library-name">{{ library?.name }}</span>
        </div>

        <div v-if="sourceMode === 'library'" class="assets-drawer-tabs">
          <button class="secondary" :class="{ active: tab === 'all' }" @click="tab = 'all'">All</button>
          <button class="secondary" :class="{ active: tab === 'favorites' }" @click="tab = 'favorites'">★ Favorites ({{ favorites.size }})</button>
          <button class="secondary" :class="{ active: tab === 'recent' }" @click="tab = 'recent'">Recent</button>
          <button class="secondary" :class="{ active: tab === 'new' }" title="Files most recently added to the library, not recently placed" @click="tab = 'new'">🆕 New</button>
        </div>

        <div v-if="sourceMode === 'library'" class="assets-drawer-facets">
          <button
            v-for="name in Object.keys(collections)"
            :key="name"
            class="secondary wall-type-btn"
            :class="{ active: tab === 'collection' && activeCollection === name }"
            :title="`${collections[name].length} asset${collections[name].length === 1 ? '' : 's'}`"
            @click="tab = 'collection'; activeCollection = name"
          >{{ name }}</button>
          <button v-if="!showNewCollectionInput" class="secondary wall-type-btn" @click="showNewCollectionInput = true">+ New</button>
          <template v-else>
            <input v-model="newCollectionName" type="text" placeholder="Collection name" style="width: 130px" @keyup.enter="createCollection(newCollectionName)" @keyup.escape="showNewCollectionInput = false" />
            <button class="secondary wall-type-btn" @click="createCollection(newCollectionName)">Add</button>
          </template>
          <button v-if="tab === 'collection' && activeCollection" class="secondary wall-type-btn" title="Delete this collection" @click="deleteCollection(activeCollection)">🗑</button>
        </div>

        <template v-if="sourceMode === 'library' && tab === 'all'">
          <div v-if="categoryChildren.length" class="assets-category-tiles">
            <button v-for="node in categoryChildren" :key="node.raw" class="assets-category-tile" @click="enterCategory(node)">
              <span class="assets-category-tile-thumb" :style="categoryThumbnails.get(node.raw) ? { backgroundImage: `url(${categoryThumbnails.get(node.raw)})` } : {}">
                <span v-if="!categoryThumbnails.get(node.raw)" class="assets-category-tile-fallback">{{ node.label.slice(0, 2).toUpperCase() }}</span>
              </span>
              <span class="assets-category-tile-label">{{ node.label }}</span>
            </button>
          </div>
          <div v-if="categoryPath.length" class="assets-drawer-breadcrumbs">
            <button class="assets-breadcrumb-link" @click="goToBreadcrumb(-1)">All</button>
            <template v-for="(node, i) in categoryPath" :key="node.raw">
              <span class="muted"> › </span>
              <button class="assets-breadcrumb-link" @click="goToBreadcrumb(i)">{{ node.label }}</button>
            </template>
          </div>
          <div v-if="facetSuggestions.length" class="assets-drawer-facets" title="Colour/material words pulled from what's currently shown - click to refine your search">
            <span class="muted" style="font-size: 0.72rem; align-self: center">Refine:</span>
            <button v-for="word in facetSuggestions" :key="word" class="secondary wall-type-btn" @click="toggleFacet(word)">{{ word }}</button>
          </div>
        </template>

        <div class="assets-drawer-viewbar">
          <div class="assets-drawer-view-toggle">
            <button class="secondary" :class="{ active: viewMode === 'grid' }" title="Grid view" @click="viewMode = 'grid'">▦</button>
            <button class="secondary" :class="{ active: viewMode === 'list' }" title="List view" @click="viewMode = 'list'">☰</button>
          </div>
          <div v-if="viewMode === 'grid'" class="assets-drawer-view-toggle" title="Thumbnail columns">
            <button v-for="n in [0, 2, 3, 4]" :key="n" class="secondary" :class="{ active: columns === n }" @click="columns = n">{{ n || "auto" }}</button>
          </div>
          <button
            v-if="sourceMode === 'library'"
            class="secondary"
            title="Select a random asset - scoped to the current category, if any"
            :disabled="surprising"
            @click="surpriseMe"
          >🎲</button>
          <span class="muted" style="font-size: 0.78rem">{{ displayedAssets.length }} result{{ displayedAssets.length === 1 ? '' : 's' }}{{ (sourceMode === 'library' && tab === 'all' && nextCursor) || (sourceMode === 'local' && localMoreAvailable) ? '+' : '' }}</span>
        </div>

        <div class="token-browser-list">
          <p v-if="!loading && displayedAssets.length === 0" class="muted" style="font-size: 0.85rem">
            {{ sourceMode === 'local' ? "No images found in this folder." : tab === 'favorites' ? "No favorites yet - hover an asset and click the star." : tab === 'recent' ? "Nothing placed yet." : tab === 'new' ? "Nothing newly added - see Settings > Asset Libraries to import more." : tab === 'collection' ? "Nothing in this collection yet - select an asset and add it below." : "Nothing found." }}
          </p>

          <div v-if="viewMode === 'grid'" class="assets-grid" :style="columns ? { gridTemplateColumns: `repeat(${columns}, 1fr)` } : {}">
            <div
              v-for="asset in displayedAssets"
              :key="asset.id"
              class="assets-grid-card"
              :class="{ selected: selectedAsset?.id === asset.id, placing: placingLocalId === asset.id }"
              :draggable="sourceMode !== 'local'"
              :title="asset.relativePath || asset.name"
              @click="selectAsset(asset)"
              @dblclick="place(asset)"
              @dragstart="onDragStart($event, asset)"
              @mouseenter="onCardEnter(asset, $event)"
              @mouseleave="onCardLeave"
            >
              <div class="assets-grid-thumb" :style="thumbnailUrl(asset) ? { backgroundImage: `url(${thumbnailUrl(asset)})` } : {}">
                <span v-if="!thumbnailUrl(asset)" class="assets-grid-thumb-fallback">{{ asset.name.slice(0, 2).toUpperCase() }}</span>
                <span v-if="parseAssetDisplay(asset).dims" class="assets-grid-dims">{{ parseAssetDisplay(asset).dims }}</span>
                <span v-if="placingLocalId === asset.id" class="assets-grid-dims">Uploading…</span>
                <button
                  v-if="sourceMode === 'library'"
                  class="assets-grid-fav"
                  :class="{ active: isFavorite(asset.id) }"
                  title="Favorite"
                  @click.stop="toggleFavorite(asset)"
                >★</button>
              </div>
              <div class="assets-grid-title">{{ parseAssetDisplay(asset).shortTitle }}</div>
              <div v-if="parseAssetDisplay(asset).dims" class="assets-grid-subtitle muted">{{ parseAssetDisplay(asset).dims }}</div>
            </div>
          </div>

          <div v-else class="assets-list">
            <div
              v-for="asset in displayedAssets"
              :key="asset.id"
              class="token-browser-row"
              :class="{ selected: selectedAsset?.id === asset.id, placing: placingLocalId === asset.id }"
              :draggable="sourceMode !== 'local'"
              :title="asset.relativePath || asset.name"
              @click="selectAsset(asset)"
              @dblclick="place(asset)"
              @dragstart="onDragStart($event, asset)"
            >
              <span class="token-browser-portrait" :style="thumbnailUrl(asset) ? { backgroundImage: `url(${thumbnailUrl(asset)})` } : {}">
                <span v-if="!thumbnailUrl(asset)">{{ asset.name.slice(0, 2).toUpperCase() }}</span>
              </span>
              <span class="token-browser-info">
                <span class="token-browser-name">{{ parseAssetDisplay(asset).title }}{{ placingLocalId === asset.id ? " (uploading…)" : "" }}</span>
                <span class="token-browser-subtitle muted">{{ categoryLeaf(asset.category) }}<template v-if="parseAssetDisplay(asset).dims"> · {{ parseAssetDisplay(asset).dims }}</template></span>
              </span>
              <button v-if="sourceMode === 'library'" class="secondary" style="padding: 0.2rem 0.5rem" :class="{ active: isFavorite(asset.id) }" title="Favorite" @click.stop="toggleFavorite(asset)">★</button>
            </div>
          </div>

          <button
            v-if="(sourceMode === 'library' && tab === 'all' && nextCursor) || (sourceMode === 'local' && localMoreAvailable)"
            class="secondary"
            style="width: 100%; margin-top: 0.5rem"
            :disabled="loading"
            @click="sourceMode === 'library' ? loadPage(false) : (localVisibleCount += LOCAL_PAGE_SIZE)"
          >
            {{ loading ? "Loading…" : "Load more" }}
          </button>
        </div>
      </template>

      <div v-if="selectedAsset" class="assets-selected-panel">
        <span class="assets-selected-thumb-large" :style="thumbnailUrl(selectedAsset) ? { backgroundImage: `url(${thumbnailUrl(selectedAsset)})` } : {}" />
        <strong class="assets-selected-title">{{ parseAssetDisplay(selectedAsset).title }}</strong>
        <div class="assets-selected-meta">
          <span v-if="parseAssetDisplay(selectedAsset).dims"><small>Size</small>{{ parseAssetDisplay(selectedAsset).dims }}</span>
          <span><small>Source</small>{{ sourceMode === "local" ? "My Computer" : library?.name }}</span>
          <span><small>Category</small>{{ categoryLeaf(selectedAsset.category) }}</span>
        </div>
        <select
          v-if="sourceMode === 'library'"
          class="assets-selected-collection-picker"
          :value="''"
          @change="($event) => { const name = ($event.target as HTMLSelectElement).value; if (name && selectedAsset) toggleInCollection(name, selectedAsset); ($event.target as HTMLSelectElement).value = ''; }"
        >
          <option value="" disabled>+ Add to collection…</option>
          <option v-for="name in Object.keys(collections)" :key="name" :value="name">
            {{ isInCollection(name, selectedAsset.id) ? "✓ " : "" }}{{ name }}
          </option>
        </select>
        <div class="assets-selected-actions">
          <button v-if="sourceMode === 'library'" class="secondary" :class="{ active: isFavorite(selectedAsset.id) }" title="Favorite" @click="toggleFavorite(selectedAsset)">★ Favorite</button>
          <button :disabled="placingLocalId === selectedAsset.id" @click="place(selectedAsset)">{{ placingLocalId === selectedAsset.id ? "Uploading…" : "Place" }}</button>
        </div>
      </div>
    </aside>

    <div v-if="hoverAsset" class="assets-hover-preview" :style="{ left: hoverPos.x + 'px', top: hoverPos.y + 'px' }">
      <span class="assets-hover-preview-img" :style="thumbnailUrl(hoverAsset) ? { backgroundImage: `url(${thumbnailUrl(hoverAsset)})` } : {}" />
      <div class="assets-hover-preview-caption">
        <strong>{{ parseAssetDisplay(hoverAsset).title }}</strong>
        <span class="muted">{{ categoryLeaf(hoverAsset.category) }}<template v-if="parseAssetDisplay(hoverAsset).dims"> · {{ parseAssetDisplay(hoverAsset).dims }}</template></span>
      </div>
    </div>
  </div>
</template>
