// A simple file-based lock so two migration runs (an operator re-running
// the command while an earlier one is still in flight, or a deploy
// pipeline retriggering) can't execute concurrently against the same
// database. Not a distributed lock - this is a single-operator CLI tool,
// not a service - just enough to catch the realistic accident.
import { existsSync, readFileSync, unlinkSync, writeFileSync } from "node:fs";
import { hostname } from "node:os";

interface LockInfo {
  pid: number;
  hostname: string;
  startedAt: string;
}

function isProcessAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

// Throws if a live lock is already held. A lock file whose pid is no
// longer running is treated as stale (a previous run crashed without
// cleaning up) and is safely replaced, with a warning.
export function acquireLock(lockPath: string): void {
  if (existsSync(lockPath)) {
    const existing = JSON.parse(readFileSync(lockPath, "utf-8")) as LockInfo;
    if (existing.hostname === hostname() && isProcessAlive(existing.pid)) {
      throw new Error(
        `A migration is already in progress (pid ${existing.pid} on ${existing.hostname}, started ${existing.startedAt}). ` +
          `Refusing to run concurrently. If that process is actually dead, remove ${lockPath} and retry.`,
      );
    }
    console.warn(`Found a stale lock file from pid ${existing.pid} (${existing.hostname}, started ${existing.startedAt}) - replacing it.`);
  }
  const info: LockInfo = { pid: process.pid, hostname: hostname(), startedAt: new Date().toISOString() };
  writeFileSync(lockPath, JSON.stringify(info, null, 2));
}

export function releaseLock(lockPath: string): void {
  if (existsSync(lockPath)) unlinkSync(lockPath);
}
