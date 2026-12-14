import Database from "better-sqlite3";
import { drizzle } from "drizzle-orm/better-sqlite3";
import * as schema from "./schema.js";
import { adoptLegacyDatabaseFile } from "./legacy-path.js";

export function createDb(databasePath: string) {
  adoptLegacyDatabaseFile(databasePath);
  const sqlite = new Database(databasePath);
  sqlite.pragma("journal_mode = WAL");
  sqlite.pragma("foreign_keys = ON");
  sqlite.pragma("busy_timeout = 5000");
  sqlite.pragma("synchronous = NORMAL");
  return drizzle(sqlite, { schema });
}

export type Db = ReturnType<typeof createDb>;

export function closeDb(db: Db) {
  db.$client.close();
}
