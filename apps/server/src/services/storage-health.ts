import { statfs } from "node:fs/promises";
import type { FastifyInstance } from "fastify";
import type { StorageHealth } from "@crooked-moon/schema";

export type { StorageHealth };

// The uploads/db/asset-library directories are always on the same volume in
// both dev (siblings under ./data) and production (all under /data) - see
// config.ts - so statfs-ing uploadsDir is an accurate proxy for the volume
// that actually fills up, without needing a separate dataDir field.
// Read fresh on every call (not hoisted to a module-level const) so tests
// can simulate low/critical storage on a real filesystem just by setting
// the env var, without mocking statfs.
function lowThresholdBytes(): number {
  return Number(process.env.STORAGE_LOW_THRESHOLD_MB ?? 300) * 1024 * 1024;
}
function criticalThresholdBytes(): number {
  return Number(process.env.STORAGE_CRITICAL_THRESHOLD_MB ?? 100) * 1024 * 1024;
}

export async function getStorageHealth(fastify: FastifyInstance): Promise<StorageHealth> {
  let stats;
  try {
    stats = await statfs(fastify.config.uploadsDir);
  } catch (err) {
    fastify.log.warn({ event: "storage.check-failed", error: (err as Error).message }, "storage health check failed");
    return { status: "storage-unavailable", availableBytes: null };
  }
  const availableBytes = stats.bavail * stats.bsize;

  if (availableBytes < criticalThresholdBytes()) {
    fastify.log.warn({ event: "storage.critical", availableBytes }, "storage critically low");
    return { status: "critical-storage", availableBytes };
  }
  if (availableBytes < lowThresholdBytes()) {
    fastify.log.warn({ event: "storage.low", availableBytes }, "storage low");
    return { status: "low-storage", availableBytes };
  }
  return { status: "healthy", availableBytes };
}

export class StorageFullError extends Error {
  code = "STORAGE_FULL";
  statusCode = 507;
  constructor(message = "Server storage is temporarily unavailable.") {
    super(message);
    this.name = "StorageFullError";
  }
}

/** Throws StorageFullError if there isn't at least `neededBytes` of headroom beyond the critical threshold. */
export async function assertStorageAvailable(fastify: FastifyInstance, neededBytes = 0): Promise<void> {
  const health = await getStorageHealth(fastify);
  if (health.status === "storage-unavailable") throw new StorageFullError();
  if (health.availableBytes !== null && health.availableBytes - neededBytes < criticalThresholdBytes()) {
    fastify.log.warn(
      { event: "storage.critical", availableBytes: health.availableBytes, neededBytes },
      "STORAGE_CRITICAL: refusing storage-heavy operation",
    );
    throw new StorageFullError();
  }
}

// SQLite error codes that indicate a storage problem rather than a bug in
// the query itself - see better-sqlite3's error.code. Recognized centrally
// so every write path gets the same clean STORAGE_FULL response instead of
// a raw 500 leaking "SqliteError: database or disk is full".
const STORAGE_SQLITE_CODES = new Set(["SQLITE_FULL", "SQLITE_IOERR", "SQLITE_READONLY", "SQLITE_CANTOPEN"]);

export function isStorageSqliteError(err: unknown): err is Error & { code: string } {
  return typeof err === "object" && err !== null && "code" in err && STORAGE_SQLITE_CODES.has((err as { code: string }).code);
}
