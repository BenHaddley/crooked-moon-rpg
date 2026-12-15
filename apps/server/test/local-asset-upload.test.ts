import { describe, it, expect } from "vitest";
import { access } from "node:fs/promises";
import { join } from "node:path";
import { createTestApp, registerUser } from "./helpers.js";
import type { AssetLibrarySummary } from "@crooked-moon/schema";

// A minimal 1x1 PNG, so the test exercises a real image byte stream rather
// than an arbitrary buffer with a spoofed content-type - same fixture
// map-upload.test.ts already uses.
const TINY_PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=",
  "base64",
);

function buildMultipart(fields: { filename: string; contentType: string; data: Buffer }) {
  const boundary = "----crookedMoonTestBoundary";
  const preamble = Buffer.from(
    `--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="${fields.filename}"\r\nContent-Type: ${fields.contentType}\r\n\r\n`,
  );
  const epilogue = Buffer.from(`\r\n--${boundary}--\r\n`);
  return {
    body: Buffer.concat([preamble, fields.data, epilogue]),
    contentType: `multipart/form-data; boundary=${boundary}`,
  };
}

describe("local asset upload (My Computer source)", () => {
  it("uploads a local file, thumbnails it under a 'My Computer' library, and makes it placeable on a scene", async () => {
    const { app } = await createTestApp({ seedRules: false });
    const { cookie } = await registerUser(app, { email: "gm-local-asset@example.com" });

    const { body, contentType } = buildMultipart({ filename: "my-prop.png", contentType: "image/png", data: TINY_PNG });
    const upload = await app.inject({
      method: "POST",
      url: "/api/asset-libraries/local-upload",
      cookies: cookie,
      headers: { "content-type": contentType },
      payload: body,
    });
    expect(upload.statusCode).toBe(200);
    const { assetFileId } = upload.json();
    expect(assetFileId).toBeTruthy();

    const libraries = (await app.inject({ method: "GET", url: "/api/asset-libraries", cookies: cookie })).json() as AssetLibrarySummary[];
    const localLibrary = libraries.find((l) => l.name === "My Computer");
    expect(localLibrary).toBeTruthy();
    expect(localLibrary!.indexedAssetCount).toBe(1);

    const assetsPage = await app.inject({ method: "GET", url: `/api/asset-libraries/${localLibrary!.id}/assets`, cookies: cookie });
    const asset = assetsPage.json().assets[0];
    expect(asset.name).toBe("my-prop.png");
    expect(asset.category).toBe("My Computer");
    expect(asset.thumbnailPath).toBeTruthy();

    const thumb = await app.inject({ method: "GET", url: `/asset-library/${asset.thumbnailPath}` });
    expect(thumb.statusCode).toBe(200);
    expect(thumb.headers["content-type"]).toBe("image/webp");

    // Full round trip - the uploaded file's assetFileId works exactly like
    // a bulk-imported catalog item's would for actually placing something.
    const campaign = await app.inject({ method: "POST", url: "/api/campaigns", cookies: cookie, payload: { name: "Local Upload Test" } });
    const scene = await app.inject({ method: "POST", url: `/api/campaigns/${campaign.json().id}/scenes`, cookies: cookie, payload: { name: "Scene" } });
    const placed = await app.inject({
      method: "POST",
      url: `/api/scenes/${scene.json().id}/map-assets`,
      cookies: cookie,
      payload: { assetFileId, x: 5, y: 5 },
    });
    expect(placed.statusCode).toBe(201);
    expect(placed.json().assetFileId).toBe(assetFileId);
    expect(placed.json()).toMatchObject({ scaleX: 1, scaleY: 1, rotation: 0, locked: false, layer: "objects", zIndex: 0 });

    const transformed = await app.inject({
      method: "PATCH",
      url: `/api/scenes/map-assets/${placed.json().id}`,
      cookies: cookie,
      payload: { x: 6.25, y: 4.5, scaleX: 2, scaleY: 0.75, rotation: Math.PI / 4, flipH: true, layer: "overhead", zIndex: 12 },
    });
    expect(transformed.statusCode).toBe(200);
    expect(transformed.json()).toMatchObject({ x: 6.25, y: 4.5, scaleX: 2, scaleY: 0.75, flipH: true, layer: "overhead", zIndex: 12 });

    const locked = await app.inject({ method: "PATCH", url: `/api/scenes/map-assets/${placed.json().id}`, cookies: cookie, payload: { locked: true } });
    expect(locked.statusCode).toBe(200);
    expect((await app.inject({ method: "PATCH", url: `/api/scenes/map-assets/${placed.json().id}`, cookies: cookie, payload: { x: 9 } })).statusCode).toBe(409);
    expect((await app.inject({ method: "DELETE", url: `/api/scenes/map-assets/${placed.json().id}`, cookies: cookie })).statusCode).toBe(409);
    expect((await app.inject({ method: "PATCH", url: `/api/scenes/map-assets/${placed.json().id}`, cookies: cookie, payload: { locked: false } })).statusCode).toBe(200);
  });

  it("dedupes identical content uploaded under a different filename - never stores or thumbnails it twice", async () => {
    const { app } = await createTestApp({ seedRules: false });
    const { cookie } = await registerUser(app, { email: "gm-local-dedupe@example.com" });

    const first = buildMultipart({ filename: "a.png", contentType: "image/png", data: TINY_PNG });
    const firstUpload = await app.inject({
      method: "POST",
      url: "/api/asset-libraries/local-upload",
      cookies: cookie,
      headers: { "content-type": first.contentType },
      payload: first.body,
    });
    expect(firstUpload.statusCode).toBe(200);

    const second = buildMultipart({ filename: "b.png", contentType: "image/png", data: TINY_PNG });
    const secondUpload = await app.inject({
      method: "POST",
      url: "/api/asset-libraries/local-upload",
      cookies: cookie,
      headers: { "content-type": second.contentType },
      payload: second.body,
    });
    expect(secondUpload.statusCode).toBe(200);
    expect(secondUpload.json().assetFileId).toBe(firstUpload.json().assetFileId);

    const libraries = (await app.inject({ method: "GET", url: "/api/asset-libraries", cookies: cookie })).json() as AssetLibrarySummary[];
    const localLibrary = libraries.find((l) => l.name === "My Computer");
    expect(localLibrary!.indexedAssetCount).toBe(1);
  });

  it("rejects a non-image upload", async () => {
    const { app } = await createTestApp({ seedRules: false });
    const { cookie } = await registerUser(app, { email: "gm-local-reject@example.com" });

    const { body, contentType } = buildMultipart({ filename: "notes.txt", contentType: "text/plain", data: Buffer.from("hello") });
    const upload = await app.inject({
      method: "POST",
      url: "/api/asset-libraries/local-upload",
      cookies: cookie,
      headers: { "content-type": contentType },
      payload: body,
    });
    expect(upload.statusCode).toBe(400);
  });

  it("deleting a library removes its thumbnail files from disk, not just the database rows", async () => {
    const { app } = await createTestApp({ seedRules: false });
    const { cookie } = await registerUser(app, { email: "gm-local-delete@example.com" });

    const { body, contentType } = buildMultipart({ filename: "prop.png", contentType: "image/png", data: TINY_PNG });
    const upload = await app.inject({
      method: "POST",
      url: "/api/asset-libraries/local-upload",
      cookies: cookie,
      headers: { "content-type": contentType },
      payload: body,
    });

    const libraries = (await app.inject({ method: "GET", url: "/api/asset-libraries", cookies: cookie })).json() as AssetLibrarySummary[];
    const localLibrary = libraries.find((l) => l.name === "My Computer")!;
    const assetsPage = await app.inject({ method: "GET", url: `/api/asset-libraries/${localLibrary.id}/assets`, cookies: cookie });
    const thumbnailPath = assetsPage.json().assets[0].thumbnailPath as string;
    const absoluteThumbnailPath = join(app.config.assetLibraryDir, thumbnailPath);

    // Confirm the file genuinely exists before deleting - otherwise the
    // "it's gone after delete" assertion below would be trivially true.
    await expect(access(absoluteThumbnailPath)).resolves.toBeUndefined();

    const del = await app.inject({ method: "DELETE", url: `/api/asset-libraries/${localLibrary.id}`, cookies: cookie });
    expect(del.statusCode).toBe(204);

    await expect(access(absoluteThumbnailPath)).rejects.toThrow();

    const librariesAfter = (await app.inject({ method: "GET", url: "/api/asset-libraries", cookies: cookie })).json() as AssetLibrarySummary[];
    expect(librariesAfter.find((l) => l.id === localLibrary.id)).toBeUndefined();

    // Re-uploading the same content after deletion must work cleanly (not
    // collide with a leftover row referencing files that no longer exist).
    const reupload = await app.inject({
      method: "POST",
      url: "/api/asset-libraries/local-upload",
      cookies: cookie,
      headers: { "content-type": contentType },
      payload: body,
    });
    expect(reupload.statusCode).toBe(200);
    expect(reupload.json().assetFileId).not.toBe(upload.json().assetFileId);
  });
});
