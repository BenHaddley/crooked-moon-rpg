import { createWriteStream } from "node:fs";
import { mkdir, readdir, stat } from "node:fs/promises";
import { dirname, extname, join, relative, resolve, sep } from "node:path";
import { homedir } from "node:os";
import { randomUUID, createHash } from "node:crypto";
import type { FastifyInstance } from "fastify";
import { and, desc, eq, sql } from "drizzle-orm";
import yauzl from "yauzl";
import sharp from "sharp";
import { assetArchives, assetFiles, assetLibraries } from "../db/schema.js";
import {
  KNOWN_LIBRARY_PATTERNS,
  type KnownLibraryPattern,
  type DetectedArchiveCandidate,
  scanDownloadsForArchives,
  checkArchiveStability,
  verifyZipIntegrity,
  computeChecksum,
  resolveSafeEntryPath,
} from "./asset-detection.js";
import { getStorageHealth, assertStorageAvailable, StorageFullError } from "./storage-health.js";
import { broadcastAssetLibraries } from "./asset-library-broadcast.js";

const IMAGE_EXTENSIONS = new Set([".jpg", ".jpeg", ".png", ".webp"]);
const YIELD_EVERY_N_FILES = 200;

// Chosen per import/reindex, not globally - the GM can see the real
// storage-preview numbers (previewFolder(), the storage-health check on
// preview-folder) right before picking, so this is a live trade-off against
// the server's actual free space rather than a fixed setting buried in
// Settings somewhere. "standard" (256px/q70) is what every thumbnail this
// session has generated used before this existed - kept as the default so
// existing behavior doesn't silently change for anyone who doesn't pick.
export type ThumbnailPreset = "compact" | "standard" | "high";
const THUMBNAIL_PRESETS: Record<ThumbnailPreset, { size: number; quality: number }> = {
  compact: { size: 160, quality: 55 },
  standard: { size: 256, quality: 70 },
  high: { size: 384, quality: 82 },
};
function resolveThumbnailPreset(preset?: ThumbnailPreset): { size: number; quality: number } {
  return THUMBNAIL_PRESETS[preset ?? "standard"];
}

function now(): string {
  return new Date().toISOString();
}

async function yieldEventLoop(): Promise<void> {
  await new Promise<void>((resolve) => setImmediate(resolve));
}

// --- Cancellation ---
// A GM-triggered "Cancel" on a long-running import/reindex, checked at the
// same yield-event-loop checkpoints that already exist for keeping the
// event loop responsive - no separate polling machinery needed. Keyed by
// libraryId, since that's the unit the Settings page's Import/Reindex
// buttons (and this Cancel button) operate on. Already-written files/rows
// are left in place when cancelled, exactly like a hard failure - a later
// Import/Reindex resumes rather than restarting from zero.
const cancelledLibraries = new Set<string>();
export function requestCancelLibraryJob(libraryId: string): void {
  cancelledLibraries.add(libraryId);
}
function isCancelled(libraryId: string): boolean {
  return cancelledLibraries.has(libraryId);
}
function clearCancelFlag(libraryId: string): void {
  cancelledLibraries.delete(libraryId);
}

/** Finds or creates the one asset_libraries row a known pattern's archives always roll up under. */
async function ensureLibrary(fastify: FastifyInstance, pattern: KnownLibraryPattern) {
  const [existing] = await fastify.db.select().from(assetLibraries).where(eq(assetLibraries.key, pattern.key)).limit(1);
  if (existing) return existing;
  const row = {
    id: randomUUID(),
    key: pattern.key,
    name: pattern.name,
    directory: join(fastify.config.assetLibraryDir, pattern.directorySegment),
    createdAt: now(),
    updatedAt: now(),
  };
  await fastify.db.insert(assetLibraries).values(row);
  return row;
}

// --- Local upload: a GM's own machine, browsed entirely client-side via
// the File System Access API (nothing about the folder's contents is ever
// sent here up front) - only the one file actually placed on a map gets
// uploaded, thumbnailed, and kept. This is what keeps a multi-GB local art
// pack from ever needing to live on the server's own disk: the browsable
// catalog stays local, and the server only ever stores what a GM actually
// used. See routes/asset-libraries.ts's local-upload route.
const LOCAL_UPLOADS_LIBRARY_KEY = "local-uploads";
const LOCAL_UPLOADS_ARCHIVE_FILENAME = "(uploaded individually)";

async function ensureLocalUploadsLibrary(fastify: FastifyInstance) {
  return ensureLibrary(fastify, {
    key: LOCAL_UPLOADS_LIBRARY_KEY,
    name: "My Computer",
    directorySegment: "Local-Uploads",
    // Never matched by scanDownloadsForArchives - this library is only
    // ever populated one file at a time via uploadLocalAsset, never from a
    // Downloads-folder archive.
    pattern: /(?!)/,
  });
}

