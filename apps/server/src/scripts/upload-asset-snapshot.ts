// Uploads a manifest.json (see export-asset-snapshot.ts) plus its
// library's generated thumbnails to a target server, split into bounded
// chunks instead of one giant multi-GB request - see
// routes/asset-libraries.ts's import-snapshot-chunk route for the
// receiving side. A dropped connection or a failed chunk only costs a
// retry of that one chunk (tens of MB), never the whole upload; this
// script itself retries a failed chunk a few times before giving up.
//
// Usage: tsx src/scripts/upload-asset-snapshot.ts <manifest.json> <local-asset-library-dir> <server-url> <session-cookie>
import { readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import type { AssetSnapshotManifest } from "../services/asset-import.js";

const [, , manifestPath, localAssetLibraryDir, serverUrl, sessionCookie] = process.argv;
if (!manifestPath || !localAssetLibraryDir || !serverUrl || !sessionCookie) {
  console.error("Usage: tsx src/scripts/upload-asset-snapshot.ts <manifest.json> <local-asset-library-dir> <server-url> <session-cookie>");
  console.error('  <session-cookie> is the raw "crooked_moon_session=..." cookie value from a logged-in browser session.');
  process.exit(1);
}

const manifest: AssetSnapshotManifest = JSON.parse(readFileSync(manifestPath, "utf-8"));

// Well under the route's own per-request limits (25MB/file, 1000
// files/request) - this is what actually bounds a single request's real
// size, so a retry only ever has to redo a small amount of work.
const CHUNK_TARGET_BYTES = 150 * 1024 * 1024;
const MAX_RETRIES_PER_CHUNK = 3;

interface FileWithThumb {
  thumbnailPath: string;
  sizeOnDisk: number;
}

const filesWithThumbs: FileWithThumb[] = [];
for (const file of manifest.files) {
  if (!file.thumbnailPath) continue;
  const abs = join(localAssetLibraryDir, file.thumbnailPath);
  try {
    filesWithThumbs.push({ thumbnailPath: file.thumbnailPath, sizeOnDisk: statSync(abs).size });
  } catch {
    console.warn(`Skipping ${file.thumbnailPath} - not found on disk at ${abs}`);
  }
}

const chunks: FileWithThumb[][] = [];
let current: FileWithThumb[] = [];
let currentBytes = 0;
for (const file of filesWithThumbs) {
  if (current.length > 0 && currentBytes + file.sizeOnDisk > CHUNK_TARGET_BYTES) {
    chunks.push(current);
    current = [];
    currentBytes = 0;
  }
  current.push(file);
  currentBytes += file.sizeOnDisk;
}
if (current.length > 0) chunks.push(current);

console.log(`${filesWithThumbs.length} thumbnails, ${chunks.length} chunk(s), manifest applied on chunk 1.`);

async function uploadChunk(chunkIndex: number, files: FileWithThumb[], includeManifest: boolean): Promise<void> {
  for (let attempt = 1; attempt <= MAX_RETRIES_PER_CHUNK; attempt++) {
    const form = new FormData();
    if (includeManifest) form.set("manifest", JSON.stringify(manifest));
    // Destination paths travel as their own field, not multipart's
    // "filename" attribute - that gets reduced to a bare basename by the
    // receiving server's parser, directory components don't survive it.
    // Sent before the file parts it describes so the two can be matched up
    // positionally in wire order on the receiving end.
    form.set("paths", JSON.stringify(files.map((f) => f.thumbnailPath)));
    for (const file of files) {
      const abs = join(localAssetLibraryDir, file.thumbnailPath);
      form.append("file", new Blob([new Uint8Array(readFileSync(abs))]), file.thumbnailPath);
    }

    const response = await fetch(`${serverUrl}/api/asset-libraries/import-snapshot-chunk`, {
      method: "POST",
      headers: { Cookie: `crooked_moon_session=${sessionCookie}` },
      body: form,
    });

    if (response.ok) {
      const body = await response.json();
      console.log(`Chunk ${chunkIndex + 1}/${chunks.length}: ${body.filesWritten} file(s) written${body.manifestApplied ? " (manifest applied)" : ""}`);
      return;
    }

    const text = await response.text().catch(() => "");
    console.warn(`Chunk ${chunkIndex + 1}/${chunks.length} attempt ${attempt} failed: ${response.status} ${text}`);
    if (attempt === MAX_RETRIES_PER_CHUNK) throw new Error(`Chunk ${chunkIndex + 1} failed after ${MAX_RETRIES_PER_CHUNK} attempts`);
  }
}

for (let i = 0; i < chunks.length; i++) {
  await uploadChunk(i, chunks[i], i === 0);
}

console.log("Done.");
