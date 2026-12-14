// Shared by scripts/backup.ts (the plain CLI) and db-migrate-playtest2.ts
// (which requires a successful backup before touching a populated
// database). Uses better-sqlite3's `.backup()` - the real SQLite Online
// Backup API, not a raw file copy - so it produces a consistent snapshot
// even against a live WAL-mode database without needing to stop writers
// first.
import Database from "better-sqlite3";
import { mkdirSync } from "node:fs";
import { dirname, join, resolve } from "node:path";

export function resolveBackupDir(databasePath: string): string {
  return resolve(process.env.BACKUP_DIR ?? join(dirname(databasePath), "backups"));
}

export function backupFileName(prefix = "crooked-moon"): string {
  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  return `${prefix}-${stamp}.sqlite`;
}

export async function createBackup(databasePath: string, opts: { backupDir?: string; prefix?: string } = {}): Promise<string> {
  const backupDir = opts.backupDir ?? resolveBackupDir(databasePath);
  mkdirSync(backupDir, { recursive: true });
  const destination = join(backupDir, backupFileName(opts.prefix));

  const sqlite = new Database(databasePath, { readonly: true, fileMustExist: true });
  try {
    await sqlite.backup(destination);
  } finally {
    sqlite.close();
  }
  return destination;
}
