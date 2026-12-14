import { mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { createDb, closeDb } from "./db/client.js";
import { buildApp } from "./app.js";
import { loadRuntimeConfig } from "./config.js";

const config = loadRuntimeConfig();
mkdirSync(dirname(config.databasePath), { recursive: true });
mkdirSync(config.uploadsDir, { recursive: true });
mkdirSync(config.assetLibraryDir, { recursive: true });
mkdirSync(join(config.dataDir, "backups"), { recursive: true });
mkdirSync(join(config.dataDir, "cache"), { recursive: true });

const db = createDb(config.databasePath);
const app = await buildApp(db, config);
let shuttingDown = false;
async function shutdown(signal: string) {
  if (shuttingDown) return;
  shuttingDown = true;
  app.log.info({ signal }, "Graceful shutdown started");
  await app.close();
  closeDb(db);
  app.log.info("Graceful shutdown complete");
}
process.once("SIGTERM", () => void shutdown("SIGTERM"));
process.once("SIGINT", () => void shutdown("SIGINT"));

await app.listen({ host: config.host, port: config.port });
app.log.info({ port: config.port, databasePath: config.databasePath, uploadsDir: config.uploadsDir }, "Crooked Moon server ready");
