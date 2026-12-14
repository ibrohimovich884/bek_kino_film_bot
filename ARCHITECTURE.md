# BEK Kino Film — Architecture

## Direction

The bot uses a modular-monolith architecture. It remains one deployable Node.js service on Render, with Telegraf, PostgreSQL/Neon, and the existing Telegram archive/catalog channels. This avoids introducing Redis, a separate worker, or extra paid infrastructure before they are needed.

## Module boundaries

- `src/index.js` — application entry point, startup sequence, retry policy, and graceful shutdown.
- `src/bot.js` — Telegraf instance composition and application wiring.
- `src/handlers/contentHandlers.js` — upload workflow and missing-content completion handlers.
- `src/handlers/catalogHandlers.js` — catalog publish/update commands and callback actions.
- `src/handlers/adminMenuHandlers.js` — admin menu actions for adding content, upload navigation, stats, help, and logout.
- `src/services/adminAuthService.js` — salted admin password hashing, verification, and initial password setup.
- `src/services/` — application/domain operations such as catalog publishing, subscription checks, admin authentication, video metadata normalization, and readiness evaluation.
- `src/repositories/` — database access patterns for persisted workflows such as admin sessions.
- `src/keyboards/` — Telegram keyboard construction.
- `src/utils/` — pure formatting and Telegram-safe text helpers.
- `src/database/migrations/` — ordered, versioned SQL migrations.
- `src/db.js` — PostgreSQL connection pool and migration runner.
- `src/server.js` — lightweight HTTP service with liveness (`/health`) and readiness (`/ready`) endpoints.

## Request flow

1. Telegram update reaches a Telegraf handler in `src/bot.js`.
2. The handler applies access/subscription checks.
3. It calls a service for business operations.
4. Services use repositories or the shared PostgreSQL pool.
5. The handler formats the Telegram response using keyboard and utility modules.

## Startup and health checks

- Startup applies pending migrations, initializes the admin password if configured, seeds default categories, then starts Telegram polling.
- `/health` is a liveness endpoint and remains HTTP 200 while the process is running.
- `/ready` returns HTTP 200 only after the bot has started and Neon PostgreSQL responds to a lightweight `SELECT 1`; otherwise it returns HTTP 503.
- Shutdown marks the service unready, stops Telegram polling, closes the HTTP server, and then closes the PostgreSQL pool.

## Database migration policy

- Every schema change is a new, ordered SQL file, for example `019_add_media_indexes.sql`.
- Applied migration filenames are recorded in `schema_migrations`.
- A PostgreSQL advisory lock prevents two service instances from applying migrations simultaneously.
- Each migration and its version record are committed in one database transaction.
- Do not edit an already-applied migration; add a new migration instead.

## Operational constraints

- Keep a single active polling instance for a given Telegram bot token.
- Keep media in Telegram's private archive channel; do not download video files to the Render filesystem.
- Keep user search numeric-code-only unless product requirements explicitly change.
- Preserve existing Neon records, movie codes, Telegram message IDs, and current `/upload`, `/missing`, and catalog behavior during refactoring.
- Add Redis/queues or split workers only when upload throughput or background processing justifies the added service and operational cost.

## Testing

Run `npm test` for unit tests. GitHub Actions runs the test suite and syntax-checks every JavaScript file under `src/` and `tests/`. Database and Telegram integration tests require dedicated test credentials and are not part of the local unit-test suite.