// The one placeholder archive row every locally-uploaded asset_files row
// references, to satisfy the same NOT NULL archiveId foreign key a real
// zip-derived import uses - not a real archive, never has a file on disk
// at its own sourcePath.
async function ensureLocalUploadsArchive(fastify: FastifyInstance, libraryId: string) {
  const [existing] = await fastify.db
    .select()
    .from(assetArchives)
    .where(and(eq(assetArchives.libraryId, libraryId), eq(assetArchives.filename, LOCAL_UPLOADS_ARCHIVE_FILENAME)))
    .limit(1);
  if (existing) return existing;
  const row = {
    id: randomUUID(),
    libraryId,
    filename: LOCAL_UPLOADS_ARCHIVE_FILENAME,
    sourcePath: LOCAL_UPLOADS_ARCHIVE_FILENAME,
    sizeBytes: 0,
    checksumSha256: null,
    status: "imported" as const,
    errorMessage: null,
    filesExtracted: 0,
    filesTotal: null,
    detectedAt: now(),
    importedAt: now(),
    updatedAt: now(),
  };
  await fastify.db.insert(assetArchives).values(row);
  return row;
}

export interface UploadLocalAssetResult {
  assetFileId: string;
}

// Hashes + thumbnails a single GM-uploaded image and upserts it under the
// shared "My Computer" library. relativePath is the content hash, not a
// real filesystem path - the existing (libraryId, relativePath) unique
// constraint then does dedup for free: placing the same local file twice,
// even across different scenes or campaigns, reuses the same row instead
// of storing (and thumbnailing) it again.
export async function uploadLocalAsset(fastify: FastifyInstance, buffer: Buffer, originalName: string): Promise<UploadLocalAssetResult> {
  const library = await ensureLocalUploadsLibrary(fastify);
  const archive = await ensureLocalUploadsArchive(fastify, library.id);

  const hash = createHash("sha256").update(buffer).digest("hex");
  const ext = extname(originalName).toLowerCase() || ".png";
  const relativePath = `uploads/${hash}${ext}`;

  const [existing] = await fastify.db
    .select({ id: assetFiles.id })
    .from(assetFiles)
    .where(and(eq(assetFiles.libraryId, library.id), eq(assetFiles.relativePath, relativePath)))
    .limit(1);
  if (existing) return { assetFileId: existing.id };

  const thumbsDir = join(fastify.config.assetLibraryDir, ".thumbnails", library.id);
  await mkdir(thumbsDir, { recursive: true });
  const thumbName = `${hash}.webp`;

  const { size, quality } = resolveThumbnailPreset();
  const meta = await sharp(buffer).metadata();
  await sharp(buffer).resize(size, size, { fit: "inside" }).webp({ quality }).toFile(join(thumbsDir, thumbName));

  const id = randomUUID();
  await fastify.db.insert(assetFiles).values({
    id,
    libraryId: library.id,
    archiveId: archive.id,
    relativePath,
    name: originalName,
    category: "My Computer",
    width: meta.width ?? null,
    height: meta.height ?? null,
    sizeBytes: buffer.length,
    thumbnailPath: [".thumbnails", library.id, thumbName].join("/"),
    createdAt: now(),
  });
  await broadcastAssetLibraries(fastify);
  return { assetFileId: id };
}

// --- Add a local folder directly: skip the zip-scan/extract pipeline
// entirely for a folder that's already just a directory of images (e.g.
// manually extracted, or built by some other tool) - registers it as a
// library and indexes it in one step, the same way runReindexLibrary
// indexes an already-extracted bulk import, just without requiring a real
// archive to have produced it first.

export interface RegisterLocalFolderResult {
  libraryId: string;
}

// Synchronous half: validates the directory and creates the library +
// placeholder archive rows, fast enough to await directly in a request
// handler (so a bad path fails with a real error, not a silent 202).
// Callers should follow this with runReindexLibrary(fastify, libraryId) as
// a background job - walking/thumbnailing the folder is the slow part.
export async function registerLocalFolder(fastify: FastifyInstance, name: string, directory: string): Promise<RegisterLocalFolderResult> {
  const info = await stat(directory).catch(() => null);
  if (!info || !info.isDirectory()) {
    throw new Error(`'${directory}' isn't a folder the server can read`);
  }

  // Directory-derived key, not name-derived - re-adding the same folder
  // (e.g. clicking the button twice, or after a rename) reuses the
  // existing library and just reindexes it, rather than colliding on the
  // key's uniqueness constraint or creating a duplicate.
  const key = `local-folder-${createHash("sha1").update(directory).digest("hex")}`;
  const [existing] = await fastify.db.select().from(assetLibraries).where(eq(assetLibraries.key, key)).limit(1);
  if (existing) return { libraryId: existing.id };

  const id = randomUUID();
  const stamp = now();
  await fastify.db.insert(assetLibraries).values({ id, key, name, directory, createdAt: stamp, updatedAt: stamp });
  // A placeholder archive, already marked "imported" - runReindexLibrary
  // requires one to exist (it's normally the record of a real zip import)
  // before it'll walk a library's directory at all.
  await fastify.db.insert(assetArchives).values({
    id: randomUUID(),
    libraryId: id,
    filename: "(added directly, not from an archive)",
    sourcePath: directory,
    sizeBytes: 0,
    checksumSha256: null,
    status: "imported",
    errorMessage: null,
    filesExtracted: 0,
    filesTotal: null,
    detectedAt: stamp,
    importedAt: stamp,
    updatedAt: stamp,
  });

  return { libraryId: id };
}

