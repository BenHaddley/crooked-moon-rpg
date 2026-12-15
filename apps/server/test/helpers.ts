import { mkdtempSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, resolve, join } from "node:path";
import { tmpdir } from "node:os";
import { migrate } from "drizzle-orm/better-sqlite3/migrator";
import type { CompendiumEntry } from "@crooked-moon/schema";
import { createDb, type Db } from "../src/db/client.js";
import { compendiumEntries } from "../src/db/schema.js";
import { buildApp } from "../src/app.js";
import { applyItemIcons, loadRulesDirectory } from "../src/scripts/lib/rules-files.js";

const __dirname = dirname(fileURLToPath(import.meta.url));
const rulesDir = resolve(__dirname, "../../../rules");

// The real rules/ compendium (SRD 5.2 + The Crooked Moon), parsed once per
// test file and loaded into every test database.
let rulesCache: CompendiumEntry[] | null = null;
export function rulesEntries(): CompendiumEntry[] {
  if (!rulesCache) {
    rulesCache = loadRulesDirectory(rulesDir).entries;
    applyItemIcons(rulesCache, resolve(__dirname, "../../web/src/data/item-assets.json"));
  }
  return rulesCache;
}

export function seedCompendiumFromRulesDir(db: Db) {
  db.transaction((tx) => {
    for (const entry of rulesEntries()) tx.insert(compendiumEntries).values(entry).run();
  });
}

export async function createTestApp(opts: { seedRules?: boolean } = {}) {
  const db = createDb(":memory:");
  migrate(db, { migrationsFolder: "./drizzle" });
  if (opts.seedRules !== false) seedCompendiumFromRulesDir(db);
  const uploadsDir = mkdtempSync(join(tmpdir(), "crooked-moon-test-uploads-"));
  const assetLibraryDir = mkdtempSync(join(tmpdir(), "crooked-moon-test-asset-library-"));
  const downloadsDir = mkdtempSync(join(tmpdir(), "crooked-moon-test-downloads-"));
  const app = await buildApp(db, { sessionSecret: "test-secret", uploadsDir, assetLibraryDir, downloadsDir });
  return { app, db };
}

// A valid level 1 character: a dwarf Fighter with the Soldier background,
// standard array, +2 Str / +1 Con.
export function validCharacterPayload(overrides: Record<string, unknown> = {}) {
  return {
    name: "Brannoc",
    speciesId: "dwarf",
    backgroundId: "soldier",
    classId: "fighter",
    abilityMethod: "standard-array",
    abilities: { strength: 15, dexterity: 13, constitution: 14, intelligence: 8, wisdom: 12, charisma: 10 },
    abilityIncreases: { strength: 2, constitution: 1 },
    skillProficiencies: ["perception", "survival"],
    languages: ["Dwarvish", "Giant"],
    toolProficiencies: ["Gaming Set (dice)"],
    classEquipment: "A",
    backgroundEquipment: "B",
    ...overrides,
  };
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
