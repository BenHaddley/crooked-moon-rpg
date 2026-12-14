import type { FastifyInstance } from "fastify";
import { randomUUID } from "node:crypto";
import { createWriteStream } from "node:fs";
import { unlink, stat, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pipeline } from "node:stream/promises";
import { and, asc, count, desc, eq, gt, inArray, like, or, sql } from "drizzle-orm";
import {
  ImportReadyArchivesInputSchema,
  RefreshDownloadsInputSchema,
  AddLocalFolderInputSchema,
  PreviewFolderInputSchema,
  ReindexLibraryInputSchema,
  SniffFolderInputSchema,
  type AssetLibrarySummary,
} from "@crooked-moon/schema";
import { assetArchives, assetFiles, assetLibraries, sceneMapAssets } from "../db/schema.js";
import { requireAuth } from "../auth/plugin.js";
import {
  runRefreshDownloads,
  runImportReadyArchives,
  runReindexLibrary,
  extractSnapshotZip,
  applySnapshotManifest,
  writeSnapshotChunkFile,
  uploadLocalAsset,
  registerLocalFolder,
  previewFolder,
  browseDirectory,
  sniffFolder,
  requestCancelLibraryJob,
  type AssetSnapshotManifest,
} from "../services/asset-import.js";
import { assertStorageAvailable, StorageFullError, getStorageHealth } from "../services/storage-health.js";
import { buildAssetLibrarySummaries } from "../services/asset-library-broadcast.js";

const LOCAL_UPLOAD_ALLOWED_MIME = new Set(["image/jpeg", "image/png", "image/webp"]);
const LOCAL_UPLOAD_MAX_BYTES = 15 * 1024 * 1024;

