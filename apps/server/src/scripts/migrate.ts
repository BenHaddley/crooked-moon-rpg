import "dotenv/config";
import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { migrate } from "drizzle-orm/better-sqlite3/migrator";
import { createDb } from "../db/client.js";

const databasePath = process.env.DATABASE_PATH ?? "./data/crooked-moon.sqlite";
mkdirSync(dirname(databasePath), { recursive: true });

const db = createDb(databasePath);
migrate(db, { migrationsFolder: "./drizzle" });

console.log(`Migrations applied to ${databasePath}`);
