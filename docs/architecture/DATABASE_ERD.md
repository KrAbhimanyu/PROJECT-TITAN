# PROJECT TITAN — Database Schema & Entity-Relationship Diagram (ERD)

All tables use UUID primary keys (`TEXT PRIMARY KEY`), UTC ISO-8601 timestamps, explicit ISO-4217 currency codes, and strict foreign-key integrity (`PRAGMA foreign_keys = ON`). Monetary values are stored in deterministic scaled decimals or minor-unit integers with explicit precision rules.

## Core Relational Domains (Migration `001_initial_schema.sql`)

```
users (1) ──< sessions (N)
users (1) ──< portfolios (N) ──< holdings (N) >── (1) instruments
portfolios (1) ──< tax_lots (N) >── (1) instruments
portfolios (1) ──< paper_orders (N) ──< paper_fills (N)
paper_orders (1) ── (1) risk_decisions
paper_orders (1) ── (0..1) order_approvals

exchanges (1) ──< instruments (N)
instruments (1) ──< ohlcv_bars (N)          [Composite index: (instrument_id, bar_date, published_at)]
instruments (1) ──< fundamentals (N)        [Point-in-time: (instrument_id, period_end, available_at)]
instruments (1) ──< corporate_actions (N)
instruments (1) ──< agent_runs (N)

strategies (1) ──< backtest_runs (N)
quant_models (1) ──< model_evaluations (N)

knowledge_graph_entities (1) ──< knowledge_graph_edges (N) >── (1) knowledge_graph_entities
users (1) ──< financial_goals (N)
users (1) ──< sips (N)
users (1) ──< investment_journal (N)
users (1) ──< alerts (N)
users (1) ──< broker_connections (N)
users (1) ──< entitlements (1)

audit_logs (append-only immutable ledger)
economic_events (global macro & corporate calendar)
incidents (operational & provider outages)
schema_migrations (applied migration versions & checksums)
```

## Point-in-Time Anti-Lookahead Indexing
- `ohlcv_bars`: Queries for a historical simulation date `T` filter strictly `bar_date <= T AND available_at <= T`.
- `fundamentals`: Queries filter `available_at <= T`, preventing future restatements or post-cutoff earnings from leaking into historical backtests.

## Migration & Rollback Strategy
- Forward migrations live in `src/server/db/migrations/NNN_*.sql`.
- Rollback scripts live in `src/server/db/migrations/NNN_*.down.sql`.
- Applied versions are tracked in `schema_migrations(version, applied_at, checksum)`.
- PostgreSQL 16 scale-out maps `TEXT` UUIDs to native `UUID`, timestamps to `TIMESTAMPTZ`, and `ohlcv_bars` to range-partitioned hypertables by `bar_date`.