export default async function assetLibraryRoutes(fastify: FastifyInstance) {
  fastify.get("/api/asset-libraries", { preHandler: requireAuth }, async (_request, reply) => {
    return reply.send(await buildAssetLibrarySummaries(fastify));
  });

  // Asset libraries are shared, server-wide resources (not campaign-scoped),
  // so there's no per-campaign role to check here - any authenticated user
  // can trigger a scan/import/reindex. Revisit if a multi-GM install ever
  // needs this tightened to a specific role.
  fastify.post("/api/asset-libraries/refresh-downloads", { preHandler: requireAuth }, async (request, reply) => {
    const parsed = RefreshDownloadsInputSchema.safeParse(request.body ?? {});
    if (!parsed.success) return reply.code(400).send({ error: "Invalid input", details: parsed.error.flatten() });
    void runRefreshDownloads(fastify, parsed.data.directory).catch((err) => fastify.log.error(err, "asset library refresh failed"));
    return reply.code(202).send({ status: "started" });
  });

  // A fast dry run - no image processing, no DB writes - so a GM can see
  // roughly what "Add Folder" would commit to (file count, an estimated
  // thumbnail footprint) and compare it against real available storage
  // before actually starting the slow part.
  fastify.post("/api/asset-libraries/preview-folder", { preHandler: requireAuth }, async (request, reply) => {
    const parsed = PreviewFolderInputSchema.safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({ error: "Invalid input", details: parsed.error.flatten() });
    const preview = await previewFolder(parsed.data.directory);
    const health = await getStorageHealth(fastify);
    return reply.send({ ...preview, availableBytes: health.availableBytes });
  });

  // Backs the single "Add Assets" entry point - tells whether a path holds
  // still-zipped archives or already-extracted images, so the client can
  // route to the right existing flow without the GM needing to already
  // know which one applies.
  fastify.post("/api/asset-libraries/sniff-folder", { preHandler: requireAuth }, async (request, reply) => {
    const parsed = SniffFolderInputSchema.safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({ error: "Invalid input", details: parsed.error.flatten() });
    return reply.send(await sniffFolder(parsed.data.directory));
  });

  // Server-side stand-in for a native folder picker - see browseDirectory()
  // for why a browser can never hand back a real filesystem path. Starts at
  // the server's home directory with no query param.
  fastify.get("/api/asset-libraries/browse-directory", { preHandler: requireAuth }, async (request, reply) => {
    const { path } = request.query as { path?: string };
    return reply.send(await browseDirectory(path));
  });

  // For a folder that's already just images - no zip/archive step at all.
  // Registration happens synchronously (so a bad path comes back as a real
  // 400, not a silent background failure); the walk/thumbnail pass that
  // follows is the slow part and runs in the background like every other
  // import action here.
  fastify.post("/api/asset-libraries/add-folder", { preHandler: requireAuth }, async (request, reply) => {
    const parsed = AddLocalFolderInputSchema.safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({ error: "Invalid input", details: parsed.error.flatten() });
    let libraryId: string;
    try {
      ({ libraryId } = await registerLocalFolder(fastify, parsed.data.name, parsed.data.directory));
    } catch (err) {
      return reply.code(400).send({ error: (err as Error).message });
    }
    void runReindexLibrary(fastify, libraryId, parsed.data.thumbnailPreset).catch((err) => fastify.log.error(err, "asset library folder index failed"));
    return reply.code(202).send({ status: "started", libraryId });
  });

  fastify.post("/api/asset-libraries/import-ready", { preHandler: requireAuth }, async (request, reply) => {
    const parsed = ImportReadyArchivesInputSchema.safeParse(request.body ?? {});
    if (!parsed.success) return reply.code(400).send({ error: "Invalid input", details: parsed.error.flatten() });
    void runImportReadyArchives(fastify, parsed.data.archiveIds, parsed.data.thumbnailPreset).catch((err) => fastify.log.error(err, "asset library import failed"));
    return reply.code(202).send({ status: "started" });
  });

  fastify.post("/api/asset-libraries/:id/reindex", { preHandler: requireAuth }, async (request, reply) => {
    const { id } = request.params as { id: string };
    const parsed = ReindexLibraryInputSchema.safeParse(request.body ?? {});
    if (!parsed.success) return reply.code(400).send({ error: "Invalid input", details: parsed.error.flatten() });
    void runReindexLibrary(fastify, id, parsed.data.thumbnailPreset).catch((err) => fastify.log.error(err, "asset library reindex failed"));
    return reply.code(202).send({ status: "started" });
  });

  // Stops the currently-running Import Ready Archives / Reindex job for
  // this library at its next checkpoint (sub-second to a few seconds,
  // never more than YIELD_EVERY_N_FILES files away) - already-written
  // files/rows are left in place, same as a hard failure, so a later
  // Import/Reindex resumes rather than restarting from zero. A no-op if
  // nothing's actually running for this library right now.
  fastify.post("/api/asset-libraries/:id/cancel", { preHandler: requireAuth }, async (request, reply) => {
    const { id } = request.params as { id: string };
    requestCancelLibraryJob(id);
    return reply.code(202).send({ status: "cancel-requested" });
  });

  // A GM's own machine, browsed entirely client-side via the File System
  // Access API (see AssetsDrawer.vue's "My Computer" source) - nothing
  // about the folder's contents reaches the server until this one file is
  // actually placed on a map. Keeps a multi-GB local art pack from ever
  // needing to live on the server's disk: only what's actually used gets
  // stored, thumbnailed the same way a bulk-imported archive's files are.
  fastify.post("/api/asset-libraries/local-upload", { preHandler: requireAuth }, async (request, reply) => {
    const file = await request.file({ limits: { fileSize: LOCAL_UPLOAD_MAX_BYTES } });
    if (!file) return reply.code(400).send({ error: "No file uploaded" });
    if (!LOCAL_UPLOAD_ALLOWED_MIME.has(file.mimetype)) {
      return reply.code(400).send({ error: `Unsupported file type '${file.mimetype}' - use JPG, PNG, or WebP` });
    }

    const buffer = await file.toBuffer();
    if (file.file.truncated) return reply.code(400).send({ error: "File too large (max 15MB)" });

    try {
      await assertStorageAvailable(fastify, buffer.length * 1.15);
      const result = await uploadLocalAsset(fastify, buffer, file.filename);
      return reply.send(result);
    } catch (err) {
      if (err instanceof StorageFullError) throw err;
      fastify.log.warn(err, "local asset upload failed");
      return reply.code(400).send({ error: "Couldn't process that image - it may be corrupt or an unsupported format" });
    }
  });

  // Removes a library and everything under it (its files, archive rows, and
  // any scene_map_assets placed from it) - used to clear out a mistaken or
  // throwaway import (e.g. a test library created while migrating data)
  // without leaving orphaned rows the foreign_keys=ON pragma would reject.
  fastify.delete("/api/asset-libraries/:id", { preHandler: requireAuth }, async (request, reply) => {
    const { id } = request.params as { id: string };
    const [library] = await fastify.db.select().from(assetLibraries).where(eq(assetLibraries.id, id)).limit(1);
    const fileRows = await fastify.db.select({ id: assetFiles.id }).from(assetFiles).where(eq(assetFiles.libraryId, id));
    const fileIds = fileRows.map((r) => r.id);
    if (fileIds.length > 0) {
      await fastify.db.delete(sceneMapAssets).where(inArray(sceneMapAssets.assetFileId, fileIds));
    }
    await fastify.db.delete(assetFiles).where(eq(assetFiles.libraryId, id));
    await fastify.db.delete(assetArchives).where(eq(assetArchives.libraryId, id));
    await fastify.db.delete(assetLibraries).where(eq(assetLibraries.id, id));
    // The DB rows are what the app actually reads, but the point of this
    // route is reclaiming disk space - leaving the extracted originals and
    // thumbnail cache behind would silently defeat that. force:true makes
    // both safe to call even when nothing was ever extracted there (e.g. a
    // library that only ever received individually-uploaded/thumbnailed
    // files, never a bulk archive import).
    if (library) {
      await rm(library.directory, { recursive: true, force: true }).catch((err) => fastify.log.warn(err, "failed to remove asset library directory"));
      await rm(join(fastify.config.assetLibraryDir, ".thumbnails", id), { recursive: true, force: true }).catch((err) =>
        fastify.log.warn(err, "failed to remove asset library thumbnail cache"),
      );
    }
    return reply.code(204).send();
  });

  // One-time migration path: install an already-imported library (built
  // locally via the normal detect->import flow) onto a fresh deployment
  // without re-downloading/re-extracting the full source archives there -
  // see apps/server/src/scripts/export-asset-snapshot.ts, which builds the
  // multipart payload this expects (a "manifest" JSON field describing the
  // library/archive/file rows, and a "thumbnails" zip of just the
  // generated thumbnail images - never the multi-GB originals, since
  // nothing in the UI ever renders those). Uses the same requireAuth trust
  // level as the rest of this route family; a higher per-request file-size
  // limit is set only on this call, not globally, so ordinary uploads
  // elsewhere are unaffected.
  fastify.post("/api/asset-libraries/import-snapshot", { preHandler: requireAuth }, async (request, reply) => {
    let manifest: AssetSnapshotManifest | null = null;
    const tmpZipPath = join(tmpdir(), `asset-snapshot-${randomUUID()}.zip`);
    let hasZip = false;
    try {
      for await (const part of request.parts({
        limits: { fileSize: 2 * 1024 * 1024 * 1024, files: 1, fields: 5, fieldSize: 200 * 1024 * 1024 },
      })) {
        if (part.type === "file" && part.fieldname === "thumbnails") {
          await pipeline(part.file, createWriteStream(tmpZipPath));
          hasZip = true;
        } else if (part.type === "field" && part.fieldname === "manifest") {
          manifest = JSON.parse(part.value as string) as AssetSnapshotManifest;
        } else if (part.type === "file") {
          // Drain any unrecognized file part - busboy's parser blocks on an
          // unread file stream, which would otherwise stall this loop
          // forever (e.g. a client that sends "manifest" with a filename,
          // making it a file part instead of a field part).
          part.file.resume();
        }
      }
      if (!manifest) return reply.code(400).send({ error: "Missing manifest field" });

      // The thumbnails zip is already-compressed webp, so its extracted
      // size is close to its zip size - checked before touching the DB at
      // all so a refusal here never leaves 60k+ orphaned asset_files rows
      // pointing at files that were never written (this is exactly how
      // today's outage happened).
      if (hasZip) {
        const { size } = await stat(tmpZipPath);
        await assertStorageAvailable(fastify, size * 1.1);
      }

      await applySnapshotManifest(fastify, manifest);
      const filesWritten = hasZip ? await extractSnapshotZip(fastify, tmpZipPath) : 0;

      return reply.send({ status: "ok", filesInManifest: manifest.files.length, thumbnailsExtracted: filesWritten });
    } finally {
      if (hasZip) await unlink(tmpZipPath).catch(() => {});
    }
  });

  // Chunked alternative to import-snapshot above, for a library too large
  // to comfortably move in one multi-GB request - see
  // scripts/upload-asset-snapshot.ts for the sending side. Each request
  // carries a bounded batch of raw thumbnail files (no zip framing) plus an
  // optional "manifest" field, present only on the sender's first chunk -
  // applySnapshotManifest is itself idempotent (upserts by relativePath),
  // so a manifest re-sent on a retried chunk is harmless, but the sender
  // only needs to send it once. A dropped connection loses one bounded
  // chunk's retry, never the whole upload.
  fastify.post("/api/asset-libraries/import-snapshot-chunk", { preHandler: requireAuth }, async (request, reply) => {
    // A conservative fixed estimate, not measured per-request - the sender
    // keeps each chunk well under this, so it's a meaningful preflight
    // without needing exact byte accounting mid-stream. StorageFullError
    // is handled by app.ts's global error handler, same as every other
    // storage-guarded route here.
    await assertStorageAvailable(fastify, 300 * 1024 * 1024);

    let manifest: AssetSnapshotManifest | null = null;
    // Multipart's own "filename" attribute can't be trusted to carry a
    // relative path with directory components at all - it's routinely
    // reduced to just its basename by multipart parsers (confirmed
    // directly against this app's own parser: ".thumbnails/x/a.webp" comes
    // through as plain "a.webp"). Destination paths travel as this
    // separate "paths" field instead (a JSON array, sent before the file
    // parts it describes - see scripts/upload-asset-snapshot.ts), matched
    // to file parts positionally in wire order.
    let destinationPaths: string[] = [];
    let fileIndex = 0;
    let filesWritten = 0;
    for await (const part of request.parts({ limits: { fileSize: 25 * 1024 * 1024, files: 1000, fields: 5, fieldSize: 200 * 1024 * 1024 } })) {
      if (part.type === "field" && part.fieldname === "manifest") {
        manifest = JSON.parse(part.value as string) as AssetSnapshotManifest;
      } else if (part.type === "field" && part.fieldname === "paths") {
        destinationPaths = JSON.parse(part.value as string) as string[];
      } else if (part.type === "file") {
        const destPath = destinationPaths[fileIndex];
        fileIndex++;
        if (!destPath) {
          part.file.resume();
          continue;
        }
        const ok = await writeSnapshotChunkFile(fastify, destPath, part.file);
        if (ok) filesWritten++;
      }
    }
    if (manifest) await applySnapshotManifest(fastify, manifest);
    return reply.send({ status: "ok", filesWritten, manifestApplied: !!manifest });
  });

  fastify.get("/api/asset-libraries/:id/categories", { preHandler: requireAuth }, async (request, reply) => {
    const { id } = request.params as { id: string };
    const rows = await fastify.db
      .selectDistinct({ category: assetFiles.category })
      .from(assetFiles)
      .where(eq(assetFiles.libraryId, id));
    return reply.send(rows.map((r) => r.category).filter(Boolean).sort());
  });

  // Distinct from "Recent" in the drawer (which tracks what a GM has
  // recently *placed* on a map) - this is what's recently *landed in the
  // library*, so a GM who just ran a big import/reindex can jump straight
  // to the new files instead of hunting through folders for them. Fixed-
  // size, no cursor pagination - it's meant as a short "what's new" strip,
  // not a full browsable list.
  fastify.get("/api/asset-libraries/:id/assets/recent", { preHandler: requireAuth }, async (request, reply) => {
    const { id } = request.params as { id: string };
    const { limit } = request.query as { limit?: string };
    const rows = await fastify.db
      .select()
      .from(assetFiles)
      .where(eq(assetFiles.libraryId, id))
      .orderBy(desc(assetFiles.createdAt))
      .limit(Math.min(100, Math.max(1, Number(limit) || 40)));
    return reply.send(rows);
  });

  // "Surprise me" - one random asset, optionally scoped to the category the
  // GM is currently browsing (same leaf-or-prefix semantics as the main
  // assets endpoint's own category filter) so a reroll stays relevant
  // rather than pulling from the whole 60k+-file library every time.
  fastify.get("/api/asset-libraries/:id/assets/random", { preHandler: requireAuth }, async (request, reply) => {
    const { id } = request.params as { id: string };
    const { category } = request.query as { category?: string };
    const conditions = [eq(assetFiles.libraryId, id)];
    if (category) conditions.push(or(eq(assetFiles.category, category), like(assetFiles.category, `${category}/%`))!);
    const [row] = await fastify.db
      .select()
      .from(assetFiles)
      .where(and(...conditions))
      .orderBy(sql`RANDOM()`)
      .limit(1);
    if (!row) return reply.code(404).send({ error: "No assets found" });
    return reply.send(row);
  });

  fastify.get("/api/asset-libraries/:id/assets", { preHandler: requireAuth }, async (request, reply) => {
    const { id } = request.params as { id: string };
    const query = request.query as { search?: string; category?: string; cursor?: string; limit?: string };
    const limit = Math.min(200, Math.max(1, Number(query.limit) || 50));

    const conditions = [eq(assetFiles.libraryId, id)];
    // Token search: split on whitespace, normalize underscores to spaces so
    // "coffin black" matches "Coffin_Black_A_Cloth..." regardless of word
    // order relative to the rest of the filename - every token must appear
    // somewhere in the normalized name (AND, not phrase match).
    const tokens = query.search?.trim().toLowerCase().split(/\s+/).filter(Boolean) ?? [];
    for (const token of tokens) {
      conditions.push(like(sql`lower(replace(${assetFiles.name}, '_', ' '))`, `%${token}%`));
    }
    // A selected category can be a leaf (exact match) or a higher node the
    // GM drilled partway into (e.g. "Core_Settlements/Burial_and_Graves") -
    // in the latter case every file whose own (leaf) category sits beneath
    // it should still match, so this is a prefix match, not exact equality.
    if (query.category) conditions.push(or(eq(assetFiles.category, query.category), like(assetFiles.category, `${query.category}/%`))!);
    if (query.cursor) conditions.push(gt(assetFiles.relativePath, query.cursor));

    const rows = await fastify.db
      .select()
      .from(assetFiles)
      .where(and(...conditions))
      .orderBy(asc(assetFiles.relativePath))
      .limit(limit + 1);

    const hasMore = rows.length > limit;
    const page = hasMore ? rows.slice(0, limit) : rows;
    return reply.send({ assets: page, nextCursor: hasMore ? page[page.length - 1].relativePath : null });
  });
}
