# BEK KINO FILM — Admin development plan

## Product direction

Develop the Telegram bot as both a reliable Uzbek-first movie catalog and a manageable content platform. The first delivery focuses on the admin workflow.

## Constraints

- Keep the current Node.js + Telegraf application and modular-monolith structure.
- Keep the existing Neon PostgreSQL database and current data.
- Do not introduce microservices, Redis, or another server.
- Do not rewrite or squash the existing migration history.
- Any schema change must be additive, backward-compatible where practical, and covered by migration tests.
- Never deploy a database migration or change production data as part of a code-only change.

## Current baseline (repository audit)

- Admin handlers: authentication, menu, content creation wizard, uploads, missing-content completion, catalog publishing/archive, and statistics.
- Existing repositories: admin auth, sessions, catalog archive, statistics, content, media, users, ratings, favorites, and history.
- Admin authentication uses a persisted password hash and database-backed failed-login throttling.
- Content can be draft, active, or archived; media variants have draft, awaiting_video, available, or error states.
- The missing-content workflow tracks skipped metadata in `contents.metadata_skipped`.
- Automated tests currently cover admin authentication, repositories, Telegram utilities, and video metadata. The CI workflow runs `npm test` and a limited set of syntax checks.
- Some admin flows still issue SQL directly from handlers (notably wizard, missing-content, and upload flows). New work should avoid increasing this coupling.

## Phase A — Admin reliability (first)

1. Add focused tests for admin callback authorization, wizard state transitions, missing-poster handling, metadata completion, upload replacement, and catalog publish failures.
2. Audit every admin callback for authorization, stale-session handling, invalid IDs, duplicate submissions, and Telegram API failures.
3. Move database operations introduced or touched by this phase into repositories; keep transaction boundaries explicit.
4. Add a consistent admin error boundary and structured server-side logging without exposing secrets or raw credentials to Telegram users.
5. Ensure long admin lists are paginated and all callback payloads remain within Telegram limits.

Acceptance criteria:
- Unauthorized users cannot trigger admin actions, including stale inline buttons.
- Repeated callbacks do not create duplicate content, units, or media variants.
- Failed Telegram publication does not silently mark content as published.
- Existing records and current bot workflows remain compatible.
- CI runs the complete test suite and JavaScript syntax checks for every source file.

## Phase B — Content management

1. Add an admin content lookup by numeric code.
2. Add a safe edit wizard for title, original title, aliases, year, country, categories, age rating, and studio.
3. Add poster replacement with confirmation and rollback-safe behavior.
4. Add media-variant inspection and controlled replacement/removal; preserve the archive copy unless the admin explicitly confirms the action.
5. Add draft/active/archive status controls with confirmation and catalog synchronization.
6. Add an audit trail for admin changes (who, what, when, before/after) if the existing schema and retention requirements support it.

Acceptance criteria:
- Editing metadata never creates a duplicate content row.
- Category links are replaced transactionally and duplicate category names are prevented.
- Poster and video replacements preserve a recoverable previous state until the new asset is safely stored.
- Publishing is retried or clearly reported; DB state and channel state are not represented as identical when they differ.

## Phase C — Admin dashboard and operations

1. Expand statistics with daily/weekly user activity, catalog counts by state, missing poster/metadata counts, unavailable media variants, and top content.
2. Add paginated lists for drafts, incomplete content, archived content, and media errors.
3. Add a health/diagnostics view for database connectivity, configured channels, and bot permissions.
4. Add safe maintenance actions with explicit confirmation and idempotent behavior.

## Phase D — User-facing platform

1. Improve numeric-code search feedback and content detail pages.
2. Expand category, newest, popular, and top-rated browsing.
3. Improve favorites and viewing history.
4. Add recommendation rules based on existing genres and aggregate ratings before considering any external AI service.

## Engineering gates for every phase

- Inspect the current schema and repository methods before writing SQL.
- Add a migration only when required; never edit an already-applied migration.
- Use parameterized SQL for all user-supplied values.
- Use transactions for multi-table changes.
- Add unit/integration tests for success, invalid input, authorization failure, and database failure.
- Run `npm test`, syntax checks, and review the diff before merge.
- Keep deployment and production migration execution separate from code changes.

## First implementation slice

Start with the admin content-management foundation: add a code-based content inspection/edit entry point, define the edit-session state machine, and test authorization and state transitions before adding destructive asset replacement actions.
