# Playtest 2 Production Migration Runbook

Moves a populated Railway database through migrations `0019` (creates `character_levels`/`campaign_invites`, adds two `character_conditions` columns), `0020` (the Playtest 2 characters-table rewrite), and `0021` (`ruleset_version`) safely. See `docs/building-crooked-moon-rpg.md`'s "Three 'stuck loading' screens turned out to be one root cause" entry for how this problem was discovered, and `docs/playtest2-migration.md` for the rules-migration context.

**Railway production turned out to be one migration further behind than expected.** A live, read-only inspection (via `railway ssh`, since the tooling below wasn't deployed yet at the time) found production's `__drizzle_migrations` journal only goes up to `0018` - `0019` had never been deployed there at all, only locally. `0019` itself is safe (plain `CREATE TABLE`/`ALTER TABLE ADD COLUMN`, no table recreation), but it still had to be folded into this tool rather than left to the normal migrator, because a normal `db:migrate` run would bundle `0019` through `0021` into the exact same single transaction that makes `0020` unsafe on its own (see below) - it doesn't apply migrations one at a time.

## Why this can't just be `db:migrate`

`db:migrate` wraps every pending migration in one transaction (that's `drizzle-orm/better-sqlite3/migrator`'s own behavior, not something this app controls). SQLite's `PRAGMA foreign_keys` is a documented no-op once a transaction is already open. Migration `0020` recreates the `characters` table (needed to relax a `NOT NULL` constraint SQLite can't `ALTER` in place), and that recreation requires foreign key enforcement to actually be off while it runs - otherwise SQLite refuses to drop the old `characters` table while `character_class_levels`, `tokens`, `character_conditions`, and `character_inventory_items` still hold real rows referencing it.

This never shows up against an empty/fresh database (nothing to violate the constraint against), which is why it passed every test and every `db:migrate` run against a clean database, but fails the moment it meets a database with real characters in it - exactly the situation Railway production is in.

**The fix**: `pnpm run db:migrate:playtest2` applies `0019` normally (safe - no table recreation), then disables `foreign_keys` *before* opening its own transaction for `0020` (something the standard migrator's single-BEGIN-for-everything design can't do), applies `0020`'s DDL, re-enables `foreign_keys`, runs `PRAGMA foreign_key_check`, and only then proceeds to `0021`. Each step checks the database's actual schema shape first and is a no-op if that step already happened - so it's safe to run against a database at any of the four starting points (`no-schema-yet`, `pre-0019`, `pre-0020`, `post-0020-pre-0021`) and does exactly the steps still needed from there.

## Tools

- `pnpm run db:preflight` - read-only report. Never mutates anything. Safe to run any time, as often as you want.
- `pnpm run db:migrate:playtest2` - the authoritative migration command. Idempotent: safe to re-run, including after an interruption.
- `pnpm run backup` - takes an on-demand backup via SQLite's real Online Backup API (not a raw file copy - safe against a live WAL-mode database).

All three read `DATABASE_PATH` / `DATA_DIR` / `BACKUP_DIR` the same way the server does (defaulting to `/data` in production, `./data` in development).

### What `db:migrate:playtest2` actually does, in order

1. If the database file doesn't exist at all yet (brand-new deployment, fresh volume), reports that and exits immediately - nothing for this tool to do, the normal `db:migrate` (run right after it in the Docker boot sequence) creates everything from scratch safely.
2. Acquires a file lock (`<DATA_DIR>/.migration.lock`) so a concurrent/duplicate run refuses to start.
3. Runs the same inspection `db:preflight` does. If the schema is already fully migrated (`post-0021`), it reports that and exits - a no-op, not an error.
4. Refuses to proceed if the schema is in an "unexpected intermediate state" (some but not all of the expected columns/tables present in a shape none of the three migration steps produce on their own) - see "Recovery" below.
5. Refuses to proceed if `PRAGMA foreign_key_check` is already dirty *before* touching anything - that's a pre-existing problem this tool didn't cause and shouldn't paper over.
6. Creates a backup (mandatory - see below).
7. Checkpoints the WAL (`PRAGMA wal_checkpoint(TRUNCATE)`), folding it into the main database file.
8. Applies `0019` if needed (plain `CREATE TABLE`/`ALTER TABLE ADD COLUMN`, safe in a normal transaction).
9. Runs `PRAGMA foreign_key_check`. Any violation aborts here, before `0020` runs.
10. Applies `0020`: `foreign_keys = OFF`, one transaction (drop `character_levels`, create `__new_characters`, copy data across, drop the old `characters`, rename `__new_characters` to `characters`), `foreign_keys = ON`.
11. Runs `PRAGMA foreign_key_check` again. Any violation aborts here, before `0021` runs at all, with the exact restore command printed.
12. Applies `0021` (`ALTER TABLE characters ADD ruleset_version ...`, then tags every existing row `'legacy'`).
13. Writes each applied migration's row into `__drizzle_migrations` (backfilling if the schema shows a step already applied but its journal row is missing - see "Recovery").
14. Asserts the final schema has every expected Playtest 2 column and no leftover old ones (`assertPost0021Schema`) - never trusts "the SQL didn't throw" as proof of success.
15. Re-inspects and prints a final report. Releases the lock.

