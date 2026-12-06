# PROJECT TITAN — Milestone 10 Baseline Audit Report

**Audit Date (UTC):** 2026-12-06  
**Scope:** Independent repository, runtime, database, security, AI, Risk Guardian, and Android baseline inspection prior to Milestone 10 hardening.

---

## 1. Runtime & Environment Verification

| Subsystem | Inspected Reality | Status |
|---|---|---|
| Node.js Runtime | `v22.23.5` running `tsx server.ts` on port `3000` | VERIFIED |
| Live HTTP Health (`GET /api/v1/health`) | HTTP 200 OK; 24 seeded instruments across 7 asset classes and 9 exchanges | VERIFIED |
| Existing SQLite Database | `data/titan.db` in WAL mode (`001_initial_schema` applied `2026-12-06T05:26:06.589Z`); preserved intact across Migration `002_hardening_and_audit_immutability` (`2026-12-06T05:48:28.929Z`) | VERIFIED |
| PostgreSQL Local Daemon (`psql` / `postgres`) | Not installed in container; verified via real embedded PostgreSQL engine (`@electric-sql/pglite` — PostgreSQL 19.0) + production `pg.Pool` adapter | TESTED / EXTERNAL_DB_PENDING |
| Java / Gradle / Android SDK | Not installed in container (`java`, `javac`, `gradle` unavailable) | BLOCKED (CI Configured) |

---

## 2. Baseline Findings & Remediations Executed in Milestone 10

1. **Duplicate Idempotency Key Crash (FIXED):** Baseline `requestOrderApproval` correctly triggered Risk Guardian Control 3 (`DUPLICATE_IDEMPOTENCY_KEY`), then crashed with `SqliteError: UNIQUE constraint failed: order_approvals.idempotency_key` upon insert. Remediated in `src/server/services/executionService.ts` to skip duplicate insertion, write `ORDER_APPROVAL_DUPLICATE_BLOCKED` to `audit_logs`, and return `REJECTED` cleanly.
2. **TOCTOU Risk on Approval Execution (FIXED):** Baseline `executeApprovedOrder` checked `approval.status` outside the SQLite transaction. Remediated with atomic CAS (`UPDATE order_approvals SET status = 'EXECUTED' WHERE approval_id = ? AND status = 'PENDING_CONFIRMATION'`) inside `db.transaction()` plus explicit balance/holding settlement checks.
3. **Database-Level Audit Immutability Missing (FIXED):** Added SQLite `BEFORE UPDATE` / `BEFORE DELETE` abort triggers in Migration `002_hardening_and_audit_immutability.sql` and native PostgreSQL `trg_audit_logs_immutable` trigger in `001_initial_schema.pg.sql`.
4. **Tax Rule Audit Gaps (FIXED):** Preserved historical India `FY 2024–25` & verified `FY 2025–26` (Finance (No. 2) Act 2024), explicitly marked `INDIA_FY2026_27` as `BLOCKED_UNVERIFIED_RULE` (`null` estimate), added filing-status-configurable `US_FEDERAL_2025` (IRS Rev. Proc. 2024-40), and marked `US_FEDERAL_2026` as `BLOCKED_UNVERIFIED_RULE`.
5. **AI Agent Transparency (FIXED):** Audited all 20 specialist agents honestly in `src/server/services/agentContracts.ts` and `GET /api/v1/ai/audit`: 7 executable in live Gemini orchestrator, 2 executable via dedicated endpoints, 6 backed by deterministic TypeScript/SQL engines, and 5 explicitly labelled `METADATA_CONTRACT_ONLY`.
6. **HTTP Hardening & AI Isolation (FIXED):** Mounted `securityHeadersMiddleware`, `strictCorsMiddleware` (zero wildcard `*` on authenticated routes), and `blockAiActorOnProtectedDomain` on `/api/v1/risk/*` and `/api/v1/orders/*`.

---

## 3. Feature-Level Evidence Matrix

| Feature Area | Classification | Evidence Source |
|---|---|---|
| Multi-Asset Financial Engine (`decimal.js`) | VERIFIED | `tests/financeEngine.test.ts` (10/10) + `tests/financialValidation.test.ts` (16/16) |
| Risk Guardian (13 Controls + Exact-Order Hash + Timeout Recon) | VERIFIED | `tests/riskAndExecution.test.ts` (5/5) + `tests/riskAdversarial.test.ts` (4/4) |
| SQLite WAL + Migration 002 + Backup/Restore | VERIFIED | Live `data/titan.db` + `tests/securityAndRecovery.test.ts` |
| PostgreSQL Schema, Migrations, Triggers, RLS, Data Migration | VERIFIED (Embedded PG) / BLOCKED (Remote Cluster) | `tests/postgresMigration.test.ts` (8/8 on PGlite PG 19.0) |
| AI Multi-Agent Orchestrator (`gemini-4-hydrogen`) & Evaluation | TESTED | `tests/aiAndMarketData.test.ts` (5/5) + `GET /api/v1/ai/audit` |
| Live Licensed Exchange Feeds (NSE/BSE/NYSE/NASDAQ) | BLOCKED | Requires paid commercial vendor agreements & API secrets |
| Live Real-Money Broker Order Submission | BLOCKED (Intentional) | Deterministically locked across backend, Web UI, and Android repository |
| Native Android APK Compilation | BLOCKED (Local Container) | Complete Gradle project + `.github/workflows/android-ci.yml`; no local JDK/SDK |