// --- Refresh Downloads: detect archives, advance detected -> downloading/ready ---

export async function runRefreshDownloads(fastify: FastifyInstance, directoryOverride?: string): Promise<void> {
  const candidates = await scanDownloadsForArchives(fastify, directoryOverride);
  for (const candidate of candidates) {
    await refreshOneCandidate(fastify, candidate);
    // One broadcast per candidate, not per individual DB write inside it -
    // there are only ever a handful of archives at once, so per-candidate
    // granularity is already plenty responsive without instrumenting every
    // branch below separately.
    await broadcastAssetLibraries(fastify);
  }
}

async function refreshOneCandidate(fastify: FastifyInstance, candidate: DetectedArchiveCandidate): Promise<void> {
  const library = await ensureLibrary(fastify, candidate.library);
  const [existing] = await fastify.db
    .select()
    .from(assetArchives)
    .where(and(eq(assetArchives.libraryId, library.id), eq(assetArchives.filename, candidate.filename)))
    .limit(1);

  if (!existing) {
    await fastify.db.insert(assetArchives).values({
      id: randomUUID(),
      libraryId: library.id,
      filename: candidate.filename,
      sourcePath: candidate.sourcePath,
      sizeBytes: candidate.sizeBytes,
      checksumSha256: null,
      status: "detected",
      errorMessage: null,
      filesExtracted: 0,
      filesTotal: null,
      detectedAt: now(),
      importedAt: null,
      updatedAt: now(),
    });
    return;
  }

  // Already mid-import or already failed - a refresh doesn't touch these,
  // Import Ready Archives / a fresh manual retry handles them instead.
  if (existing.status === "importing" || existing.status === "error") return;

  if (existing.sizeBytes !== candidate.sizeBytes) {
    // The file at this path changed since we last looked (e.g. re-downloaded,
    // or a new version overwrote it under the same name) - treat it as
    // needing full re-verification rather than trusting the old checksum.
    await fastify.db
      .update(assetArchives)
      .set({ sizeBytes: candidate.sizeBytes, checksumSha256: null, status: "detected", updatedAt: now() })
      .where(eq(assetArchives.id, existing.id));
    return;
  }

  if (existing.status === "imported") return; // stable, already done - nothing to do

  // status is "detected" or "downloading" and size hasn't moved - see if
  // it's actually finished now.
  const stable = await checkArchiveStability(candidate.sourcePath, candidate.sizeBytes);
  if (!stable) {
    await fastify.db.update(assetArchives).set({ status: "downloading", updatedAt: now() }).where(eq(assetArchives.id, existing.id));
    return;
  }
  const integrity = await verifyZipIntegrity(candidate.sourcePath);
  if (!integrity.ok) {
    await fastify.db.update(assetArchives).set({ status: "downloading", updatedAt: now() }).where(eq(assetArchives.id, existing.id));
    return;
  }
  const checksum = await computeChecksum(candidate.sourcePath);
  await fastify.db
    .update(assetArchives)
    .set({ status: "ready", checksumSha256: checksum, filesTotal: integrity.entryCount, updatedAt: now() })
    .where(eq(assetArchives.id, existing.id));
}

// --- Import Ready Archives: extract + index + thumbnail ---

async function upsertAssetFile(
  fastify: FastifyInstance,
  fields: { libraryId: string; archiveId: string; relativePath: string; name: string; category: string; width: number | null; height: number | null; sizeBytes: number; thumbnailPath: string | null },
): Promise<void> {
  const [existing] = await fastify.db
    .select({ id: assetFiles.id })
    .from(assetFiles)
    .where(and(eq(assetFiles.libraryId, fields.libraryId), eq(assetFiles.relativePath, fields.relativePath)))
    .limit(1);
  if (existing) {
    await fastify.db.update(assetFiles).set(fields).where(eq(assetFiles.id, existing.id));
  } else {
    await fastify.db.insert(assetFiles).values({ id: randomUUID(), createdAt: now(), ...fields });
  }
}

