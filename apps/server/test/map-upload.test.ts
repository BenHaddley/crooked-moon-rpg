import { describe, it, expect } from "vitest";
import { createTestApp, registerUser } from "./helpers.js";

// A minimal 1x1 PNG, so the test exercises a real image byte stream rather
// than an arbitrary buffer with a spoofed content-type.
const TINY_PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=",
  "base64",
);

function buildMultipart(fields: { filename: string; contentType: string; data: Buffer }) {
  const boundary = "----crookedMoonTestBoundary";
  const preamble = Buffer.from(
    `--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="${fields.filename}"\r\nContent-Type: ${fields.contentType}\r\n\r\n`,
  );
  const epilogue = Buffer.from(`\r\n--${boundary}--\r\n`);
  return {
    body: Buffer.concat([preamble, fields.data, epilogue]),
    contentType: `multipart/form-data; boundary=${boundary}`,
  };
}

async function setupSceneAsGm(app: Awaited<ReturnType<typeof createTestApp>>["app"]) {
  const { cookie: gmCookie } = await registerUser(app, { email: "gm-map@example.com" });
  const { cookie: playerCookie } = await registerUser(app, { email: "player-map@example.com" });
  const campaign = await app.inject({ method: "POST", url: "/api/campaigns", cookies: gmCookie, payload: { name: "Map Upload Test" } });
  const campaignId = campaign.json().id;
  await app.inject({
    method: "POST",
    url: `/api/campaigns/${campaignId}/members`,
    cookies: gmCookie,
    payload: { email: "player-map@example.com", role: "player" },
  });
  const scene = await app.inject({ method: "POST", url: `/api/campaigns/${campaignId}/scenes`, cookies: gmCookie, payload: { name: "Map" } });
  return { gmCookie, playerCookie, sceneId: scene.json().id };
}

describe("map upload", () => {
  it("lets a GM upload a map image and serves it back", async () => {
    const { app } = await createTestApp({ seedRules: false });
    const { gmCookie, sceneId } = await setupSceneAsGm(app);

    const { body, contentType } = buildMultipart({ filename: "battlemap.png", contentType: "image/png", data: TINY_PNG });
    const upload = await app.inject({
      method: "POST",
      url: `/api/scenes/${sceneId}/map`,
      cookies: gmCookie,
      headers: { "content-type": contentType },
      payload: body,
    });
    expect(upload.statusCode).toBe(200);
    expect(upload.json().mapImage).toMatch(/^\/uploads\/.+\.png$/);

    const scene = await app.inject({ method: "GET", url: `/api/scenes/${sceneId}`, cookies: gmCookie });
    expect(scene.json().mapImage).toBe(upload.json().mapImage);

    const served = await app.inject({ method: "GET", url: upload.json().mapImage });
    expect(served.statusCode).toBe(200);
    expect(served.headers["content-type"]).toBe("image/png");
    expect(Buffer.compare(served.rawPayload, TINY_PNG)).toBe(0);
  });

  it("rejects a non-GM upload and a disallowed file type", async () => {
    const { app } = await createTestApp({ seedRules: false });
    const { playerCookie, gmCookie, sceneId } = await setupSceneAsGm(app);

    const { body, contentType } = buildMultipart({ filename: "battlemap.png", contentType: "image/png", data: TINY_PNG });

    const asPlayer = await app.inject({
      method: "POST",
      url: `/api/scenes/${sceneId}/map`,
      cookies: playerCookie,
      headers: { "content-type": contentType },
      payload: body,
    });
    expect(asPlayer.statusCode).toBe(403);

    const badType = buildMultipart({ filename: "map.gif", contentType: "image/gif", data: TINY_PNG });
    const asGm = await app.inject({
      method: "POST",
      url: `/api/scenes/${sceneId}/map`,
      cookies: gmCookie,
      headers: { "content-type": badType.contentType },
      payload: badType.body,
    });
    expect(asGm.statusCode).toBe(400);
  });
});
