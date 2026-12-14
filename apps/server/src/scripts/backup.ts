import "dotenv/config";
import { join, resolve } from "node:path";
import { createBackup } from "./lib/backup.js";
import { adoptLegacyDatabaseFile } from "../db/legacy-path.js";

const dataDir = resolve(process.env.DATA_DIR ?? (process.env.NODE_ENV === "production" ? "/data" : "./data"));
const databasePath = resolve(process.env.DATABASE_PATH ?? join(dataDir, "crooked-moon.sqlite"));

adoptLegacyDatabaseFile(databasePath);
const destination = await createBackup(databasePath);
console.log(destination);