async function extractOneArchive(
  fastify: FastifyInstance,
  archive: typeof assetArchives.$inferSelect,
  library: typeof assetLibraries.$inferSelect,
  preset?: ThumbnailPreset,
): Promise<{ processed: number; cancelled: boolean }> {
  await mkdir(library.directory, { recursive: true });
  const thumbsDir = join(fastify.config.assetLibraryDir, ".thumbnails", library.id);
  await mkdir(thumbsDir, { recursive: true });
  const { size: thumbnailSize, quality: thumbnailQuality } = resolveThumbnailPreset(preset);

  let processed = 0;
  let cancelled = false;

  await new Promise<void>((resolvePromise, rejectPromise) => {
    yauzl.open(archive.sourcePath, { lazyEntries: true, autoClose: true }, (err, zipfile) => {
      if (err || !zipfile) return rejectPromise(err ?? new Error("Failed to open archive"));

      const handleNext = () => zipfile.readEntry();

      zipfile.on("error", (streamErr) => rejectPromise(streamErr));
      zipfile.on("end", () => resolvePromise());

      zipfile.on("entry", (entry) => {
        void (async () => {
          try {
            if (/\/$/.test(entry.fileName)) return handleNext(); // directory entry

            const ext = extname(entry.fileName).toLowerCase();
            if (!IMAGE_EXTENSIONS.has(ext)) return handleNext();

            const dest = resolveSafeEntryPath(library.directory, entry.fileName);
            if (!dest) {
              fastify.log.warn(`Rejected zip entry outside library directory: ${entry.fileName}`);
              return handleNext();
            }

            await mkdir(dirname(dest), { recursive: true });
            const readStream = await new Promise<NodeJS.ReadableStream>((res, rej) => {
              zipfile.openReadStream(entry, (streamErr, stream) => (streamErr || !stream ? rej(streamErr) : res(stream)));
            });
            await new Promise<void>((res, rej) => {
              const out = createWriteStream(dest);
              readStream.pipe(out);
              out.on("finish", () => res());
              out.on("error", rej);
              readStream.on("error", rej);
            });

            const relativePath = relative(library.directory, dest).split(sep).join("/");
            const category = relativePath.includes("/") ? relativePath.slice(0, relativePath.lastIndexOf("/")) : "";
            const name = relativePath.slice(relativePath.lastIndexOf("/") + 1);

            let width: number | null = null;
            let height: number | null = null;
            let thumbnailPath: string | null = null;
            try {
              const meta = await sharp(dest).metadata();
              width = meta.width ?? null;
              height = meta.height ?? null;
              const thumbName = `${createHash("sha1").update(relativePath).digest("hex")}.webp`;
              const thumbAbsPath = join(thumbsDir, thumbName);
              await sharp(dest).resize(thumbnailSize, thumbnailSize, { fit: "inside" }).webp({ quality: thumbnailQuality }).toFile(thumbAbsPath);
              thumbnailPath = [".thumbnails", library.id, thumbName].join("/");
            } catch (thumbErr) {
              // A single unreadable/corrupt image shouldn't fail the whole
              // archive - index it without dimensions/thumbnail, the drawer
              // falls back to a placeholder for those.
              fastify.log.warn(`Thumbnail/metadata failed for ${relativePath}: ${(thumbErr as Error).message}`);
            }

            await upsertAssetFile(fastify, {
              libraryId: library.id,
              archiveId: archive.id,
              relativePath,
              name,
              category,
              width,
              height,
              sizeBytes: 0,
              thumbnailPath,
            });

            processed++;
            if (processed % YIELD_EVERY_N_FILES === 0) {
              await fastify.db.update(assetArchives).set({ filesExtracted: processed, updatedAt: now() }).where(eq(assetArchives.id, archive.id));
              await broadcastAssetLibraries(fastify);
              await yieldEventLoop();
              if (isCancelled(library.id)) {
                cancelled = true;
                zipfile.close();
                return resolvePromise();
              }
            }
            handleNext();
          } catch (entryErr) {
            rejectPromise(entryErr);
          }
        })();
      });

      zipfile.readEntry();
    });
  });

  return { processed, cancelled };
}

// The images inside these archives (jpg/png/webp) are already compressed,
// so zip compression barely shrinks them further - the archive's own
// compressed size is a reasonable proxy for how much space extraction
// needs, plus a margin for the generated thumbnails and directory
// overhead. Deliberately conservative: better to refuse an import that
// would have just barely fit than to repeat today's disk-full outage.
const EXTRACTION_SIZE_MULTIPLIER = 1.15;

export async function runImportReadyArchives(fastify: FastifyInstance, archiveIds?: string[], preset?: ThumbnailPreset): Promise<void> {
  const rows = archiveIds?.length
    ? await Promise.all(archiveIds.map(async (id) => (await fastify.db.select().from(assetArchives).where(eq(assetArchives.id, id)).limit(1))[0]))
    : await fastify.db.select().from(assetArchives).where(eq(assetArchives.status, "ready"));

  // Cleared up front so a stale Cancel from a previous, already-finished
  // run of this library's job can't silently cancel this new one, and
  // cleared again in `finally` so this run's own cancellation never leaks
  // into whatever job comes next for the same library.
  const libraryIds = new Set(rows.filter((a): a is NonNullable<typeof a> => !!a).map((a) => a.libraryId));
  for (const id of libraryIds) clearCancelFlag(id);

  try {
    await runImportReadyArchivesBody(fastify, rows, preset);
  } finally {
    for (const id of libraryIds) clearCancelFlag(id);
  }
}

