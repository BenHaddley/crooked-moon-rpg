// Browses a GM's own local asset folder entirely client-side via the File
// System Access API - nothing about the folder's contents reaches the
// server until one specific file is actually placed on a map (see
// uploadLocalAssetFile). This is what keeps a multi-GB local art pack from
// ever needing to live on the server's disk: only what's actually used
// gets stored there.
//
// Chromium-only at runtime (Firefox/Safari don't implement this API) -
// callers must check isLocalFolderSupported() before offering this and
// fall back to the server-hosted library / a plain <input type=file>
// picker otherwise.
import { apiUrl } from "../api/urls.js";

const DB_NAME = "crooked-moon-local-asset-folder";
const STORE_NAME = "handles";
const HANDLE_KEY = "directory";
const IMAGE_EXTENSIONS = new Set([".jpg", ".jpeg", ".png", ".webp"]);

export interface LocalAssetEntry {
  relativePath: string;
  name: string;
  category: string;
  handle: FileSystemFileHandle;
}

export function isLocalFolderSupported(): boolean {
  return typeof window !== "undefined" && typeof window.showDirectoryPicker === "function";
}

// A specific, actionable reason when isLocalFolderSupported() is false -
// null when it's actually supported. Brave can't be told apart from Chrome
// by user-agent string (it deliberately mimics Chrome's UA for
// compatibility/anti-fingerprinting reasons - confirmed by direct browser
// testing, not assumption), but it does expose a real `navigator.brave`
// object no other browser defines, which is the documented way to detect
// it specifically rather than lumping it into a generic "some Chromium
// browsers" message.
export function describeLocalFolderSupport(): string | null {
  if (isLocalFolderSupported()) return null;
  const ua = typeof navigator !== "undefined" ? navigator.userAgent : "";
  const isBrave = typeof navigator !== "undefined" && "brave" in navigator;
  const fallback = "or import it as a server-hosted library instead (see Settings > Asset Libraries)";
  if (isBrave) return `Brave removes this feature for privacy reasons - try Chrome or Edge instead, ${fallback}.`;
  if (/Firefox\//.test(ua)) return `Firefox doesn't support browsing a local folder this way - try Chrome or Edge instead, ${fallback}.`;
  if (/Safari\//.test(ua) && !/Chrome\//.test(ua) && !/Chromium\//.test(ua)) {
    return `Safari doesn't support browsing a local folder this way - try Chrome or Edge instead, ${fallback}.`;
  }
  return `This browser doesn't support browsing a local folder this way - try Chrome or Edge instead, ${fallback}.`;
}

function openHandleDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE_NAME);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function saveHandle(handle: FileSystemDirectoryHandle): Promise<void> {
  const db = await openHandleDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, "readwrite");
    tx.objectStore(STORE_NAME).put(handle, HANDLE_KEY);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
  db.close();
}

async function loadSavedHandle(): Promise<FileSystemDirectoryHandle | null> {
  const db = await openHandleDb();
  const handle = await new Promise<FileSystemDirectoryHandle | null>((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, "readonly");
    const req = tx.objectStore(STORE_NAME).get(HANDLE_KEY);
    req.onsuccess = () => resolve((req.result as FileSystemDirectoryHandle | undefined) ?? null);
    req.onerror = () => reject(req.error);
  });
  db.close();
  return handle;
}

let currentHandle: FileSystemDirectoryHandle | null = null;

/** Prompts the user to pick a folder - must be called from a real user gesture (a click handler), the browser refuses to show the picker otherwise. Persists the handle in IndexedDB so future sessions can reconnect without re-picking. */
export async function connectLocalFolder(): Promise<FileSystemDirectoryHandle> {
  if (!window.showDirectoryPicker) throw new Error("Your browser doesn't support local folder access (Chrome or Edge only).");
  const handle = await window.showDirectoryPicker({ id: "crooked-moon-asset-folder", mode: "read" });
  await saveHandle(handle);
  currentHandle = handle;
  return handle;
}

/** Silently reconnects to a previously-granted folder if the browser still honors that permission - never prompts. Callers should show a "Connect Folder" button when this resolves null. */
export async function tryReconnectLocalFolder(): Promise<FileSystemDirectoryHandle | null> {
  if (currentHandle) return currentHandle;
  if (!isLocalFolderSupported()) return null;
  const saved = await loadSavedHandle().catch(() => null);
  if (!saved) return null;
  const permission = await saved.queryPermission({ mode: "read" }).catch(() => "denied" as PermissionState);
  if (permission !== "granted") return null;
  currentHandle = saved;
  return saved;
}

export function disconnectLocalFolder(): void {
  currentHandle = null;
}

/** Recursively walks the connected folder and returns a flat list of image files - metadata only, no file content is read here. */
export async function listLocalAssets(root: FileSystemDirectoryHandle): Promise<LocalAssetEntry[]> {
  const results: LocalAssetEntry[] = [];
  async function walk(dir: FileSystemDirectoryHandle, prefix: string[]): Promise<void> {
    for await (const [name, handle] of dir.entries()) {
      if (handle.kind === "directory") {
        await walk(handle, [...prefix, name]);
        continue;
      }
      const dot = name.lastIndexOf(".");
      const ext = dot >= 0 ? name.slice(dot).toLowerCase() : "";
      if (!IMAGE_EXTENSIONS.has(ext)) continue;
      const segments = [...prefix, name];
      results.push({ relativePath: segments.join("/"), name, category: prefix.join("/"), handle });
    }
  }
  await walk(root, []);
  return results;
}

/** A local, in-browser-only preview - never touches the server. Caller must URL.revokeObjectURL() the result when done with it. */
export async function getLocalPreviewUrl(handle: FileSystemFileHandle): Promise<string> {
  const file = await handle.getFile();
  return URL.createObjectURL(file);
}

/** Uploads one local file to the server (hashed, deduped, and thumbnailed there - see uploadLocalAsset in asset-import.ts) and returns its new asset_files id, ready to place through the normal map-assets flow like any catalog item. */
export async function uploadLocalAssetFile(handle: FileSystemFileHandle): Promise<{ assetFileId: string }> {
  const file = await handle.getFile();
  const formData = new FormData();
  formData.append("file", file, file.name);
  const response = await fetch(apiUrl("/asset-libraries/local-upload"), { method: "POST", body: formData, credentials: "include" });
  const body = await response.json().catch(() => null);
  if (!response.ok) throw new Error(body?.error ?? body?.message ?? "Upload failed");
  return body as { assetFileId: string };
}
