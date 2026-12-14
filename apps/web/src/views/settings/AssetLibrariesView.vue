<script setup lang="ts">
import { ref, onMounted, onBeforeUnmount, computed } from "vue";
import type { AssetLibrarySummary, AssetArchiveStatus, PreviewFolderResult, BrowseDirectoryResult, ThumbnailPreset } from "@crooked-moon/schema";
import { api } from "../../api/client.js";
import { AssetLibraryProgressSocket } from "../../api/assetLibraryProgressSocket.js";

const libraries = ref<AssetLibrarySummary[]>([]);
const loading = ref(true);
const busyAction = ref<string | null>(null);

function statusCounts(library: AssetLibrarySummary): Partial<Record<AssetArchiveStatus, number>> {
  const counts: Partial<Record<AssetArchiveStatus, number>> = {};
  for (const archive of library.archives) counts[archive.status] = (counts[archive.status] ?? 0) + 1;
  return counts;
}
const STATUS_LABELS: Record<AssetArchiveStatus, string> = {
  detected: "Detected",
  downloading: "⏳ Downloading",
  ready: "✓ Ready",
  importing: "Importing…",
  imported: "✓ Imported",
  error: "⚠ Error",
  cancelled: "Stopped",
};

// Every action below fires a background job (server responds immediately,
// the real work happens after) whose progress now arrives live over
// /api/ws/asset-libraries - broadcastAssetLibraries() on the server pushes
// the full current list on every meaningful DB change (a status flip, a
// batch of files indexed, ...), so the page updates the instant something
// actually happens instead of waiting out a fixed poll interval. busyAction
// clears itself once SETTLE_QUIET_MS passes with no further push - real,
// ongoing progress keeps pushing that window out; a job that (rarely)
// produces zero broadcasts at all still clears after one quiet window
// rather than hanging forever.
const SETTLE_QUIET_MS = 12_000;
let settleTimer: ReturnType<typeof setTimeout> | null = null;
function noteActivity() {
  if (settleTimer) clearTimeout(settleTimer);
  settleTimer = setTimeout(() => { busyAction.value = null; }, SETTLE_QUIET_MS);
}

let socket: AssetLibraryProgressSocket | null = null;
onMounted(() => {
  socket = new AssetLibraryProgressSocket();
  socket.onUpdate((updated) => {
    libraries.value = updated;
    loading.value = false;
    if (busyAction.value) noteActivity();
  });
});
onBeforeUnmount(() => {
  socket?.close();
  if (settleTimer) clearTimeout(settleTimer);
});

function hasArchivesStillDetected(): boolean {
  return libraries.value.some((lib) => lib.archives.some((a) => a.status === "detected"));
}
function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function refreshDownloads() {
  busyAction.value = "refresh";
  noteActivity();
  persistScanDirectory();
  if (scanDirectory.value.trim()) rememberFolderPath(scanDirectory.value);
  const directory = scanDirectory.value.trim() || undefined;
  // A brand-new candidate needs a first call just to register as
  // "detected", and a second to actually verify it into "ready" - this
  // isn't a progress-polling loop anymore (the list itself updates live
  // over WS regardless), just enough re-triggering to carry a freshly
  // detected archive through both steps without the user clicking twice.
  for (let attempt = 0; attempt < 5; attempt++) {
    await api.post("/asset-libraries/refresh-downloads", { directory });
    if (!hasArchivesStillDetected()) break;
    await sleep(3000);
  }
}
// Remembered per-browser like the other small prefs on this page - applies
// to whichever Import Ready Archives / Reindex / Add Folder action the GM
// fires next, not retroactively to anything already thumbnailed.
const thumbnailPreset = ref<ThumbnailPreset>(loadJSON("crooked-moon-asset-thumbnail-preset", "standard"));
function persistThumbnailPreset() {
  localStorage.setItem("crooked-moon-asset-thumbnail-preset", JSON.stringify(thumbnailPreset.value));
}
function loadJSON<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

