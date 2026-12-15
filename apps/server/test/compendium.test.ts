import { describe, it, expect } from "vitest";
import { createTestApp } from "./helpers.js";

describe("compendium", () => {
  it("lists entries by type and fetches one by type+slug", async () => {
    const { app } = await createTestApp();

    const list = await app.inject({ method: "GET", url: "/api/compendium?type=background" });
    expect(list.statusCode).toBe(200);
    const slugs = list.json().map((e: { slug: string }) => e.slug);
    expect(slugs).toContain("acolyte"); // SRD 5.2
    expect(slugs).toContain("cultist"); // The Crooked Moon

    const get = await app.inject({ method: "GET", url: "/api/compendium/monster/the-wicker-man" });
    expect(get.statusCode).toBe(200);
    expect(get.json()).toMatchObject({ name: "The Wicker Man", data: { source: "crooked-moon", challengeRating: "15" } });

    const missing = await app.inject({ method: "GET", url: "/api/compendium/background/nobody" });
    expect(missing.statusCode).toBe(404);
  });

  it("rejects an invalid type", async () => {
    const { app } = await createTestApp();
    for (const type of ["not-a-real-type", "trait", "maneuver"]) {
      const response = await app.inject({ method: "GET", url: `/api/compendium?type=${type}` });
      expect(response.statusCode).toBe(400);
    }
  });
});
