FROM node:22-bookworm-slim AS base
RUN corepack enable
WORKDIR /repo

# better-sqlite3 needs to compile a native addon at install time.
FROM base AS build-deps
RUN apt-get update && apt-get install -y --no-install-recommends python3 make g++ && rm -rf /var/lib/apt/lists/*

FROM build-deps AS build
COPY pnpm-workspace.yaml package.json pnpm-lock.yaml ./
COPY packages/schema/package.json packages/schema/package.json
COPY apps/server/package.json apps/server/package.json
COPY apps/web/package.json apps/web/package.json
RUN pnpm install --frozen-lockfile
COPY . .
RUN pnpm --filter @crooked-moon/schema build && pnpm --filter @crooked-moon/server build && pnpm --filter @crooked-moon/web build

FROM build-deps AS runtime
ENV NODE_ENV=production
COPY pnpm-workspace.yaml package.json pnpm-lock.yaml ./
COPY packages/schema/package.json packages/schema/package.json
COPY apps/server/package.json apps/server/package.json
RUN pnpm install --frozen-lockfile --prod
COPY --from=build /repo/packages/schema/dist packages/schema/dist
COPY --from=build /repo/apps/server/dist apps/server/dist
COPY --from=build /repo/apps/web/dist apps/web/dist
COPY apps/server/drizzle apps/server/drizzle
COPY rules rules
# Item icon manifest read by seed-rules to attach artwork to compendium items.
COPY apps/web/src/data/item-assets.json apps/web/src/data/item-assets.json

ENV DATABASE_PATH=/data/crooked-moon.sqlite
ENV DATA_DIR=/data
ENV UPLOAD_DIR=/data/uploads
ENV WEB_DIST_PATH=/repo/apps/web/dist
EXPOSE 3000

WORKDIR /repo/apps/server
# Apply schema migrations, then (re)seed the SRD 5.2 + Crooked Moon
# compendium from rules/. Both are idempotent, so they run on every boot.
CMD ["sh", "-c", "node dist/scripts/migrate.js && node dist/scripts/seed-rules.js && exec node dist/server.js"]