async function importReady(library: AssetLibrarySummary) {
  busyAction.value = `import-${library.id}`;
  noteActivity();
  await api.post("/asset-libraries/import-ready", {
    archiveIds: library.archives.filter((a) => a.status === "ready").map((a) => a.id),
    thumbnailPreset: thumbnailPreset.value,
  });
}
async function reindex(library: AssetLibrarySummary) {
  busyAction.value = `reindex-${library.id}`;
  noteActivity();
  await api.post(`/asset-libraries/${library.id}/reindex`, { thumbnailPreset: thumbnailPreset.value });
}
// The running job stops at its next checkpoint (sub-second to a few
// seconds), not instantly - busyAction is left alone here and cleared the
// normal way, by the WS-driven settle timer, once the job's own broadcasts
// actually go quiet.
async function cancelJob(library: AssetLibrarySummary) {
  await api.post(`/asset-libraries/${library.id}/cancel`);
}

// Remembered per-browser so a GM doesn't have to retype it every visit -
// same "small localStorage-backed prefs" convention AssetsDrawer.vue uses.
const scanDirectory = ref(localStorage.getItem("crooked-moon-asset-scan-directory") ?? "");
function persistScanDirectory() {
  if (scanDirectory.value.trim()) localStorage.setItem("crooked-moon-asset-scan-directory", scanDirectory.value.trim());
  else localStorage.removeItem("crooked-moon-asset-scan-directory");
}

// A shared "paths this GM has pointed the server at before" list, offered
// as autocomplete on both the scan and add-folder inputs via one <datalist>
// - a folder path typed once for one flow is often exactly what's wanted
// for the other (e.g. a Downloads subfolder used for scanning, later
// reused as an add-folder target).
const RECENT_FOLDER_PATHS_KEY = "crooked-moon-asset-recent-folders";
const MAX_RECENT_PATHS = 8;
function loadRecentPaths(): string[] {
  try {
    const raw = localStorage.getItem(RECENT_FOLDER_PATHS_KEY);
    return raw ? (JSON.parse(raw) as string[]) : [];
  } catch {
    return [];
  }
}
const recentFolderPaths = ref<string[]>(loadRecentPaths());
function rememberFolderPath(path: string) {
  const trimmed = path.trim();
  if (!trimmed) return;
  const deduped = [trimmed, ...recentFolderPaths.value.filter((p) => p !== trimmed)].slice(0, MAX_RECENT_PATHS);
  recentFolderPaths.value = deduped;
  localStorage.setItem(RECENT_FOLDER_PATHS_KEY, JSON.stringify(deduped));
}

// A browser can never hand back a real filesystem path (see browseDirectory
// in asset-import.ts) - this drives a small modal against
// GET /api/asset-libraries/browse-directory instead, letting the GM click
// through the *server's* folders rather than typing a path blind.
const browseOpen = ref(false);
const browseFor = ref<"scan" | "add-folder" | "unified" | null>(null);
const browseResult = ref<BrowseDirectoryResult | null>(null);
const browseLoading = ref(false);

async function loadBrowse(path?: string) {
  browseLoading.value = true;
  try {
    browseResult.value = await api.get<BrowseDirectoryResult>(`/asset-libraries/browse-directory${path ? `?path=${encodeURIComponent(path)}` : ""}`);
  } finally {
    browseLoading.value = false;
  }
}
function openBrowse(target: "scan" | "add-folder" | "unified") {
  browseFor.value = target;
  browseOpen.value = true;
  const current = (target === "scan" ? scanDirectory.value : target === "add-folder" ? addFolderDirectory.value : unifiedPath.value).trim();
  void loadBrowse(current || undefined);
}
function chooseBrowseTarget() {
  if (!browseResult.value || !browseFor.value) return;
  if (browseFor.value === "scan") scanDirectory.value = browseResult.value.path;
  else if (browseFor.value === "add-folder") {
    addFolderDirectory.value = browseResult.value.path;
    onFolderPathInput();
  } else {
    unifiedPath.value = browseResult.value.path;
  }
  browseOpen.value = false;
}
function closeBrowse() {
  browseOpen.value = false;
}

