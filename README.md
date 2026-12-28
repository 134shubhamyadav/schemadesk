# SchemaDesk — Ekam AI Build Sprint

A schema-agnostic customer-support chatbot API that connects to any read-only PostgreSQL database, discovers its structure on its own, and answers customer questions strictly from live query results.

## Approach

1. **Dynamic Schema Introspection (`POST /connect`)**: Connects via `pg` inside a read-only transaction and inspects `pg_catalog` and `information_schema` to discover tables, columns, primary keys, explicit foreign keys, inferred `*_id` relationships, and row estimates. It also profiles low-cardinality categorical values (so filters match exact spellings/casing), records date min/max ranges to anchor time-sensitive rules, flags potential personal-detail columns on people/customer tables, and snapshots small policy/reference tables automatically—with zero business-specific hardcoding.

2. **Grounded Multi-Step SQL Reasoning (`POST /chat`)**: Each turn runs a bounded planning loop (up to 4 rounds, 23.5s deadline) using Gemini (`gemini-helium` via `@google/genai` with `store: false`). The planner resolves follow-ups from per-session history, interprets typos, casual phrasing, and Hinglish, and dispatches up to 4 parallel read-only `SELECT`/`WITH` queries per round. All calculations (totals, discounts, stock alternatives, status flags, and date windows) run directly inside PostgreSQL rather than in model text.

3. **Safety, Privacy & Handoff Discipline**: Every generated query passes a strict validator blocking comments, multi-statements, DDL/DML, and system credential catalogs, then runs inside `BEGIN READ ONLY` with a 5-second `statement_timeout`. Replies are stripped of markdown and capped under 1,000 characters. Questions missing from the data, requiring human action (refunds/disputes), or requesting another customer's private details trigger a polite `handoff: true`. No data or credentials from connected databases are logged or persisted to disk.

## API Contract

- `POST /connect` — Body: `{"db_url": "postgresql://..."}` → `{"source_id": "..."}`
- `POST /chat` — Body: `{"source_id": "...", "session_id": "...", "message": "..."}` → `{"answer": "...", "handoff": false}`
