import { readFileSync, readdirSync, statSync, mkdtempSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, resolve, join } from "node:path";
import { tmpdir } from "node:os";
import { migrate } from "drizzle-orm/better-sqlite3/migrator";
import { CompendiumEntrySchema } from "@crooked-moon/schema";
import { createDb, type Db } from "../src/db/client.js";
import { compendiumEntries } from "../src/db/schema.js";
import { buildApp } from "../src/app.js";

const __dirname = dirname(fileURLToPath(import.meta.url));
const rulesDir = resolve(__dirname, "../../../rules/legacy");

export async function createTestApp() {
  const db = createDb(":memory:");
  migrate(db, { migrationsFolder: "./drizzle" });
  const uploadsDir = mkdtempSync(join(tmpdir(), "crooked-moon-test-uploads-"));
  const assetLibraryDir = mkdtempSync(join(tmpdir(), "crooked-moon-test-asset-library-"));
  const downloadsDir = mkdtempSync(join(tmpdir(), "crooked-moon-test-downloads-"));
  const app = await buildApp(db, { sessionSecret: "test-secret", uploadsDir, assetLibraryDir, downloadsDir });
  return { app, db };
}

// Loads the real rules/legacy/*.json compendium data into a test DB, so
// tests exercise the actual transcribed content (Akkedis, Fighter, the 57
// backgrounds) rather than a hand-typed duplicate that could drift from it.
function findJsonFiles(dir: string): string[] {
  const files: string[] = [];
  for (const entry of readdirSync(dir)) {
    const fullPath = join(dir, entry);
    if (statSync(fullPath).isDirectory()) files.push(...findJsonFiles(fullPath));
    else if (entry.endsWith(".json")) files.push(fullPath);
  }
  return files;
}

export function seedCompendiumFromRulesDir(db: Db) {
  for (const file of findJsonFiles(rulesDir)) {
    const raw = JSON.parse(readFileSync(file, "utf-8"));
    const items = Array.isArray(raw) ? raw : [raw];
    for (const item of items) {
      const entry = CompendiumEntrySchema.parse(item);
      db.insert(compendiumEntries).values(entry).run();
    }
  }
}

export async function registerUser(
  app: Awaited<ReturnType<typeof createTestApp>>["app"],
  overrides: Partial<{ email: string; password: string; displayName: string }> = {},
) {
  const response = await app.inject({
    method: "POST",
    url: "/api/auth/register",
    payload: {
      email: overrides.email ?? "player@example.com",
      password: overrides.password ?? "correct horse battery staple",
      displayName: overrides.displayName ?? "Player One",
    },
  });
  const sessionCookie = response.cookies.find((c) => c.name === "crooked_moon_session");
  if (!sessionCookie) throw new Error("register did not set a session cookie");
  return {
    user: response.json(),
    cookie: { crooked_moon_session: sessionCookie.value },
  };
}
