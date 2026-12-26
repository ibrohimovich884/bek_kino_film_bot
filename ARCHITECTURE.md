# BEK Kino Film — Architecture

## Direction

The bot uses a modular-monolith architecture. It remains one deployable Node.js service on Render, with Telegraf, PostgreSQL/Neon, and the existing Telegram archive/catalog channels. This avoids introducing Redis, a separate worker, or extra paid infrastructure before they are needed.

## Module boundaries

- `src/index.js` — application entry point, startup sequence, retry policy, and graceful shutdown.
- `src/bot.js` — Telegraf instance composition and Telegram update handlers.
- `src/services/` — application/domain operations such as catalog publishing, subscription checks, video metadata normalization, and admin password lifecycle.
- `src/repositories/` — database access patterns for persisted workflows and settings, including admin sessions and admin password hashes.
- `src/keyboards/` — Telegram keyboard construction.
- `src/utils/` — pure formatting and Telegram-safe text helpers.
- `src/database/migrations/` — ordered, versioned SQL migrations.
- `src/db.js` — PostgreSQL connection pool and migration runner.
- `src/server.js` — lightweight HTTP service with liveness (`/health`) and readiness (`/ready`) endpoints.

## Request flow

1. Telegram update reaches a Telegraf handler in `src/bot.js`.
2. The handler applies access/subscription checks.
3. It calls a service for business operations.
4. Services use repositories for persisted data access.
5. The handler formats the Telegram response using keyboard and utility modules.

## Database migration policy

- Every schema change is a new, ordered SQL file, for example `002_add_media_indexes.sql`.
- Applied migration filenames are recorded in `schema_migrations`.
- A PostgreSQL advisory lock prevents two service instances from applying migrations simultaneously.
- Each migration and its version record are committed in one database transaction.
- Do not edit an already-applied migration; add a new migration instead.

## Operational constraints

- Keep a single active polling instance for a given Telegram bot token.
- Keep media in Telegram's private archive channel; do not download video files to the Render filesystem.
- Keep user search numeric-code-only unless product requirements explicitly change.
- Add Redis/queues or split workers only when upload throughput or background processing justifies the added service and operational cost.

## Testing

Run `npm test` for pure unit tests. Database and Telegram integration tests require dedicated test credentials and are not part of the local unit-test suite.
