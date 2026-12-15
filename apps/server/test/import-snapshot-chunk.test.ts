import { describe, it, expect } from "vitest";
import { access } from "node:fs/promises";
import { join } from "node:path";
import { createTestApp, registerUser } from "./helpers.js";
import type { AssetSnapshotManifest } from "../src/services/asset-import.js";
import type { AssetLibrarySummary } from "@crooked-moon/schema";

// A minimal 1x1 PNG - stands in for a real thumbnail webp. Nothing in the
// chunked-upload path decodes the image (unlike a fresh import, a snapshot
// only ever moves already-generated thumbnail bytes), so any real file
// content works for exercising the write-to-disk path.
const TINY_IMAGE = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=",
  "base64",
);

function buildMultipart(parts: Array<{ name: string; filename?: string; contentType?: string; data: Buffer | string }>) {
  const boundary = "----crookedMoonSnapshotChunkBoundary";
  const pieces: Buffer[] = [];
  for (const part of parts) {
    const dataBuf = typeof part.data === "string" ? Buffer.from(part.data) : part.data;
    const disposition = part.filename
      ? `Content-Disposition: form-data; name="${part.name}"; filename="${part.filename}"\r\n`
      : `Content-Disposition: form-data; name="${part.name}"\r\n`;
    const contentType = part.contentType ? `Content-Type: ${part.contentType}\r\n` : "";
    pieces.push(Buffer.from(`--${boundary}\r\n${disposition}${contentType}\r\n`));
    pieces.push(dataBuf);
    pieces.push(Buffer.from("\r\n"));
  }
  pieces.push(Buffer.from(`--${boundary}--\r\n`));
  return { body: Buffer.concat(pieces), contentType: `multipart/form-data; boundary=${boundary}` };
}

describe("chunked snapshot upload (import-snapshot-chunk)", () => {
  it("applies the manifest on the first chunk and accumulates files written across later chunks", async () => {
    const { app } = await createTestApp({ seedRules: false });
    const { cookie } = await registerUser(app, { email: "gm-snapshot-chunk@example.com" });

    const libraryId = "11111111-1111-1111-1111-111111111111";
    const archiveId = "22222222-2222-2222-2222-222222222222";
    const manifest: AssetSnapshotManifest = {
      library: { id: libraryId, key: "snapshot-chunk-test", name: "Snapshot Chunk Test", directorySegment: "Snapshot-Chunk-Test" },
      archives: [
        {
          id: archiveId,
          filename: "test.zip",
          sourcePath: "/nowhere",
          sizeBytes: 0,
          checksumSha256: null,
          status: "imported",
          filesExtracted: 2,
          filesTotal: 2,
          detectedAt: new Date().toISOString(),
          importedAt: new Date().toISOString(),
        },
      ],
      files: [
        {
          id: "33333333-3333-3333-3333-333333333333",
          archiveId,
          relativePath: "a.png",
          name: "a.png",
          category: "",
          width: 10,
          height: 10,
          sizeBytes: 100,
          thumbnailPath: `.thumbnails/${libraryId}/a.webp`,
        },
        {
          id: "44444444-4444-4444-4444-444444444444",
          archiveId,
          relativePath: "b.png",
          name: "b.png",
          category: "",
          width: 10,
          height: 10,
          sizeBytes: 100,
          thumbnailPath: `.thumbnails/${libraryId}/b.webp`,
        },
      ],
    };

    const chunk1 = buildMultipart([
      { name: "manifest", data: JSON.stringify(manifest) },
      { name: "paths", data: JSON.stringify([`.thumbnails/${libraryId}/a.webp`]) },
      { name: "file", filename: "a.webp", contentType: "image/webp", data: TINY_IMAGE },
    ]);
    const res1 = await app.inject({
      method: "POST",
      url: "/api/asset-libraries/import-snapshot-chunk",
      cookies: cookie,
      headers: { "content-type": chunk1.contentType },
      payload: chunk1.body,
    });
    expect(res1.statusCode).toBe(200);
    expect(res1.json()).toMatchObject({ filesWritten: 1, manifestApplied: true });

    // Second chunk: no manifest field at all - this is the normal shape for
    // every chunk after the first from the real upload script.
    const chunk2 = buildMultipart([
      { name: "paths", data: JSON.stringify([`.thumbnails/${libraryId}/b.webp`]) },
      { name: "file", filename: "b.webp", contentType: "image/webp", data: TINY_IMAGE },
    ]);
    const res2 = await app.inject({
      method: "POST",
      url: "/api/asset-libraries/import-snapshot-chunk",
      cookies: cookie,
      headers: { "content-type": chunk2.contentType },
      payload: chunk2.body,
    });
    expect(res2.statusCode).toBe(200);
    expect(res2.json()).toMatchObject({ filesWritten: 1, manifestApplied: false });

    await expect(access(join(app.config.assetLibraryDir, ".thumbnails", libraryId, "a.webp"))).resolves.toBeUndefined();
    await expect(access(join(app.config.assetLibraryDir, ".thumbnails", libraryId, "b.webp"))).resolves.toBeUndefined();

    const libraries = (await app.inject({ method: "GET", url: "/api/asset-libraries", cookies: cookie })).json() as AssetLibrarySummary[];
    const lib = libraries.find((l) => l.id === libraryId);
    expect(lib).toBeTruthy();
    expect(lib!.indexedAssetCount).toBe(2);
  });

  it("rejects a zip-slip filename instead of writing outside the asset library directory, and requires auth", async () => {
    const { app } = await createTestApp({ seedRules: false });

    const unauthenticated = await app.inject({
      method: "POST",
      url: "/api/asset-libraries/import-snapshot-chunk",
      headers: { "content-type": "multipart/form-data; boundary=x" },
      payload: Buffer.from("--x--\r\n"),
    });
    expect(unauthenticated.statusCode).toBe(401);

    const { cookie } = await registerUser(app, { email: "gm-snapshot-chunk-slip@example.com" });
    const malicious = buildMultipart([
      { name: "paths", data: JSON.stringify(["../../../etc/passwd"]) },
      { name: "file", filename: "passwd", contentType: "image/webp", data: TINY_IMAGE },
    ]);
    const res = await app.inject({
      method: "POST",
      url: "/api/asset-libraries/import-snapshot-chunk",
      cookies: cookie,
      headers: { "content-type": malicious.contentType },
      payload: malicious.body,
    });
    expect(res.statusCode).toBe(200);
    expect(res.json().filesWritten).toBe(0); // rejected, not written anywhere
  });
});
