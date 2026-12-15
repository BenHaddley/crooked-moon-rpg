import { afterEach, describe, expect, it } from "vitest";
import { createTestApp, registerUser } from "./helpers.js";
import { getStorageHealth, assertStorageAvailable, isStorageSqliteError, StorageFullError } from "../src/services/storage-health.js";

// Simulated by pointing the thresholds at the real (large, healthy) test
// filesystem's actual free space rather than mocking statfs - a threshold
// set far above whatever's really free deterministically reproduces
// "critical-storage" without needing to actually fill a disk.
afterEach(() => {
  delete process.env.STORAGE_LOW_THRESHOLD_MB;
  delete process.env.STORAGE_CRITICAL_THRESHOLD_MB;
});

describe("isStorageSqliteError", () => {
  it("recognizes SQLITE_FULL/IOERR/READONLY/CANTOPEN, not arbitrary errors", () => {
    expect(isStorageSqliteError(Object.assign(new Error("full"), { code: "SQLITE_FULL" }))).toBe(true);
    expect(isStorageSqliteError(Object.assign(new Error("ro"), { code: "SQLITE_READONLY" }))).toBe(true);
    expect(isStorageSqliteError(Object.assign(new Error("constraint"), { code: "SQLITE_CONSTRAINT" }))).toBe(false);
    expect(isStorageSqliteError(new Error("plain error, no code"))).toBe(false);
    expect(isStorageSqliteError(null)).toBe(false);
  });
});

describe("storage health", () => {
  it("reports healthy when free space comfortably clears both thresholds", async () => {
    const { app } = await createTestApp({ seedRules: false });
    const health = await getStorageHealth(app);
    expect(health.status).toBe("healthy");
    expect(health.availableBytes).toBeGreaterThan(0);
  });

  it("reports low-storage and critical-storage as thresholds are raised past real free space", async () => {
    const { app } = await createTestApp({ seedRules: false });

    process.env.STORAGE_LOW_THRESHOLD_MB = String(Number.MAX_SAFE_INTEGER / 1024 / 1024);
    const low = await getStorageHealth(app);
    expect(low.status).toBe("low-storage");

    process.env.STORAGE_CRITICAL_THRESHOLD_MB = String(Number.MAX_SAFE_INTEGER / 1024 / 1024);
    const critical = await getStorageHealth(app);
    expect(critical.status).toBe("critical-storage");
  });

  it("assertStorageAvailable throws StorageFullError once critical, passes when healthy", async () => {
    const { app } = await createTestApp({ seedRules: false });
    await expect(assertStorageAvailable(app)).resolves.toBeUndefined();

    process.env.STORAGE_CRITICAL_THRESHOLD_MB = String(Number.MAX_SAFE_INTEGER / 1024 / 1024);
    await expect(assertStorageAvailable(app)).rejects.toBeInstanceOf(StorageFullError);
  });

  it("map upload returns a structured 507 STORAGE_FULL instead of a generic 500 when critically low", async () => {
    const { app } = await createTestApp({ seedRules: false });
    const { cookie } = await registerUser(app);
    const campaign = await app.inject({ method: "POST", url: "/api/campaigns", cookies: cookie, payload: { name: "Storage Test" } });
    const scene = await app.inject({
      method: "POST",
      url: `/api/campaigns/${campaign.json().id}/scenes`,
      cookies: cookie,
      payload: { name: "Scene" },
    });

    process.env.STORAGE_CRITICAL_THRESHOLD_MB = String(Number.MAX_SAFE_INTEGER / 1024 / 1024);
    const boundary = "----storageTestBoundary";
    const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=", "base64");
    const body = Buffer.concat([
      Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="map.png"\r\nContent-Type: image/png\r\n\r\n`),
      png,
      Buffer.from(`\r\n--${boundary}--\r\n`),
    ]);
    const upload = await app.inject({
      method: "POST",
      url: `/api/scenes/${scene.json().id}/map`,
      cookies: cookie,
      headers: { "content-type": `multipart/form-data; boundary=${boundary}` },
      payload: body,
    });
    expect(upload.statusCode).toBe(507);
    expect(upload.json()).toEqual({ code: "STORAGE_FULL", message: expect.any(String) });

    // GET requests should still work even while storage-heavy writes are
    // refused - a full disk shouldn't take down the whole app.
    const stillReadable = await app.inject({ method: "GET", url: `/api/scenes/${scene.json().id}`, cookies: cookie });
    expect(stillReadable.statusCode).toBe(200);
  });
});
