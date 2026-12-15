import { describe, it, expect } from "vitest";
import { mkdtempSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { createTestApp, registerUser } from "./helpers.js";
import { registerLocalFolder, runReindexLibrary, requestCancelLibraryJob, sniffFolder } from "../src/services/asset-import.js";
import type { AssetLibrarySummary } from "@crooked-moon/schema";

// A minimal 1x1 PNG - same fixture other asset tests use.
const TINY_PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=",
  "base64",
);

function buildRealFolder(): string {
  const dir = mkdtempSync(join(tmpdir(), "crooked-moon-local-folder-test-"));
  writeFileSync(join(dir, "banner.png"), TINY_PNG);
  mkdirSync(join(dir, "Village"));
  writeFileSync(join(dir, "Village", "well.png"), TINY_PNG);
  return dir;
}

function buildLargeFolder(fileCount: number): string {
  const dir = mkdtempSync(join(tmpdir(), "crooked-moon-local-folder-cancel-test-"));
  for (let i = 0; i < fileCount; i++) writeFileSync(join(dir, `image_${i}.png`), TINY_PNG);
  return dir;
}

describe("add a local folder directly (no zip/archive step)", () => {
  it("registers an already-extracted folder and indexes its images in place, without touching Downloads or requiring a zip", async () => {
    const { app } = await createTestApp({ seedRules: false });
    const { cookie } = await registerUser(app, { email: "gm-add-folder-1@example.com" });
    const dir = buildRealFolder();

    const { libraryId } = await registerLocalFolder(app, "My Extracted Pack", dir);
    await runReindexLibrary(app, libraryId);

    const librariesRes = await app.inject({ method: "GET", url: "/api/asset-libraries", cookies: cookie });
    const libraries = librariesRes.json() as AssetLibrarySummary[];
    const library = libraries.find((l) => l.id === libraryId)!;
    expect(library.name).toBe("My Extracted Pack");
    expect(library.directory).toBe(dir);
    expect(library.indexedAssetCount).toBe(2);

    const assetsPage = await app.inject({ method: "GET", url: `/api/asset-libraries/${libraryId}/assets`, cookies: cookie });
    const names = (assetsPage.json().assets as { name: string; category: string }[]).map((a) => a.name).sort();
    expect(names).toEqual(["banner.png", "well.png"]);
    const wellEntry = (assetsPage.json().assets as { name: string; category: string }[]).find((a) => a.name === "well.png")!;
    expect(wellEntry.category).toBe("Village");
  });

  it("re-adding the same folder reuses the existing library instead of creating a duplicate", async () => {
    const { app } = await createTestApp({ seedRules: false });
    const { cookie } = await registerUser(app, { email: "gm-add-folder-2@example.com" });
    const dir = buildRealFolder();

    const first = await registerLocalFolder(app, "Pack A", dir);
    const second = await registerLocalFolder(app, "Pack A (renamed attempt)", dir);
    expect(second.libraryId).toBe(first.libraryId);

    const librariesRes = await app.inject({ method: "GET", url: "/api/asset-libraries", cookies: cookie });
    const libraries = librariesRes.json() as AssetLibrarySummary[];
    expect(libraries.filter((l) => l.directory === dir)).toHaveLength(1);
  });

  it("rejects a path that isn't a real, readable directory", async () => {
    const { app } = await createTestApp({ seedRules: false });
    await expect(registerLocalFolder(app, "Nope", "/definitely/not/a/real/path/xyz")).rejects.toThrow(/isn't a folder/);
  });

  it("previews a folder (count + size estimate) without indexing anything or touching the database", async () => {
    const { app } = await createTestApp({ seedRules: false });
    const { cookie } = await registerUser(app, { email: "gm-preview-folder@example.com" });
    const dir = buildRealFolder();

    const preview = await app.inject({ method: "POST", url: "/api/asset-libraries/preview-folder", cookies: cookie, payload: { directory: dir } });
    expect(preview.statusCode).toBe(200);
    const body = preview.json();
    expect(body.fileCount).toBe(2);
    expect(body.originalBytes).toBeGreaterThan(0);
    expect(body.estimatedThumbnailBytes).toBeGreaterThan(0);
    expect(body.estimatedThumbnailBytes).toBeLessThan(body.originalBytes);
    expect(typeof body.availableBytes === "number" || body.availableBytes === null).toBe(true);

    // A preview must not have created a library or indexed anything -
    // it's a pure dry run.
    const libraries = (await app.inject({ method: "GET", url: "/api/asset-libraries", cookies: cookie })).json() as AssetLibrarySummary[];
    expect(libraries.filter((l) => l.directory === dir)).toHaveLength(0);
  });

  it("previewing a bad path returns zero rather than erroring", async () => {
    const { app } = await createTestApp({ seedRules: false });
    const { cookie } = await registerUser(app, { email: "gm-preview-bad@example.com" });

    const preview = await app.inject({
      method: "POST",
      url: "/api/asset-libraries/preview-folder",
      cookies: cookie,
      payload: { directory: "/definitely/not/a/real/path/xyz" },
    });
    expect(preview.statusCode).toBe(200);
    expect(preview.json().fileCount).toBe(0);
  });

  it("browses server directories (server-side folder-picker stand-in)", async () => {
    const { app } = await createTestApp({ seedRules: false });
    const { cookie } = await registerUser(app, { email: "gm-browse-dir@example.com" });
    const dir = buildRealFolder();

    const listed = await app.inject({ method: "GET", url: `/api/asset-libraries/browse-directory?path=${encodeURIComponent(dir)}`, cookies: cookie });
    expect(listed.statusCode).toBe(200);
    const body = listed.json();
    expect(body.path).toBe(dir);
    expect(body.entries.map((e: { name: string }) => e.name)).toEqual(["Village"]);
    expect(body.parent).toBeTruthy();

    // A bad/stale path shouldn't error - it should just fall back to
    // somewhere real (the server's home directory) rather than stranding
    // the picker on a dead end.
    const bad = await app.inject({
      method: "GET",
      url: "/api/asset-libraries/browse-directory?path=/definitely/not/a/real/path/xyz",
      cookies: cookie,
    });
    expect(bad.statusCode).toBe(200);
    expect(bad.json().path).not.toBe("/definitely/not/a/real/path/xyz");

    const unauthenticated = await app.inject({ method: "GET", url: "/api/asset-libraries/browse-directory" });
    expect(unauthenticated.statusCode).toBe(401);
  });

  it("cancelling a running reindex stops it early, leaving partial progress that a later reindex resumes", async () => {
    const { app } = await createTestApp({ seedRules: false });
    const { cookie } = await registerUser(app, { email: "gm-cancel-reindex@example.com" });
    const dir = buildLargeFolder(300);

    const { libraryId } = await registerLocalFolder(app, "Cancel Test", dir);

    const reindexPromise = runReindexLibrary(app, libraryId);
    // Give the job a moment to actually start processing files (thumbnail
    // generation is real async I/O, even for a 1x1 PNG) before cancelling -
    // otherwise there's nothing running yet to cancel.
    await new Promise((resolve) => setTimeout(resolve, 5));
    requestCancelLibraryJob(libraryId);
    await reindexPromise;

    const midRun = (await app.inject({ method: "GET", url: "/api/asset-libraries", cookies: cookie })).json() as AssetLibrarySummary[];
    const midCount = midRun.find((l) => l.id === libraryId)!.indexedAssetCount;
    expect(midCount).toBeGreaterThan(0);
    expect(midCount).toBeLessThan(300);

    // A later reindex (no new cancel request) resumes rather than
    // restarting - already-indexed files are skipped via the unique
    // constraint check, only the rest get indexed now.
    await runReindexLibrary(app, libraryId);
    const after = (await app.inject({ method: "GET", url: "/api/asset-libraries", cookies: cookie })).json() as AssetLibrarySummary[];
    expect(after.find((l) => l.id === libraryId)!.indexedAssetCount).toBe(300);
  });

  it("sniffs whether a folder holds archives, already-extracted images, or neither (backs the unified Add Assets entry point)", async () => {
    const archivesDir = mkdtempSync(join(tmpdir(), "crooked-moon-sniff-archives-"));
    writeFileSync(join(archivesDir, "Core_Mapmaking_Pack_Part1.zip"), Buffer.from("not a real zip, just needs to exist"));
    expect((await sniffFolder(archivesDir)).kind).toBe("archives");

    const imagesDir = buildRealFolder(); // banner.png at root + Village/well.png
    const imagesResult = await sniffFolder(imagesDir);
    expect(imagesResult.kind).toBe("images");
    expect(imagesResult.imageCount).toBeGreaterThan(0);

    // Real packs commonly have no images loose at the root - only inside
    // category subfolders - so this must still detect "images" from one
    // level down, not just the root itself.
    const nestedOnlyDir = mkdtempSync(join(tmpdir(), "crooked-moon-sniff-nested-"));
    mkdirSync(join(nestedOnlyDir, "Category"));
    writeFileSync(join(nestedOnlyDir, "Category", "img.png"), TINY_PNG);
    expect((await sniffFolder(nestedOnlyDir)).kind).toBe("images");

    const emptyDir = mkdtempSync(join(tmpdir(), "crooked-moon-sniff-empty-"));
    expect((await sniffFolder(emptyDir)).kind).toBe("empty");

    expect((await sniffFolder("/definitely/not/a/real/path/xyz")).kind).toBe("empty");
  });

  it("the sniff-folder route requires auth and validates its input", async () => {
    const dir = buildRealFolder();
    const { app } = await createTestApp({ seedRules: false });

    const unauthenticated = await app.inject({ method: "POST", url: "/api/asset-libraries/sniff-folder", payload: { directory: dir } });
    expect(unauthenticated.statusCode).toBe(401);

    const { cookie } = await registerUser(app, { email: "gm-sniff-route@example.com" });
    const missingFields = await app.inject({ method: "POST", url: "/api/asset-libraries/sniff-folder", cookies: cookie, payload: {} });
    expect(missingFields.statusCode).toBe(400);
    const ok = await app.inject({ method: "POST", url: "/api/asset-libraries/sniff-folder", cookies: cookie, payload: { directory: dir } });
    expect(ok.statusCode).toBe(200);
    expect(ok.json().kind).toBe("images");
  });

  it("the cancel route requires auth and accepts a request even with nothing running", async () => {
    const { app } = await createTestApp({ seedRules: false });
    const dir = buildRealFolder();
    const { libraryId } = await registerLocalFolder(app, "Cancel Route Test", dir);

    const unauthenticated = await app.inject({ method: "POST", url: `/api/asset-libraries/${libraryId}/cancel` });
    expect(unauthenticated.statusCode).toBe(401);

    const { cookie } = await registerUser(app, { email: "gm-cancel-route@example.com" });
    const ok = await app.inject({ method: "POST", url: `/api/asset-libraries/${libraryId}/cancel`, cookies: cookie });
    expect(ok.statusCode).toBe(202);
  });

  it("the HTTP route requires auth and validates its input", async () => {
    const { app } = await createTestApp({ seedRules: false });
    const dir = buildRealFolder();

    const unauthenticated = await app.inject({ method: "POST", url: "/api/asset-libraries/add-folder", payload: { name: "X", directory: dir } });
    expect(unauthenticated.statusCode).toBe(401);

    const { cookie } = await registerUser(app, { email: "gm-add-folder@example.com" });
    const missingFields = await app.inject({ method: "POST", url: "/api/asset-libraries/add-folder", cookies: cookie, payload: { name: "X" } });
    expect(missingFields.statusCode).toBe(400);

    const badPath = await app.inject({
      method: "POST",
      url: "/api/asset-libraries/add-folder",
      cookies: cookie,
      payload: { name: "X", directory: "/definitely/not/a/real/path/xyz" },
    });
    expect(badPath.statusCode).toBe(400);

    const ok = await app.inject({ method: "POST", url: "/api/asset-libraries/add-folder", cookies: cookie, payload: { name: "Real Folder", directory: dir } });
    expect(ok.statusCode).toBe(202);
    expect(ok.json().libraryId).toBeTruthy();
  });

  it("surfaces recently-added and random assets for the drawer's 'new' strip and 'surprise me' button", async () => {
    const { app } = await createTestApp({ seedRules: false });
    const { cookie } = await registerUser(app, { email: "gm-recent-random@example.com" });
    const dir = buildRealFolder();

    const { libraryId } = await registerLocalFolder(app, "Recent/Random Test", dir);
    await runReindexLibrary(app, libraryId);

    const recent = await app.inject({ method: "GET", url: `/api/asset-libraries/${libraryId}/assets/recent`, cookies: cookie });
    expect(recent.statusCode).toBe(200);
    const recentFiles = recent.json() as { name: string }[];
    expect(recentFiles.map((f) => f.name).sort()).toEqual(["banner.png", "well.png"]);

    const random = await app.inject({ method: "GET", url: `/api/asset-libraries/${libraryId}/assets/random`, cookies: cookie });
    expect(random.statusCode).toBe(200);
    expect(["banner.png", "well.png"]).toContain(random.json().name);

    // Scoped to a category with no matches - should 404, not return
    // something from outside that scope.
    const emptyScope = await app.inject({
      method: "GET",
      url: `/api/asset-libraries/${libraryId}/assets/random?category=NoSuchCategory`,
      cookies: cookie,
    });
    expect(emptyScope.statusCode).toBe(404);

    // Scoped to the real "Village" category - only well.png lives there.
    const scoped = await app.inject({ method: "GET", url: `/api/asset-libraries/${libraryId}/assets/random?category=Village`, cookies: cookie });
    expect(scoped.statusCode).toBe(200);
    expect(scoped.json().name).toBe("well.png");

    const unauthenticated = await app.inject({ method: "GET", url: `/api/asset-libraries/${libraryId}/assets/recent` });
    expect(unauthenticated.statusCode).toBe(401);
  });
});