async function runImportReadyArchivesBody(
  fastify: FastifyInstance,
  rows: (typeof assetArchives.$inferSelect | undefined)[],
  preset?: ThumbnailPreset,
): Promise<void> {
  for (const archive of rows) {
    if (!archive || archive.status !== "ready") continue;

    if (isCancelled(archive.libraryId)) {
      await fastify.db.update(assetArchives).set({ status: "cancelled", updatedAt: now() }).where(eq(assetArchives.id, archive.id));
      await broadcastAssetLibraries(fastify);
      continue;
    }

    // Duplicate-safe: if another archive anywhere already has this exact
    // checksum and finished importing, this one is a no-op skip - no
    // re-extraction, no duplicated asset rows.
    if (archive.checksumSha256) {
      const [dupe] = await fastify.db
        .select({ id: assetArchives.id })
        .from(assetArchives)
        .where(and(eq(assetArchives.checksumSha256, archive.checksumSha256), eq(assetArchives.status, "imported")))
        .limit(1);
      if (dupe && dupe.id !== archive.id) {
        await fastify.db.update(assetArchives).set({ status: "imported", importedAt: now(), updatedAt: now() }).where(eq(assetArchives.id, archive.id));
        await broadcastAssetLibraries(fastify);
        continue;
      }
    }

    const [library] = await fastify.db.select().from(assetLibraries).where(eq(assetLibraries.id, archive.libraryId)).limit(1);
    if (!library) continue;

    // Checked fresh before each archive, not once for the whole batch -
    // extracting one archive changes how much room the next one has. Reuses
    // the same critical-threshold logic as the upload preflight checks
    // (assertStorageAvailable) rather than a separate raw byte comparison,
    // so a single STORAGE_CRITICAL_THRESHOLD_MB setting governs both.
    const estimatedBytes = archive.sizeBytes * EXTRACTION_SIZE_MULTIPLIER;
    try {
      await assertStorageAvailable(fastify, estimatedBytes);
    } catch (err) {
      if (!(err instanceof StorageFullError)) throw err;
      const health = await getStorageHealth(fastify);
      fastify.log.warn(
        { event: "asset-import.blocked-storage", archiveId: archive.id, filename: archive.filename, estimatedBytes, availableBytes: health.availableBytes },
        "refusing to extract archive - not enough disk headroom",
      );
      await fastify.db
        .update(assetArchives)
        .set({
          status: "error",
          errorMessage: `Not enough disk space to extract (needs ~${Math.round(estimatedBytes / 1024 / 1024)}MB, ${health.availableBytes === null ? "unknown" : Math.round(health.availableBytes / 1024 / 1024)}MB available)`,
          updatedAt: now(),
        })
        .where(eq(assetArchives.id, archive.id));
      await broadcastAssetLibraries(fastify);
      continue;
    }

    await fastify.db.update(assetArchives).set({ status: "importing", updatedAt: now() }).where(eq(assetArchives.id, archive.id));
    await broadcastAssetLibraries(fastify);
    try {
      const { processed: filesExtracted, cancelled } = await extractOneArchive(fastify, archive, library, preset);
      await fastify.db
        .update(assetArchives)
        .set(
          cancelled
            ? { status: "cancelled", filesExtracted, updatedAt: now() }
            : { status: "imported", filesExtracted, importedAt: now(), updatedAt: now(), errorMessage: null },
        )
        .where(eq(assetArchives.id, archive.id));
    } catch (err) {
      // Already-written files/rows are deliberately left in place - a
      // re-run resumes via the (libraryId, relativePath) unique constraint
      // instead of restarting from zero.
      await fastify.db
        .update(assetArchives)
        .set({ status: "error", errorMessage: (err as Error).message, updatedAt: now() })
        .where(eq(assetArchives.id, archive.id));
    }
    await broadcastAssetLibraries(fastify);
  }
}

// --- Reindex: re-walk an already-extracted library's directory tree ---

async function walkImageFiles(dir: string): Promise<string[]> {
  const found: string[] = [];
  let entries;
  try {
    entries = await readdir(dir, { withFileTypes: true });
  } catch {
    return found;
  }
  for (const entry of entries) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name === ".thumbnails") continue;
      found.push(...(await walkImageFiles(full)));
    } else if (IMAGE_EXTENSIONS.has(extname(entry.name).toLowerCase())) {
      found.push(full);
    }
  }
  return found;
}

