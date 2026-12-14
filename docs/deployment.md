# Deploying Crooked Moon

Crooked Moon deploys as one disposable Docker container serving both the Fastify API/WebSockets and the compiled Vue application. Persistent state is mounted at `/data`.

> **Do not scale above one replica while Crooked Moon uses local SQLite and in-memory WebSocket rooms.**

## Persistent layout

```text
/data/
├── crooked-moon.sqlite
├── crooked-moon.sqlite-wal
├── crooked-moon.sqlite-shm
├── uploads/
├── assets/
├── backups/
└── cache/
```

Required production variables:

```env
NODE_ENV=production
DATA_DIR=/data
DATABASE_PATH=/data/crooked-moon.sqlite
UPLOAD_DIR=/data/uploads
SESSION_SECRET=<at-least-32-random-characters>
```

**Renamed project:** the database file used to be `crows.sqlite`. When `DATABASE_PATH` ends in `crooked-moon.sqlite` and that file doesn't exist yet, the first boot renames a `crows.sqlite` (plus `-wal`/`-shm`) in the same directory instead of creating an empty database (`apps/server/src/db/legacy-path.ts`). A host that still sets `DATABASE_PATH=/data/crows.sqlite` explicitly keeps using that file unchanged; switch the variable to the new name whenever convenient and the next boot adopts the file. Renaming the session cookie to `crooked_moon_session` signs every user out once.

The host supplies `PORT`. `WEB_DIST_PATH=/repo/apps/web/dist` is already set by the image.

## Railway

1. Create one Railway service from the GitHub repository; use the root `Dockerfile`.
2. Attach one persistent volume at `/data`.
3. Add the variables above and generate a public domain.
4. Set the health-check path to `/ready`.
5. Keep replicas at exactly one.

The browser uses the current origin, so Railway HTTPS automatically results in `wss://` WebSocket connections.

## Local production test

```sh
docker build -t crooked-moon-rpg .
docker volume create crooked-moon-data
docker run --name crooked-moon-rpg -p 3000:3000 \
  -e NODE_ENV=production \
  -e DATA_DIR=/data \
  -e DATABASE_PATH=/data/crooked-moon.sqlite \
  -e UPLOAD_DIR=/data/uploads \
  -e SESSION_SECRET=replace-this-with-at-least-32-characters \
  -v crooked-moon-data:/data crooked-moon-rpg
```

Check `/health`, `/ready`, a deep Vue route, an upload, and both WebSocket channels. Remove and recreate the container against `crooked-moon-data` to verify persistence.

## Backup and restore

Create a transactionally safe SQLite backup while the service is running:

```sh
pnpm server:backup
```

In production this writes `/data/backups/crooked-moon-<timestamp>.sqlite` using SQLite's online backup API. Railway volume backups complement this file-level backup.

To restore, stop Crooked Moon, preserve the current database files, copy the selected backup to `/data/crooked-moon.sqlite`, remove stale `crooked-moon.sqlite-wal` and `crooked-moon.sqlite-shm` files if present, then start the single service and verify `/ready`. Never overwrite an actively open SQLite database.

## Deployment verification

- `/health` returns `{ "status": "ok" }`.
- `/ready` returns HTTP 200 after a successful database query.
- Refreshing `/campaigns/<id>` returns the Vue application.
- GM and player browsers reconnect after a server restart.
- Campaigns, characters, maps, inventory, and token state survive container replacement.
- Logs show startup and graceful `SIGTERM` shutdown without secrets or cookies.