## Mandatory backup

`db:migrate:playtest2` refuses to touch a database it hasn't just backed up, unless you explicitly override it:

```
pnpm run db:migrate:playtest2 --force
# or
MIGRATION_ALLOW_NO_BACKUP=1 pnpm run db:migrate:playtest2
```

Only use the override if you already have your own fresh backup and understand the risk - it's for recovering from an environment where the backup step itself is broken, not a routine flag.

The backup is written to `<BACKUP_DIR>/crooked-moon-pre-playtest2-migration-<timestamp>.sqlite` (default `<DATA_DIR>/backups/`) via better-sqlite3's `.backup()` - the real SQLite Online Backup API, which produces a consistent snapshot of a live WAL-mode database without needing the writer stopped first. Old backups are never deleted automatically.

### Restore procedure

If the migration aborts, it prints the exact restore command using the backup path from that run. In general:

1. Stop the application server - it must not be serving writes during a restore.
2. `cp <backup-file> <DATABASE_PATH>`
3. `rm -f <DATABASE_PATH>-wal <DATABASE_PATH>-shm` (stale WAL/SHM files from the pre-restore state should not be reused against a restored main file)
4. Restart the application server.
5. `pnpm run db:preflight` to confirm the restored state.

## Recovery from an interrupted run

Every step is idempotent by construction (see `apps/server/src/scripts/lib/playtest2-migration.ts` and its test coverage in `apps/server/test/db-migrate-playtest2.test.ts`) - schema state is always read directly from `sqlite_master`/`PRAGMA table_info`, never assumed from the migration journal:

- **Interrupted before `0020`'s transaction commits** (a crash mid-DDL, for any reason, at any point inside that transaction): SQLite's transaction guarantee means this rolls back completely on its own - the database reverts to its exact pre-`0020` shape. Re-running the command starts `0020` over from scratch.
- **Interrupted after `0020` commits but before its `__drizzle_migrations` row is written**: the next run detects the new columns are already present (schema state `post-0020-pre-0021`), does **not** re-run `0020`'s SQL (which would immediately fail - `character_levels` and the old `characters` table are already gone), backfills the missing journal row, and proceeds straight to `0021`.
- **Interrupted after `0021` commits but before its journal row is written**: same pattern - detected via the `ruleset_version` column's presence, journal row backfilled, no re-run of the destructive-if-repeated `UPDATE characters SET ruleset_version = 'legacy'` statement (see the danger note below).
- **An unexpected intermediate state** (some new columns present but not all, or old and new columns coexisting in a shape neither step produces) - the tool refuses to guess and aborts with a clear message pointing at `db:preflight`. This has to be resolved by hand; it should only be reachable by manual database surgery outside this tool, not by any normal interruption of it.

**Why `0021` must never blindly re-run**: its SQL unconditionally sets `ruleset_version = 'legacy'` on every row that exists at the time it runs. If it ever replayed after real Playtest 2 characters (tagged `'playtest2'`) had been created, it would silently relabel them as legacy. The idempotency guard (skip the DDL entirely once the `ruleset_version` column already exists) is what prevents this - not a coincidence of upsert semantics, an explicit test (`does not destructively reset ruleset_version on characters created after 0021`) locks this in.

## Legacy character policy

Every character that existed before this migration is tagged `ruleset_version = 'legacy'` and keeps its old (meaningless, zeroed) `strength`/`agility`/`mind` and its stale `classId` references. **The migration never invents real Playtest 2 values for them.** A deliberate conversion/archive workflow is future work, not part of this migration. See `docs/playtest2-migration.md`.

## Testing

`apps/server/test/db-migrate-playtest2.test.ts` runs the real migration logic against two genuine fixtures (not synthetic approximations), both derived from this project's own real local development database backup:

- `apps/server/test/fixtures/pre-0020-populated.sqlite` - `0019` already applied (matches what local dev's own history actually was), 29 real characters with linked `character_class_levels`, `tokens`, `character_conditions`, and `character_inventory_items` rows.
- `apps/server/test/fixtures/pre-0019-populated.sqlite` - the same real data, with `0019`'s schema changes reverse-applied (`character_levels`/`campaign_invites` dropped, `character_conditions`'s two extra columns removed) - matches **Railway production's actual starting point**, discovered only after live inspection.

Covers:

- A full migration against populated data from either starting point: `PRAGMA foreign_key_check` clean afterward, every table's row count preserved, every character id unchanged, every dependent row's `character_id` still resolving to an existing character, every pre-existing character tagged `legacy`.
- A full migration against an empty (zero-character) pre-`0020` database, and against a genuinely fresh database with no `characters` table at all.
- Idempotent re-run after a full success (no-op, no data change), from both starting points.
- The `ruleset_version` replay-safety guard described above.
- Rollback-and-retry after a simulated mid-transaction failure.
- Journal backfill after a simulated "DDL committed, bookkeeping didn't" interruption, for `0019`, `0020`, and `0021`.
- Refusal on an unexpected intermediate schema state, and graceful (non-error) handling of a genuinely fresh/nonexistent database.

`apps/server/test/seed-playtest2.test.ts` covers the Playtest 2 compendium seed's idempotency: re-seeding doesn't duplicate rows, updates known entries in place, and never touches an entry (Playtest 2, homebrew, or leftover old-ruleset) it didn't itself define.

Beyond the automated suite, the actual production Docker image was built and run locally (see the boot-sequence section above) - this is the only way to validate the real `CMD` chain end to end, since the automated tests exercise the migration library directly, not the containerized boot process.

## The tracked `crows.sqlite` issue

`apps/server/data/crows.sqlite` (plus its `-wal`/`-shm` siblings) was previously committed to git, predating the `.gitignore` rules that would otherwise have caught it - a `.gitignore` entry only prevents *new* files from being tracked, it doesn't untrack something already committed. Verified before removing it from git's index:

- No CI workflow exists in this repo that reads it.
- `.dockerignore` already excludes `data/` and `apps/server/data/` from the Docker build context - the production image never saw this file.
- The Dockerfile's runtime stage only copies `dist/`, `drizzle/`, and `rules/` - never `apps/server/data/`.
- No test or build script reads a path under version control for this file; tests run against `:memory:` databases, and dev reads whatever real file happens to be at `DATABASE_PATH` locally, not something sourced from git.

Untracked via `git rm --cached` (keeps the file on disk, only removes it from the git index) and `.gitignore` extended with unscoped `*.sqlite`/`*.sqlite-wal`/`*.sqlite-shm` patterns, with an explicit negation so the deliberate, immutable test fixture above (`apps/server/test/fixtures/*.sqlite`) stays trackable. `apps/server/data/uploads/` (30 dev-uploaded images) has the identical problem and was **not** touched here - out of scope for this migration, flagged separately.

## `railway run` does not do what it looks like it does

`railway run <command>` executes the command **locally**, with the linked environment's variables injected - it does not run on the remote container. Since `DATABASE_PATH=/data/crows.sqlite` only exists inside the Railway container (the mounted volume), `railway run pnpm --filter @crooked-moon/server run db:preflight` fails or, worse, silently points at the wrong path locally. To actually run something against the real production database, use `railway ssh -- '<command>'`, which does open a shell in the real container.

## The Docker boot sequence now runs the safe migration automatically

The Dockerfile's `CMD` was:
```
node dist/scripts/migrate.js && node dist/scripts/seed-rules.js && exec node dist/server.js
```
This is dangerous once `0020`/`0021` are pending: `migrate.js` is the *unsafe* normal migrator, and it would run on every container boot, hitting the exact FK-violation failure this whole document exists to avoid - automatically, the moment a new container tries to start, with no human in the loop.