export interface PreviewFolderResult {
  fileCount: number;
  originalBytes: number;
  // Thumbnails are resized/recompressed, so they're always much smaller
  // than the originals - this ratio is a rough, honestly-labeled estimate
  // (based on what real imports this session actually produced, which
  // ranged from ~2% to ~8% of original size depending on the source
  // images), not a precise prediction. Good enough to catch "this is
  // obviously going to be way too big" before committing to a slow walk.
  estimatedThumbnailBytes: number;
}
const THUMBNAIL_SIZE_ESTIMATE_RATIO = 0.05;

// Fast dry run for "Add Folder" - counts image files and sums their
// on-disk size via stat only, no image decode/thumbnail/DB write, so it
// stays quick even for a folder with tens of thousands of files.
export async function previewFolder(directory: string): Promise<PreviewFolderResult> {
  const paths = await walkImageFiles(directory);
  let originalBytes = 0;
  for (const path of paths) {
    const info = await stat(path).catch(() => null);
    if (info) originalBytes += info.size;
  }
  return { fileCount: paths.length, originalBytes, estimatedThumbnailBytes: Math.round(originalBytes * THUMBNAIL_SIZE_ESTIMATE_RATIO) };
}

export interface BrowseDirectoryEntry {
  name: string;
  path: string;
}
export interface BrowseDirectoryResult {
  path: string;
  parent: string | null;
  entries: BrowseDirectoryEntry[];
}

// A real absolute filesystem path can never come out of a browser's file
// picker (File System Access API hands back an opaque handle, not a path
// string, and plain <input type=file webkitdirectory> redacts it entirely -
// both are deliberate browser sandboxing, not something worth working
// around). Since "Add Folder" needs a path the *server* can read, this lets
// the server browse its own filesystem instead: list one directory's
// subfolders at a time, GM clicks into one, path fills in - same result as
// a native picker, without pretending a browser could ever hand over a path.
export async function browseDirectory(startPath?: string): Promise<BrowseDirectoryResult> {
  let target = resolve(startPath && startPath.trim() ? startPath.trim() : homedir());
  const info = await stat(target).catch(() => null);
  if (!info || !info.isDirectory()) target = homedir();

  const dirents = await readdir(target, { withFileTypes: true }).catch(() => []);
  const entries = dirents
    .filter((d) => d.isDirectory() && !d.name.startsWith("."))
    .map((d) => ({ name: d.name, path: join(target, d.name) }))
    .sort((a, b) => a.name.localeCompare(b.name));
  const parentPath = dirname(target);
  return { path: target, parent: parentPath === target ? null : parentPath, entries };
}

export interface SniffFolderResult {
  kind: "archives" | "images" | "empty";
  zipCount: number;
  imageCount: number;
}

// Backs a single "Add Assets" entry point that auto-routes to whichever of
// the two existing flows actually fits, instead of making a GM already
// know up front whether a path is "still-zipped archives" (-> Scan For
// Archives / refresh-downloads) or "already-extracted images" (-> Add An
// Already-Extracted Folder) before they can even start. A shallow listing
// only - not a recursive walk - since this just needs to tell the two
// cases apart quickly, not enumerate everything. Checks one level of
// subdirectories for images too, since a real extracted pack's images
// typically live under category subfolders, not loose at the root.
export async function sniffFolder(directory: string): Promise<SniffFolderResult> {
  const entries = await readdir(directory, { withFileTypes: true }).catch(() => []);
  let zipCount = 0;
  let imageCount = 0;
  for (const entry of entries) {
    if (!entry.isFile()) continue;
    const ext = extname(entry.name).toLowerCase();
    if (ext === ".zip") zipCount++;
    else if (IMAGE_EXTENSIONS.has(ext)) imageCount++;
  }
  if (zipCount === 0 && imageCount === 0) {
    for (const entry of entries) {
      if (!entry.isDirectory()) continue;
      const subEntries = await readdir(join(directory, entry.name)).catch(() => []);
      if (subEntries.some((f) => IMAGE_EXTENSIONS.has(extname(f).toLowerCase()))) {
        imageCount = 1;
        break;
      }
    }
  }
  const kind: SniffFolderResult["kind"] = zipCount > 0 ? "archives" : imageCount > 0 ? "images" : "empty";
  return { kind, zipCount, imageCount };
}

export async function runReindexLibrary(fastify: FastifyInstance, libraryId: string, preset?: ThumbnailPreset): Promise<void> {
  clearCancelFlag(libraryId); // a stale Cancel from a previous, already-finished run shouldn't affect this new one
  try {
    await runReindexLibraryBody(fastify, libraryId, preset);
  } finally {
    clearCancelFlag(libraryId); // this run's own cancellation shouldn't leak into whatever comes next
  }
}

