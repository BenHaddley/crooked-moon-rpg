import { describe, it, expect } from "vitest";
import { createTestApp, registerUser } from "./helpers.js";

describe("auth", () => {
  it("registers a user and sets a session cookie", async () => {
    const { app } = await createTestApp({ seedRules: false });
    const { user, cookie } = await registerUser(app);

    expect(user.email).toBe("player@example.com");
    expect(user).not.toHaveProperty("passwordHash");

    const me = await app.inject({ method: "GET", url: "/api/auth/me", cookies: cookie });
    expect(me.statusCode).toBe(200);
    expect(me.json().email).toBe("player@example.com");
  });

  it("rejects duplicate email registration", async () => {
    const { app } = await createTestApp({ seedRules: false });
    await registerUser(app, { email: "dupe@example.com" });

    const response = await app.inject({
      method: "POST",
      url: "/api/auth/register",
      payload: { email: "dupe@example.com", password: "another password", displayName: "Someone Else" },
    });
    expect(response.statusCode).toBe(409);
  });

  it("logs in with correct credentials and rejects incorrect ones", async () => {
    const { app } = await createTestApp({ seedRules: false });
    await registerUser(app, { email: "login@example.com", password: "the right password" });

    const goodLogin = await app.inject({
      method: "POST",
      url: "/api/auth/login",
      payload: { email: "login@example.com", password: "the right password" },
    });
    expect(goodLogin.statusCode).toBe(200);

    const badLogin = await app.inject({
      method: "POST",
      url: "/api/auth/login",
      payload: { email: "login@example.com", password: "the wrong password" },
    });
    expect(badLogin.statusCode).toBe(401);
  });

  it("rejects /me without a session", async () => {
    const { app } = await createTestApp({ seedRules: false });
    const response = await app.inject({ method: "GET", url: "/api/auth/me" });
    expect(response.statusCode).toBe(401);
  });
});