const addFolderName = ref("");
const addFolderDirectory = ref("");
const addFolderError = ref<string | null>(null);
const addFolderPreview = ref<PreviewFolderResult | null>(null);
const previewing = ref(false);

async function previewAddFolder() {
  if (!addFolderDirectory.value.trim()) return;
  previewing.value = true;
  addFolderError.value = null;
  try {
    addFolderPreview.value = await api.post<PreviewFolderResult>("/asset-libraries/preview-folder", { directory: addFolderDirectory.value.trim() });
    if (addFolderPreview.value.fileCount === 0) addFolderError.value = "No images found at that path - double-check it's a real, readable folder.";
  } catch (err) {
    addFolderError.value = err instanceof Error ? err.message : "Couldn't preview that folder";
    addFolderPreview.value = null;
  } finally {
    previewing.value = false;
  }
}
// A fresh path invalidates whatever was last previewed - stops a stale
// preview being shown (and silently trusted) against a since-edited path.
function onFolderPathInput() {
  addFolderPreview.value = null;
  addFolderError.value = null;
}
const previewExceedsStorage = computed(
  () => addFolderPreview.value?.availableBytes != null && addFolderPreview.value.estimatedThumbnailBytes > addFolderPreview.value.availableBytes,
);

// Registering an already-indexed library's own directory (or one that
// contains/is contained by it) would index the same files twice, once
// under each library row - purely a client-side check against libraries
// already loaded, so it updates as the GM types with no extra round trip.
// An exact-path match isn't flagged: the server already reuses the
// existing library for that case (see registerLocalFolder), so it's a
// harmless no-op rather than a real duplicate.
const nestedDuplicateWarning = computed(() => {
  const dir = addFolderDirectory.value.trim();
  if (!dir) return null;
  for (const lib of libraries.value) {
    if (lib.directory === dir) continue;
    if (dir.startsWith(`${lib.directory}/`)) return `This folder is inside the existing "${lib.name}" library - its images would be indexed under both libraries.`;
    if (lib.directory.startsWith(`${dir}/`)) return `This folder contains the existing "${lib.name}" library - its images would be indexed under both libraries.`;
  }
  return null;
});

async function addFolder() {
  if (!addFolderName.value.trim() || !addFolderDirectory.value.trim()) return;
  addFolderError.value = null;
  busyAction.value = "add-folder";
  noteActivity();
  try {
    await api.post("/asset-libraries/add-folder", {
      name: addFolderName.value.trim(),
      directory: addFolderDirectory.value.trim(),
      thumbnailPreset: thumbnailPreset.value,
    });
    rememberFolderPath(addFolderDirectory.value);
    addFolderName.value = "";
    addFolderDirectory.value = "";
    addFolderPreview.value = null;
  } catch (err) {
    addFolderError.value = err instanceof Error ? err.message : "Couldn't add that folder";
    busyAction.value = null;
    if (settleTimer) clearTimeout(settleTimer);
  }
}

// --- Unified "Add Assets" entry point ---
// One path in, auto-routed to whichever of the two flows below actually
// fits (still-zipped archives -> Scan For Archives; already-extracted
// images -> Add An Already-Extracted Folder) - a GM shouldn't need to
// already know which applies before they can even start. For an archives
// hit this runs the (idempotent, non-committing) scan directly; for an
// images hit it pre-fills and previews the Add Folder card below but stops
// short of actually creating the library - that's still a real, deliberate
// commitment (unlike a scan) and keeps the same preview-before-commit shape
// as the rest of this page.
const unifiedPath = ref("");
const unifiedBusy = ref(false);
const unifiedMessage = ref<string | null>(null);
const unifiedMessageIsError = ref(false);