async function runReindexLibraryBody(fastify: FastifyInstance, libraryId: string, preset?: ThumbnailPreset): Promise<void> {
  const [library] = await fastify.db.select().from(assetLibraries).where(eq(assetLibraries.id, libraryId)).limit(1);
  if (!library) return;
  const [latestArchive] = await fastify.db
    .select()
    .from(assetArchives)
    .where(and(eq(assetArchives.libraryId, libraryId), eq(assetArchives.status, "imported")))
    .orderBy(desc(assetArchives.importedAt))
    .limit(1);
  if (!latestArchive) return; // nothing imported yet - nothing to reindex

  const thumbsDir = join(fastify.config.assetLibraryDir, ".thumbnails", library.id);
  await mkdir(thumbsDir, { recursive: true });
  const { size: thumbnailSize, quality: thumbnailQuality } = resolveThumbnailPreset(preset);

  const files = await walkImageFiles(library.directory);
  let processed = 0;
  for (const absPath of files) {
    if (isCancelled(libraryId)) break;
    const relativePath = relative(library.directory, absPath).split(sep).join("/");
    const [existing] = await fastify.db
      .select({ id: assetFiles.id })
      .from(assetFiles)
      .where(and(eq(assetFiles.libraryId, library.id), eq(assetFiles.relativePath, relativePath)))
      .limit(1);
    if (existing) continue; // already indexed - reindex only picks up new files, doesn't re-probe every existing one

    const category = relativePath.includes("/") ? relativePath.slice(0, relativePath.lastIndexOf("/")) : "";
    const name = relativePath.slice(relativePath.lastIndexOf("/") + 1);
    let width: number | null = null;
    let height: number | null = null;
    let thumbnailPath: string | null = null;
    try {
      const meta = await sharp(absPath).metadata();
      width = meta.width ?? null;
      height = meta.height ?? null;
      const thumbName = `${createHash("sha1").update(relativePath).digest("hex")}.webp`;
      await sharp(absPath).resize(thumbnailSize, thumbnailSize, { fit: "inside" }).webp({ quality: thumbnailQuality }).toFile(join(thumbsDir, thumbName));
      thumbnailPath = [".thumbnails", library.id, thumbName].join("/");
    } catch (thumbErr) {
      fastify.log.warn(`Reindex thumbnail failed for ${relativePath}: ${(thumbErr as Error).message}`);
    }

    await upsertAssetFile(fastify, { libraryId: library.id, archiveId: latestArchive.id, relativePath, name, category, width, height, sizeBytes: 0, thumbnailPath });
    processed++;
    if (processed % YIELD_EVERY_N_FILES === 0) {
      await broadcastAssetLibraries(fastify);
      await yieldEventLoop();
    }
  }
  // A final broadcast even when the walk finished on a non-round batch
  // boundary (or found nothing new at all) - otherwise the UI's last-seen
  // state can be stale by up to YIELD_EVERY_N_FILES - 1 files.
  await broadcastAssetLibraries(fastify);
}

export function knownLibraryPatterns(): KnownLibraryPattern[] {
  return KNOWN_LIBRARY_PATTERNS;
}

// --- Snapshot restore: install a pre-built thumbnail set onto a fresh
// deployment (e.g. moving an already-imported library from a local dev
// machine to a hosted instance) without re-downloading/re-extracting the
// full source archives there - see routes/asset-libraries.ts's
// import-snapshot route, and scripts/export-asset-snapshot.ts which builds
// the zip this expects to receive. Entries are written verbatim under
// assetLibraryDir (they already carry their own ".thumbnails/<libraryId>/"
// prefix), with the same zip-slip defense as a real archive extraction.

export function extractSnapshotZip(fastify: FastifyInstance, zipPath: string): Promise<number> {
  const root = fastify.config.assetLibraryDir;
  let written = 0;
  return new Promise<number>((resolvePromise, rejectPromise) => {
    yauzl.open(zipPath, { lazyEntries: true, autoClose: true }, (err, zipfile) => {
      if (err || !zipfile) return rejectPromise(err ?? new Error("Failed to open snapshot zip"));
      const handleNext = () => zipfile.readEntry();
      zipfile.on("error", (streamErr) => rejectPromise(streamErr));
      zipfile.on("end", () => resolvePromise(written));
      zipfile.on("entry", (entry) => {
        void (async () => {
          try {
            if (/\/$/.test(entry.fileName)) return handleNext();
            const dest = resolveSafeEntryPath(root, entry.fileName);
            if (!dest) {
              fastify.log.warn(`Rejected snapshot entry outside asset library directory: ${entry.fileName}`);
              return handleNext();
            }
            await mkdir(dirname(dest), { recursive: true });
            const readStream = await new Promise<NodeJS.ReadableStream>((res, rej) => {
              zipfile.openReadStream(entry, (streamErr, stream) => (streamErr || !stream ? rej(streamErr) : res(stream)));
            });
            await new Promise<void>((res, rej) => {
              const out = createWriteStream(dest);
              readStream.pipe(out);
              out.on("finish", () => res());
              out.on("error", rej);
              readStream.on("error", rej);
            });
            written++;
            if (written % YIELD_EVERY_N_FILES === 0) await yieldEventLoop();
            handleNext();
          } catch (entryErr) {
            rejectPromise(entryErr);
          }
        })();
      });
      zipfile.readEntry();
    });
  });
}

