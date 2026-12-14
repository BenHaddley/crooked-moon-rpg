import type { Db } from "./db/client.js";

export interface AppConfig {
  sessionSecret: string;
  production?: boolean;
  frontendOrigins?: string[];
  webDistPath?: string;
  uploadsDir: string;
  // Where imported asset-library files (e.g. Forgotten Adventures) live -
  // outside the repo, never committed, never in apps/web/public.
  assetLibraryDir: string;
  // Read-only source directory scanned for downloadable asset-pack
  // archives - this app never writes to it.
  downloadsDir: string;
}

export interface AuthedUser {
  id: string;
  email: string;
  displayName: string;
}

declare module "fastify" {
  interface FastifyInstance {
    db: Db;
    config: AppConfig;
  }
  interface FastifyRequest {
    user: AuthedUser | null;
  }
}
