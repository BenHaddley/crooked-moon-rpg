// Dumps one asset library's DB rows (library/archives/files) to a JSON
// manifest, for moving an already-imported library from a local dev
// machine to a fresh deployment - see routes/asset-libraries.ts's
// import-snapshot route for the receiving side. Deliberately does NOT
// touch the actual image/thumbnail files - zip .thumbnails/<libraryId>/
// separately (see docs/asset-library-migration.md for the full command).
//
// Usage: tsx src/scripts/export-asset-snapshot.ts <library-key> [out-file]
import { writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { eq } from "drizzle-orm";
import { createDb } from "../db/client.js";
import { assetArchives, assetFiles, assetLibraries } from "../db/schema.js";
import { knownLibraryPatterns } from "../services/asset-import.js";
import type { AssetSnapshotManifest } from "../services/asset-import.js";

const libraryKey = process.argv[2];
const outFile = process.argv[3] ?? "./manifest.json";
if (!libraryKey) {
  console.error("Usage: tsx src/scripts/export-asset-snapshot.ts <library-key> [out-file]");
  process.exit(1);
}

const databasePath = process.env.DATABASE_PATH ?? "./data/crooked-moon.sqlite";
const db = createDb(databasePath);

const [library] = await db.select().from(assetLibraries).where(eq(assetLibraries.key, libraryKey)).limit(1);
if (!library) {
  console.error(`No asset library found with key "${libraryKey}"`);
  process.exit(1);
}

// A bulk-imported pack (Forgotten Adventures etc.) has a known
// directorySegment; a library added directly via "Add Folder" doesn't -
// its `directory` is an arbitrary absolute path outside assetLibraryDir
// entirely, since it was never extracted there in the first place. Either
// way this only matters for the receiving server's own bookkeeping
// (applySnapshotManifest just joins it under ITS assetLibraryDir) - a
// snapshot only ever ships thumbnails, never originals, so nothing ever
// actually reads back through this path on the receiving end.
const pattern = knownLibraryPatterns().find((p) => p.key === libraryKey);
const directorySegment = pattern?.directorySegment ?? `Local-Folders/${library.key}`;

const archives = await db.select().from(assetArchives).where(eq(assetArchives.libraryId, library.id));
const allFiles = await db.select().from(assetFiles).where(eq(assetFiles.libraryId, library.id));
// Only files that actually have a generated thumbnail are worth shipping -
// one without one has nothing to render on the receiving end anyway.
const files = allFiles.filter((f) => f.thumbnailPath);

const manifest: AssetSnapshotManifest = {
  library: { id: library.id, key: library.key, name: library.name, directorySegment },
  archives: archives.map((a) => ({
    id: a.id,
    filename: a.filename,
    sourcePath: a.sourcePath,
    sizeBytes: a.sizeBytes,
    checksumSha256: a.checksumSha256,
    status: a.status,
    filesExtracted: a.filesExtracted,
    filesTotal: a.filesTotal,
    detectedAt: a.detectedAt,
    importedAt: a.importedAt,
  })),
  files: files.map((f) => ({
    id: f.id,
    archiveId: f.archiveId,
    relativePath: f.relativePath,
    name: f.name,
    category: f.category,
    width: f.width,
    height: f.height,
    sizeBytes: f.sizeBytes,
    thumbnailPath: f.thumbnailPath,
  })),
};

writeFileSync(resolve(outFile), JSON.stringify(manifest));
console.log(`Wrote manifest for "${library.name}" (${files.length} files with thumbnails, ${allFiles.length - files.length} skipped without one) to ${outFile}`);
console.log(`Library id: ${library.id}`);
