import { defineConfig } from "vite";
import vue from "@vitejs/plugin-vue";

export default defineConfig({
  base: process.env.VITE_BASE_PATH ?? "/",
  plugins: [vue()],
  server: {
    port: 5173,
    proxy: {
      "/api": {
        target: "http://localhost:3000",
        changeOrigin: true,
        ws: true,
      },
      // Uploaded map images are served by the backend, not Vite - in
      // production both are the same process/port so this only matters
      // in dev (see apps/server/src/routes/map-upload.ts).
      "/uploads": {
        target: "http://localhost:3000",
        changeOrigin: true,
      },
      // Imported asset-library files (e.g. Forgotten Adventures) - same
      // dev-only reasoning as /uploads above (see apps/server/src/app.ts's
      // second @fastify/static mount). Without this, Vite's dev server
      // falls through to serving index.html for these paths instead of
      // proxying to the backend, so every thumbnail/asset image "loads"
      // as an HTML document and fails to decode.
      "/asset-library": {
        target: "http://localhost:3000",
        changeOrigin: true,
      },
    },
  },
});
