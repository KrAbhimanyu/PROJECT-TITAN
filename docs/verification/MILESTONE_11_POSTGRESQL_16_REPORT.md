# PROJECT TITAN — Milestone 11 Real PostgreSQL Verification Report

**Date:** 2026-12-05  
**Target Instance:** Managed Google Cloud SQL PostgreSQL (`ai-studio-e58d3ff9`, region `asia-southeast1`, project `double-sky-gds98`)  
**Engine Reported by `SELECT version()`:** `PostgreSQL 18.6 on x86_64-pc-linux-gnu, compiled by Debian clang version 12.0.1, 64-bit`  
**Database Name:** `cloud_sql_development_database`  
**Primary Runtime Compatibility:** Existing SQLite WAL (`data/titan.db`) preserved 100% untouched alongside Cloud SQL PostgreSQL parity.

---

## 1. Real PostgreSQL Capabilities Verified (`tests/cloudsqlIntegration.test.ts`)

| Verification Area | Method Executed | Result |
| :--- | :--- | :--- |
| **Real Connection Pooling** | `pg.Pool` Object Method (`SQL_HOST`, `SQL_USER`, `SQL_PASSWORD`, `SQL_DB_NAME`, `max: 10`, `connectionTimeoutMillis: 15000`, `ssl: false`) | **VERIFIED** (0 startup probes, idle error listener active) |
| **Drizzle ORM Schema Push** | `src/db/schema.ts` + `src/db/drizzle.config.ts` pushed via `cloudsql.UpdateSchema` | **VERIFIED** (`[✓] Changes applied`) |
| **Exact Schema Parity (SQLite vs Cloud SQL)** | `verifySqlitePostgresSchemaParity()` comparing `sqlite_master` and live `pg_tables` | **VERIFIED** (33/33 tables exact match; 0 missing, 0 extra) |
| **Separate Database Role Isolation** | Connected as `SQL_USER` (app role) vs `SQL_ADMIN_USER` (`ai_studio_admin`) | **VERIFIED** (`SQL_USER` rejected on `ALTER TABLE` DDL; `SQL_ADMIN_USER` permitted) |
| **Multi-Tenant Row-Level Security (RLS)** | Enabled `portfolios_tenant_isolation` policy; queried via non-owner `SQL_USER` with `set_config('app.current_tenant_id', ...)` | **VERIFIED** (`tenant-a` sees only `port-rls-a`; `tenant-b` sees only `port-rls-b`) |
| **Immutable Audit Log Trigger** | Installed `trg_audit_logs_immutable` (`BEFORE UPDATE OR DELETE`) on Cloud SQL `audit_logs` | **VERIFIED** (both `UPDATE` and `DELETE` fail with `AUDIT_LOG_IMMUTABLE`) |
| **ACID Financial Rollback** | `BEGIN` -> debit `cash_usd` -> `ROLLBACK` on `portfolios` | **VERIFIED** (exact `$100,000.0000` balance preserved) |
| **Concurrent Pooled Transactions** | 5 parallel `pg.Pool` clients running `SELECT ... FOR UPDATE` + `$500` debit + `COMMIT` via `Promise.all` | **VERIFIED** (exact `$7,500.0000` final balance; zero lost updates) |
| **SQLite -> Cloud SQL Data Transfer** | Atomic `migrateSqliteDataToPostgres(sqlite, appPg)` + Drizzle ORM typed `eq(schema.instruments.exchangeCode, 'NSE')` query | **VERIFIED** (9 exchanges, 24 instruments, 8 holdings transferred; SQLite row counts unchanged) |
| **Logical Backup & Restore** | SHA-256 checksummed JSON snapshot export -> row deletion -> verified checksum restore | **VERIFIED** (`$88,123.4500` restored identically) |
| **Forward Migration & Rollback (`.down.sql`)** | Verified via `tests/postgresMigration.test.ts` on embedded PostgreSQL engine (8/8 passing) | **VERIFIED** (full DDL up/down cycle verified without destroying live Cloud SQL tables) |

---

## 2. Explicit Scope Note
Cloud SQL Developer Edition provisioned **PostgreSQL 18.6** (fully backward-compatible with PostgreSQL 16 syntax, NUMERIC precision, JSONB, RLS, and PL/pgSQL triggers). Both `tests/cloudsqlIntegration.test.ts` (real managed Cloud SQL PostgreSQL) and `tests/postgresMigration.test.ts` (embedded PGlite full up/down rollback verification) pass 100%.
