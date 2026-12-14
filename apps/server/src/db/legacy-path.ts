import { existsSync, renameSync } from "node:fs";
import { basename, dirname, join } from "node:path";

// The project was renamed from "Crows RPG" to "Crooked Moon", and with it the
// default database filename (crows.sqlite -> crooked-moon.sqlite). Existing
// installs - local dev databases and the production volume - still hold the
// old file. Without this, the first boot after the rename would silently
// create a fresh, empty crooked-moon.sqlite beside the real data.
//
// Only acts when the requested file is the new default name, it doesn't exist
// yet, and the old one does: an explicit DATABASE_PATH pointing anywhere else
// is left alone, and once adopted this is a no-op. The SQLite sidecars are
// moved before the main file so an interrupted run is simply retried on the
// next call (the main file is the trigger).
const NEW_NAME = "crooked-moon.sqlite";
const LEGACY_NAME = "crows.sqlite";

// The pre-rename file this path would adopt, or null if there's nothing to do.
export function legacyDatabaseFile(databasePath: string): string | null {
  if (databasePath === ":memory:" || basename(databasePath) !== NEW_NAME) return null;
  const legacyPath = join(dirname(databasePath), LEGACY_NAME);
  return !existsSync(databasePath) && existsSync(legacyPath) ? legacyPath : null;
}

export function adoptLegacyDatabaseFile(databasePath: string): boolean {
  const legacyPath = legacyDatabaseFile(databasePath);
  if (!legacyPath) return false;
  for (const suffix of ["-wal", "-shm"]) {
    if (existsSync(legacyPath + suffix) && !existsSync(databasePath + suffix)) {
      renameSync(legacyPath + suffix, databasePath + suffix);
    }
  }
  renameSync(legacyPath, databasePath);
  console.log(`Renamed legacy database ${legacyPath} -> ${databasePath}`);
  return true;
}
