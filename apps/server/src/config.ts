import "dotenv/config";
import { dirname, join, resolve } from "node:path";
import { homedir } from "node:os";
import type { AppConfig } from "./types.js";

export interface RuntimeConfig extends AppConfig {
  nodeEnv: string;
  production: boolean;
  host: string;
  port: number;
  dataDir: string;
  databasePath: string;
}

export function loadRuntimeConfig(): RuntimeConfig {
  const nodeEnv = process.env.NODE_ENV ?? "development";
  const production = nodeEnv === "production";
  const dataDir = resolve(process.env.DATA_DIR ?? (production ? "/data" : "./data"));
  const databasePath = resolve(process.env.DATABASE_PATH ?? join(dataDir, "crooked-moon.sqlite"));
  const sessionSecret = process.env.SESSION_SECRET;
  if (!sessionSecret) throw new Error("SESSION_SECRET environment variable is required");
  if (production && sessionSecret.length < 32) throw new Error("SESSION_SECRET must be at least 32 characters in production");
  const frontendOrigins = (process.env.FRONTEND_ORIGINS ?? "")
    .split(",")
    .map((origin) => origin.trim().replace(/\/$/, ""))
    .filter(Boolean);

  const port = Number(process.env.PORT ?? 3000);
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error("PORT must be a valid TCP port");

  return {
    nodeEnv,
    production,
    host: "0.0.0.0",
    port,
    dataDir,
    databasePath,
    sessionSecret,
    frontendOrigins,
    webDistPath: process.env.WEB_DIST_PATH,
    uploadsDir: resolve(process.env.UPLOAD_DIR ?? process.env.UPLOADS_DIR ?? join(dirname(databasePath), "uploads")),
    assetLibraryDir: resolve(process.env.ASSET_LIBRARY_DIR ?? (production ? join(dataDir, "assets") : join(homedir(), "CrookedMoon-Assets"))),
    downloadsDir: resolve(process.env.DOWNLOADS_DIR ?? join(homedir(), "Downloads")),
  };
}