It's now:
```
node dist/scripts/db-migrate-playtest2.js && node dist/scripts/migrate.js && node dist/scripts/seed-playtest2.js && exec node dist/server.js
```
`db-migrate-playtest2.js` runs first and handles `0019`/`0020`/`0021` safely; it's a no-op on a brand-new database (defers to `migrate.js` right after it) and a no-op once already fully migrated - so it's safe to leave in the boot sequence permanently, not just for this one deploy. `seed-rules.js` (the old ruleset's seeder, now pointed at an empty `rules/legacy/`) was replaced with `seed-playtest2.js`.

**Practical effect**: deploying the new code *is* running the migration - they're no longer separable steps. Railway's own health-check-gated rollout is the safety net if migration fails: the new container's `CMD` chain won't reach `exec node dist/server.js` (so it never starts listening, never passes a health check, never receives traffic), and Railway keeps routing to the still-running old container. Verified locally end-to-end: built the actual production Docker image, ran it against a container-mounted copy of a real pre-`0019` populated database (the exact shape production is in), watched the full `db-migrate-playtest2.js → migrate.js → seed-playtest2.js` chain complete and the server come up, smoke-tested `/health`, `/api/characters` (200, not 500), and `/api/compendium` (30 entries) against the running container, then restarted the same container and confirmed the second boot's migration step correctly no-op'd (`Already fully migrated (schema state: post-0021). Nothing to do.`).

## Railway deployment procedure

**Not run automatically by this session.** This is the exact sequence to run when you're ready to approve it:

1. **Preflight (read-only).**
   ```
   railway ssh -- 'cd /repo/apps/server && node dist/scripts/db-preflight.js'
   ```
   (Only valid once this session's code has actually been deployed - `dist/scripts/db-preflight.js` doesn't exist in whatever's live until then. Before that, the read-only-query approach used to produce the reconstructed report below - direct `better-sqlite3` queries over `railway ssh` - is the only option.)

   Real production output, captured this way before any deploy:
   ```
   Database: OK
   Foreign keys: ON
   FK check: CLEAN
   characters columns: old ruleset shape (ability_scores/level/HP/MP/copper) -
     none of the Playtest 2 columns exist yet
   character_levels table exists: NO
   Migration journal: only 0000-0018 recorded - 0019, 0020, 0021 all pending
   Existing characters: 6   Users: 16   Campaigns: 4
   Dependent FK rows: character_class_levels=6, tokens=9, character_conditions=0,
     character_inventory_items=5
   Disk: 374 MB available / 434 MB total
   ```
   This classifies as `pre-0019`, not `pre-0020` - see the note at the top of this document. If `FK check` is not `CLEAN`, or the schema state is `UNEXPECTED INTERMEDIATE STATE`, **stop** - do not deploy. Investigate first.
2. **Review the preflight output together before proceeding.**
3. **Deploy.**
   ```
   railway up --ci
   ```
   This builds the new image and starts it; the boot sequence above runs the migration automatically. `railway up --ci` returns once the build/deploy completes, not once the container is confirmed healthy - move to step 4 regardless of what it prints.
4. **Watch the deploy logs for the migration output**, ending in `MIGRATION SUCCESSFUL.` (or `Already fully migrated` if somehow re-triggered):
   ```
   railway logs
   ```
5. **Verify** with the same preflight command as step 1 (now runnable for real, since the code is deployed):
   ```
   railway ssh -- 'cd /repo/apps/server && node dist/scripts/db-preflight.js'
   ```
   Expect `Schema state: FULLY MIGRATED`, `FK check before migration: CLEAN`, `strength`/`agility`/`mind`/`ruleset_version` all present, and `Legacy characters` equal to whatever `Existing characters` was in step 1.
6. **Smoke test** against the live URL:
   - `GET /health` → `200`
   - `GET /api/characters` (authenticated) → `200`, a JSON array (not a 500)
   - `GET /api/campaigns` (authenticated) → `200`
   - `GET /api/compendium` → `200`, `30` entries
   - Open `/characters` in a browser - characters render (or the empty state, never an infinite spinner)
   - Open the `crow or bust` campaign's detail page - loads, Party section renders or shows its own retry state
   - Open `/compendium` - shows the new Rules/Expertises/Conditions/Maneuvers/Reactions/Equipment taxonomy with real entries, not zero

### Rollback

If the migration step fails, the deploy logs print the exact restore command (backup path included, created inside the container at `/data/backups/`). Following it requires `railway ssh` access to run the `cp`/`rm` commands against the volume, then a redeploy or restart to bring the app back up against the restored file. If step 6's smoke tests fail after `MIGRATION SUCCESSFUL` appears in the logs, treat that as an application-layer issue, not a migration-layer one (the migration's own final assertions already confirmed the schema is correct) - check `railway logs` before considering a restore.

**Ask before running `railway up` against the real Railway service.** Report the preflight output first.