async function addAssets() {
  const path = unifiedPath.value.trim();
  if (!path) return;
  unifiedBusy.value = true;
  unifiedMessage.value = null;
  try {
    const sniff = await api.post<{ kind: "archives" | "images" | "empty"; zipCount: number; imageCount: number }>(
      "/asset-libraries/sniff-folder",
      { directory: path },
    );
    if (sniff.kind === "archives") {
      scanDirectory.value = path;
      rememberFolderPath(path);
      unifiedMessage.value = `Found ${sniff.zipCount} archive${sniff.zipCount === 1 ? "" : "s"} - scanning…`;
      unifiedMessageIsError.value = false;
      await refreshDownloads();
    } else if (sniff.kind === "images") {
      addFolderDirectory.value = path;
      onFolderPathInput();
      if (!addFolderName.value.trim()) addFolderName.value = path.split("/").filter(Boolean).pop() ?? "New Library";
      await previewAddFolder();
      unifiedMessage.value = 'Found images - review the details below and click "Add Folder" to confirm.';
      unifiedMessageIsError.value = false;
    } else {
      unifiedMessage.value = "No zip archives or images found at that path - double-check it's a real, readable folder.";
      unifiedMessageIsError.value = true;
    }
  } catch (err) {
    unifiedMessage.value = err instanceof Error ? err.message : "Couldn't check that folder";
    unifiedMessageIsError.value = true;
  } finally {
    unifiedBusy.value = false;
  }
}

