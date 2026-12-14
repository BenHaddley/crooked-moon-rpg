import { describe, it, expect } from "vitest";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createTestApp } from "./helpers.js";
import { loadPlaytest2Entries, seedPlaytest2Entries, deleteRetiredCompendiumEntries } from "../src/scripts/lib/seed-playtest2-core.js";
import { compendiumEntries } from "../src/db/schema.js";

const __dirname = dirname(fileURLToPath(import.meta.url));
const rulesDir = resolve(__dirname, "../../../rules/playtest2");

describe("seed-playtest2", () => {
  it("is idempotent: re-seeding doesn't duplicate rows or change the count", async () => {
    const { db } = await createTestApp();
    const { entries } = loadPlaytest2Entries(rulesDir);
    expect(entries.length).toBeGreaterThan(0);

    seedPlaytest2Entries(db, entries);
    const after1 = db.select().from(compendiumEntries).all();
    expect(after1).toHaveLength(entries.length);

    seedPlaytest2Entries(db, entries);
    const after2 = db.select().from(compendiumEntries).all();
    expect(after2).toHaveLength(entries.length);
    expect(new Set(after2.map((e) => e.id)).size).toBe(entries.length);
  });

  it("updates a changed entry's fields in place rather than duplicating it", async () => {
    const { db } = await createTestApp();
    const { entries } = loadPlaytest2Entries(rulesDir);
    seedPlaytest2Entries(db, entries);

    const target = entries.find((e) => e.id === "condition.blessed")!;
    seedPlaytest2Entries(db, [{ ...target, name: "Blessed (updated)" }]);

    const rows = db.select().from(compendiumEntries).all();
    expect(rows).toHaveLength(entries.length);
    const updated = rows.find((r) => r.id === "condition.blessed")!;
    expect(updated.name).toBe("Blessed (updated)");
  });

  it("never touches an entry it didn't define - unrelated/homebrew rows survive untouched", async () => {
    const { db } = await createTestApp();
    await db.insert(compendiumEntries).values({
      id: "item.homebrew-thing",
      type: "item",
      slug: "homebrew-thing",
      name: "A GM's Homebrew Item",
      sourcePage: null,
      wikiPageRef: null,
      grants: [],
      choices: [],
      data: { category: "gear" },
    });

    const { entries } = loadPlaytest2Entries(rulesDir);
    seedPlaytest2Entries(db, entries);

    const row = db.select().from(compendiumEntries).all().find((r) => r.id === "item.homebrew-thing");
    expect(row?.name).toBe("A GM's Homebrew Item");
  });

  it("deleteRetiredCompendiumEntries removes only known-retired ids (e.g. Flail, superseded by Mace (Polearm)) and leaves everything else alone", async () => {
    const { db } = await createTestApp();
    const { entries } = loadPlaytest2Entries(rulesDir);
    seedPlaytest2Entries(db, entries);
    const countBefore = db.select().from(compendiumEntries).all().length;

    // Simulates a production install that still has the pre-rename row -
    // the current rules JSON no longer defines "item.flail" at all (it was
    // replaced by "item.mace-polearm"), so only an explicit delete removes
    // a leftover row like this; the upsert loop above can never touch it.
    await db.insert(compendiumEntries).values({
      id: "item.flail", type: "item", slug: "flail", name: "Flail", sourcePage: null, wikiPageRef: null,
      grants: [], choices: [], data: { category: "weapon" },
    });
    await db.insert(compendiumEntries).values({
      id: "item.homebrew-thing", type: "item", slug: "homebrew-thing", name: "A GM's Homebrew Item", sourcePage: null, wikiPageRef: null,
      grants: [], choices: [], data: { category: "gear" },
    });

    deleteRetiredCompendiumEntries(db);

    const rows = db.select().from(compendiumEntries).all();
    expect(rows.find((r) => r.id === "item.flail")).toBeUndefined();
    expect(rows.find((r) => r.id === "item.homebrew-thing")?.name).toBe("A GM's Homebrew Item");
    expect(rows).toHaveLength(countBefore + 1); // flail deleted, homebrew survives

    // Safe to call again (e.g. a normal re-seed on a later boot) even
    // though the row is already gone.
    expect(() => deleteRetiredCompendiumEntries(db)).not.toThrow();
  });

  it("never touches rules/legacy/ (old ruleset) content", async () => {
    const { db } = await createTestApp();
    await db.insert(compendiumEntries).values({
      id: "species.old-ruleset-species",
      type: "species",
      slug: "old-ruleset-species",
      name: "Old Ruleset Species",
      sourcePage: null,
      wikiPageRef: null,
      grants: [],
      choices: [],
      data: {},
    });

    const { entries } = loadPlaytest2Entries(rulesDir);
    seedPlaytest2Entries(db, entries);

    const row = db.select().from(compendiumEntries).all().find((r) => r.id === "species.old-ruleset-species");
    expect(row).toBeDefined();
    expect(row?.name).toBe("Old Ruleset Species");
  });
});