// Chunked alternative to the single-shot import-snapshot flow above (see
// scripts/upload-asset-snapshot.ts for the sending side): each chunk
// carries raw thumbnail files directly - no zip framing at all - so a
// dropped connection loses one bounded chunk (tens of MB), never an entire
// multi-GB single request. destPath is a wire-supplied thumbnailPath (e.g.
// ".thumbnails/<libraryId>/<hash>.webp") sent as its own field, NOT
// multipart's own "filename" attribute (which gets reduced to a bare
// basename by the parser - directory components don't survive it). Always
// validated via resolveSafeEntryPath, the same as a zip entry name, since
// this is wire input regardless of the fact it's normally sent by our own
// CLI script.
export async function writeSnapshotChunkFile(fastify: FastifyInstance, destPath: string, stream: NodeJS.ReadableStream): Promise<boolean> {
  const dest = resolveSafeEntryPath(fastify.config.assetLibraryDir, destPath);
  if (!dest) {
    fastify.log.warn(`Rejected snapshot chunk entry outside asset library directory: ${destPath}`);
    stream.resume(); // drain so the multipart parser doesn't stall waiting for this part to be consumed
    return false;
  }
  await mkdir(dirname(dest), { recursive: true });
  await new Promise<void>((res, rej) => {
    const out = createWriteStream(dest);
    stream.pipe(out);
    out.on("finish", () => res());
    out.on("error", rej);
    stream.on("error", rej);
  });
  return true;
}

export interface AssetSnapshotManifest {
  library: { id: string; key: string; name: string; directorySegment: string };
  archives: Array<{
    id: string;
    filename: string;
    sourcePath: string;
    sizeBytes: number;
    checksumSha256: string | null;
    status: string;
    filesExtracted: number;
    filesTotal: number | null;
    detectedAt: string;
    importedAt: string | null;
  }>;
  files: Array<{
    id: string;
    archiveId: string;
    relativePath: string;
    name: string;
    category: string;
    width: number | null;
    height: number | null;
    sizeBytes: number;
    thumbnailPath: string | null;
  }>;
}

const UPSERT_BATCH_SIZE = 500;

/** Installs a manifest's library/archive/file rows, batched to stay well under SQLite's per-statement bound-parameter limit. */
export async function applySnapshotManifest(fastify: FastifyInstance, manifest: AssetSnapshotManifest): Promise<void> {
  const stamp = now();
  const [existingLibrary] = await fastify.db.select().from(assetLibraries).where(eq(assetLibraries.key, manifest.library.key)).limit(1);
  const libraryId = existingLibrary?.id ?? manifest.library.id;
  if (!existingLibrary) {
    await fastify.db.insert(assetLibraries).values({
      id: libraryId,
      key: manifest.library.key,
      name: manifest.library.name,
      directory: join(fastify.config.assetLibraryDir, manifest.library.directorySegment),
      createdAt: stamp,
      updatedAt: stamp,
    });
  }

  for (const archive of manifest.archives) {
    const [existingArchive] = await fastify.db
      .select({ id: assetArchives.id })
      .from(assetArchives)
      .where(and(eq(assetArchives.libraryId, libraryId), eq(assetArchives.filename, archive.filename)))
      .limit(1);
    if (existingArchive) continue; // already recorded on this deployment - don't clobber its own local status
    await fastify.db.insert(assetArchives).values({
      id: archive.id,
      libraryId,
      filename: archive.filename,
      sourcePath: archive.sourcePath,
      sizeBytes: archive.sizeBytes,
      checksumSha256: archive.checksumSha256,
      status: archive.status as (typeof assetArchives.$inferInsert)["status"],
      errorMessage: null,
      filesExtracted: archive.filesExtracted,
      filesTotal: archive.filesTotal,
      detectedAt: archive.detectedAt,
      importedAt: archive.importedAt,
      updatedAt: stamp,
    });
  }

  for (let i = 0; i < manifest.files.length; i += UPSERT_BATCH_SIZE) {
    const batch = manifest.files.slice(i, i + UPSERT_BATCH_SIZE);
    await fastify.db
      .insert(assetFiles)
      .values(batch.map((file) => ({ ...file, libraryId, createdAt: stamp })))
      .onConflictDoUpdate({
        target: [assetFiles.libraryId, assetFiles.relativePath],
        set: {
          name: sql`excluded.name`,
          category: sql`excluded.category`,
          width: sql`excluded.width`,
          height: sql`excluded.height`,
          sizeBytes: sql`excluded.size_bytes`,
          thumbnailPath: sql`excluded.thumbnail_path`,
        },
      });
    await yieldEventLoop();
  }
}