function formatBytes(bytes: number): string {
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / 1024 / 1024).toFixed(0)} MB`;
  return `${(bytes / 1024 / 1024 / 1024).toFixed(2)} GB`;
}
const readyCount = computed(() => (library: AssetLibrarySummary) => library.archives.filter((a) => a.status === "ready").length);
</script>

<template>
  <div>
    <h1>Asset Libraries</h1>
    <p class="muted">
      Import large third-party art packs (e.g. the Forgotten Adventures Core Mapmaking Pack) from your Downloads
      folder into a local asset library. Originals are never modified.
    </p>

    <label style="display: flex; align-items: center; gap: 0.5rem; font-size: 0.85rem; margin-bottom: 1rem">
      <span class="muted">Thumbnail quality for the next Import/Reindex/Add Folder:</span>
      <select v-model="thumbnailPreset" style="width: auto" @change="persistThumbnailPreset">
        <option value="compact">Compact (smaller files, more room in a tight storage budget)</option>
        <option value="standard">Standard</option>
        <option value="high">High quality (larger files)</option>
      </select>
    </label>

    <p v-if="loading" class="muted">Loading…</p>
    <p v-else-if="libraries.length === 0" class="muted">
      No asset libraries detected yet. Click "Refresh Downloads" below to scan for known packs, or add an
      already-extracted folder directly.
    </p>

    <div v-for="library in libraries" :key="library.id" class="card">
      <div class="card-title">{{ library.name.toUpperCase() }}</div>
      <p class="muted" style="font-size: 0.85rem; margin: 0.25rem 0 0.75rem">{{ library.directory }}</p>

      <div class="asset-library-stats">
        <span v-for="(count, status) in statusCounts(library)" :key="status">{{ STATUS_LABELS[status] }}: <strong>{{ count }}</strong></span>
        <span>Indexed assets: <strong>{{ library.indexedAssetCount.toLocaleString() }}</strong></span>
      </div>

      <table class="asset-archive-table">
        <thead>
          <tr><th>Archive</th><th>Size</th><th>Status</th><th>Files</th></tr>
        </thead>
        <tbody>
          <tr v-for="archive in library.archives" :key="archive.id">
            <td>{{ archive.filename }}</td>
            <td>{{ formatBytes(archive.sizeBytes) }}</td>
            <td>{{ STATUS_LABELS[archive.status] }}<span v-if="archive.status === 'cancelled'" class="muted"> — stopped by request</span><span v-if="archive.errorMessage" class="error-text"> — {{ archive.errorMessage }}</span></td>
            <td>{{ archive.status === "imported" || archive.status === "importing" ? `${archive.filesExtracted}${archive.filesTotal ? ` / ${archive.filesTotal}` : ""}` : "—" }}</td>
          </tr>
        </tbody>
      </table>

      <div class="asset-library-actions">
        <button class="secondary" :disabled="!!busyAction" @click="importReady(library)">
          {{ busyAction === `import-${library.id}` ? "Importing…" : `Import Ready Archives (${readyCount(library)})` }}
        </button>
        <button class="secondary" :disabled="!!busyAction" @click="reindex(library)">
          {{ busyAction === `reindex-${library.id}` ? "Reindexing…" : "Reindex" }}
        </button>
        <button
          v-if="busyAction === `reindex-${library.id}` || busyAction === `import-${library.id}`"
          class="secondary"
          @click="cancelJob(library)"
        >Cancel</button>
        <span v-if="busyAction === `reindex-${library.id}` || busyAction === `import-${library.id}`" class="muted" style="font-size: 0.85rem">
          {{ library.indexedAssetCount.toLocaleString() }} indexed so far…
        </span>
      </div>
    </div>

    <div class="card">
      <div class="card-title">ADD ASSETS</div>
      <p class="muted" style="font-size: 0.85rem; margin: 0.25rem 0 0.75rem">
        Point at any folder - still-zipped archives or an already-extracted folder of images both work, this figures
        out which and routes to the right flow below.
      </p>
      <div style="display: flex; gap: 0.5rem; align-items: center; flex-wrap: wrap">
        <input
          v-model="unifiedPath"
          type="text"
          list="crooked-moon-recent-folders"
          placeholder="Full path to a folder of archives or images"
          style="flex: 1; min-width: 260px"
          @keyup.enter="addAssets"
        />
        <button class="secondary" type="button" @click="openBrowse('unified')">Browse…</button>
        <button :disabled="!unifiedPath.trim() || unifiedBusy" @click="addAssets">{{ unifiedBusy ? "Checking…" : "Add Assets" }}</button>
      </div>
      <p v-if="unifiedMessage" :class="unifiedMessageIsError ? 'error-text' : 'muted'" style="font-size: 0.85rem; margin-top: 0.5rem">
        {{ unifiedMessage }}
      </p>
    </div>

    <div class="card">
      <div class="card-title">SCAN FOR ARCHIVES</div>
      <p class="muted" style="font-size: 0.85rem; margin: 0.25rem 0 0.75rem">
        Looks for known packs (still-zipped .zip files) in a folder. Defaults to your Downloads folder - only set
        this if the archives are somewhere else.
      </p>
      <div style="display: flex; gap: 0.5rem; align-items: center; flex-wrap: wrap">
        <input
          v-model="scanDirectory"
          type="text"
          list="crooked-moon-recent-folders"
          placeholder="Leave blank for the default Downloads folder"
          style="flex: 1; min-width: 260px"
        />
        <button class="secondary" type="button" @click="openBrowse('scan')">Browse…</button>
        <button class="secondary" :disabled="!!busyAction" @click="refreshDownloads">
          {{ busyAction === "refresh" ? "Refreshing…" : "Refresh Downloads" }}
        </button>
      </div>
    </div>

    <div class="card">
      <div class="card-title">ADD AN ALREADY-EXTRACTED FOLDER</div>
      <p class="muted" style="font-size: 0.85rem; margin: 0.25rem 0 0.75rem">
        For a folder that's already just images (no .zip involved) - indexes it directly, in place, as its own
        library.
      </p>
      <div style="display: flex; gap: 0.5rem; align-items: center; flex-wrap: wrap">
        <input v-model="addFolderName" type="text" placeholder="Library name" style="width: 200px" />
        <input
          v-model="addFolderDirectory"
          type="text"
          list="crooked-moon-recent-folders"
          placeholder="Full path to the folder"
          style="flex: 1; min-width: 260px"
          @input="onFolderPathInput"
          @blur="previewAddFolder"
        />
        <button class="secondary" type="button" @click="openBrowse('add-folder')">Browse…</button>
        <button class="secondary" :disabled="!addFolderDirectory.trim() || previewing" @click="previewAddFolder">
          {{ previewing ? "Checking…" : "Preview" }}
        </button>
        <button
          class="secondary"
          :disabled="!!busyAction || !addFolderName.trim() || !addFolderDirectory.trim() || previewExceedsStorage || !!nestedDuplicateWarning"
          @click="addFolder"
        >
          {{ busyAction === "add-folder" ? "Adding…" : "Add Folder" }}
        </button>
      </div>
      <p v-if="addFolderPreview && addFolderPreview.fileCount > 0" class="muted" style="font-size: 0.85rem; margin-top: 0.5rem">
        {{ addFolderPreview.fileCount.toLocaleString() }} images, {{ formatBytes(addFolderPreview.originalBytes) }} — roughly
        {{ formatBytes(addFolderPreview.estimatedThumbnailBytes) }} of thumbnails will be stored on the server
        <span v-if="addFolderPreview.availableBytes != null">(of {{ formatBytes(addFolderPreview.availableBytes) }} free)</span>.
      </p>
      <p v-if="previewExceedsStorage" class="error-text" style="font-size: 0.85rem; margin-top: 0.5rem">
        This folder's estimated thumbnail footprint is larger than the server's free space — adding it would likely fail partway through.
      </p>
      <p v-if="nestedDuplicateWarning" class="error-text" style="font-size: 0.85rem; margin-top: 0.5rem">{{ nestedDuplicateWarning }}</p>
      <p v-if="addFolderError" class="error-text" style="font-size: 0.85rem; margin-top: 0.5rem">{{ addFolderError }}</p>
    </div>

    <datalist id="crooked-moon-recent-folders">
      <option v-for="path in recentFolderPaths" :key="path" :value="path" />
    </datalist>

    <div v-if="browseOpen" class="modal-backdrop" @click.self="closeBrowse">
      <div class="modal" style="width: min(560px, 90vw)">
        <h2 style="margin-top: 0">Choose a folder on the server</h2>
        <p class="muted" style="font-size: 0.85rem; margin: 0.25rem 0 0.75rem">
          Browsing the server's own filesystem - a browser can never see a real folder path directly, so this walks
          it for you instead.
        </p>
        <p v-if="browseLoading" class="muted">Loading…</p>
        <template v-else-if="browseResult">
          <p style="font-family: monospace; font-size: 0.85rem; word-break: break-all">{{ browseResult.path }}</p>
          <div style="max-height: 320px; overflow-y: auto; border: 1px solid var(--border); border-radius: 4px">
            <button v-if="browseResult.parent" class="browse-entry" type="button" @click="loadBrowse(browseResult.parent)">.. (up)</button>
            <button v-for="entry in browseResult.entries" :key="entry.path" class="browse-entry" type="button" @click="loadBrowse(entry.path)">
              📁 {{ entry.name }}
            </button>
            <p v-if="browseResult.entries.length === 0" class="muted" style="padding: 0.5rem 0.75rem">No subfolders here.</p>
          </div>
          <div class="modal-actions" style="margin-top: 0.75rem; justify-content: flex-end">
            <button class="secondary" type="button" @click="closeBrowse">Cancel</button>
            <button type="button" @click="chooseBrowseTarget">Use this folder</button>
          </div>
        </template>
      </div>
    </div>
  </div>
</template>

<style scoped>
.browse-entry {
  display: block;
  width: 100%;
  text-align: left;
  padding: 0.4rem 0.75rem;
  background: none;
  border: none;
  border-bottom: 1px solid var(--border);
  cursor: pointer;
  font: inherit;
  color: inherit;
}
.browse-entry:last-child {
  border-bottom: none;
}
.browse-entry:hover {
  background: rgba(255, 255, 255, 0.06);
}
</style>
