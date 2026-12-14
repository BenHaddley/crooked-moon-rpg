import { describe, it, expect } from "vitest";
import { createTestApp } from "./helpers.js";
import { compendiumEntries } from "../src/db/schema.js";

describe("compendium", () => {
  it("lists entries by type and fetches one by type+slug", async () => {
    const { app, db } = await createTestApp();

    await db.insert(compendiumEntries).values({
      id: "background.acolyte",
      type: "background",
      slug: "acolyte",
      name: "Acolyte",
      sourcePage: 80,
      wikiPageRef: "04-Traits-Feats-and-Backgrounds/4.1-Backgrounds.md",
      grants: [],
      choices: [],
      data: { description: "You receive proficiency in religion skill." },
    });

    const list = await app.inject({ method: "GET", url: "/api/compendium?type=background" });
    expect(list.statusCode).toBe(200);
    expect(list.json()).toHaveLength(1);

    const get = await app.inject({ method: "GET", url: "/api/compendium/background/acolyte" });
    expect(get.statusCode).toBe(200);
    expect(get.json().name).toBe("Acolyte");

    const missing = await app.inject({ method: "GET", url: "/api/compendium/background/nobody" });
    expect(missing.statusCode).toBe(404);
  });

  it("rejects an invalid type", async () => {
    const { app } = await createTestApp();
    const response = await app.inject({ method: "GET", url: "/api/compendium?type=not-a-real-type" });
    expect(response.statusCode).toBe(400);
  });
});
