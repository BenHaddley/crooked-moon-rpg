import { randomUUID } from "node:crypto";
import { afterEach, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { createTestApp } from "./helpers.js";
import { assetArchives, assetLibraries } from "../src/db/schema.js";
import { runImportReadyArchives } from "../src/services/asset-import.js";

// The FA (Forgotten Adventures) pack is large enough that blindly
// extracting it can fill a small volume - this is exactly what happened in
// production. Verified here by simulating "critical storage" via the same
// threshold env var storage-health.test.ts uses, rather than actually
// filling a disk.
afterEach(() => {
  delete process.env.STORAGE_CRITICAL_THRESHOLD_MB;
});

describe("FA import storage guard", () => {
  it("refuses to extract an archive when storage is critically low, without touching it", async () => {
    const { app, db } = await createTestApp({ seedRules: false });

    const libraryId = randomUUID();
    await db.insert(assetLibraries).values({
      id: libraryId,
      key: "test-library",
      name: "Test Library",
      directory: "/nonexistent/should-never-be-read",
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    });
    const archiveId = randomUUID();
    await db.insert(assetArchives).values({
      id: archiveId,
      libraryId,
      filename: "big-archive.zip",
      sourcePath: "/nonexistent/should-never-be-opened.zip",
      sizeBytes: 4_000_000_000,
      checksumSha256: null,
      status: "ready",
      errorMessage: null,
      filesExtracted: 0,
      filesTotal: 100,
      detectedAt: new Date().toISOString(),
      importedAt: null,
      updatedAt: new Date().toISOString(),
    });

    process.env.STORAGE_CRITICAL_THRESHOLD_MB = String(Number.MAX_SAFE_INTEGER / 1024 / 1024);
    await runImportReadyArchives(app, [archiveId]);

    const [archive] = await db.select().from(assetArchives).where(eq(assetArchives.id, archiveId));
    expect(archive.status).toBe("error");
    expect(archive.errorMessage).toMatch(/disk space/i);
    expect(archive.filesExtracted).toBe(0);
  });

  it("does not block on storage when space is healthy (fails for the real reason instead)", async () => {
    const { app, db } = await createTestApp({ seedRules: false });
    const libraryId = randomUUID();
    await db.insert(assetLibraries).values({
      id: libraryId,
      key: "test-library-2",
      name: "Test Library 2",
      directory: "/nonexistent/should-never-be-read",
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    });
    // No STORAGE_CRITICAL_THRESHOLD_MB override this time - storage is
    // healthy, so this should get past the guard and fail for its actual
    // reason (a source zip that doesn't exist), not a storage message.
    const archiveId = randomUUID();
    await db.insert(assetArchives).values({
      id: archiveId,
      libraryId,
      filename: "missing.zip",
      sourcePath: "/nonexistent/should-never-be-opened.zip",
      sizeBytes: 1000,
      checksumSha256: null,
      status: "ready",
      errorMessage: null,
      filesExtracted: 0,
      filesTotal: 0,
      detectedAt: new Date().toISOString(),
      importedAt: null,
      updatedAt: new Date().toISOString(),
    });

    await runImportReadyArchives(app, [archiveId]);

    const [archive] = await db.select().from(assetArchives).where(eq(assetArchives.id, archiveId));
    expect(archive.status).toBe("error");
    expect(archive.errorMessage).not.toMatch(/disk space/i);
  });
});
