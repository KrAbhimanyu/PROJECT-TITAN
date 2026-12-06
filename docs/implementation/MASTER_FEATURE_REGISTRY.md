# PROJECT TITAN — Master Feature Registry (Milestone 10 Verified)

**Last Audited (UTC):** 2026-12-06  
**Classification Key:** `VERIFIED` (independently tested & passing), `TESTED` (unit/integration tested with external service dependency), `IMPLEMENTED` (authored in repo, awaiting external runner/credentials), `BLOCKED` (intentionally locked or missing external license/toolchain).

| Module / Capability | Status | Evidence / Blocker |
|---|---|---|
| Multi-Asset Instrument Registry (24 instruments, 7 classes, 9 exchanges) | VERIFIED | `data/titan.db` + `GET /api/v1/instruments` |
| Decimal-Safe Financial Engine (`decimal.js`: Bonds, Black-Scholes, SIP, FX, Position Sizing, Fees, Corporate Actions, Leap/Timezone) | VERIFIED | `tests/financialValidation.test.ts` (16/16) + `tests/financeEngine.test.ts` (10/10) |
| Audited Jurisdiction Tax Rules (`INDIA_FY2024_25`, `INDIA_FY2025_26`, `US_FEDERAL_2025`) | VERIFIED | `tests/financialValidation.test.ts` + UI selector |
| Future Unverified Tax Years (`INDIA_FY2026_27`, `US_FEDERAL_2026`) | BLOCKED (Intentional) | Explicitly returns `BLOCKED_UNVERIFIED_RULE` (`INDIA_FY2026_27` returns `null`) until authoritative statutory rules are verified |
| Independent Risk Guardian (13 Hard-Veto Controls + Kill Switch + Capital Preservation) | VERIFIED | `tests/riskAdversarial.test.ts` (4/4) + `tests/riskAndExecution.test.ts` (5/5) |
| Exact-Order SHA-256 Approval Workflow (Single-Use Atomic CAS, Expiry, Mutation Check) | VERIFIED | `tests/riskAdversarial.test.ts` |
| Broker Timeout Non-Retry Reconciliation Queue | VERIFIED | `broker_reconciliation_queue` + `POST /api/v1/orders/reconcile-timeout` |
| Live Real-Money Broker Order Submission (Zerodha / Upstox / IBKR / Alpaca) | BLOCKED (Intentional) | Deterministically blocked pending official OAuth credentials, licensed real-time feeds, and compliance clearance |
| SQLite WAL + Migration 002 (Audit Immutability Triggers, Telemetry, DQ, Reconciliation) | VERIFIED | Live `data/titan.db` + `tests/securityAndRecovery.test.ts` |
| PostgreSQL 16+ Native Schema, Triggers, RLS, EXPLAIN & SQLite Data Migration | VERIFIED (Embedded PG) / BLOCKED (Remote Cluster) | `tests/postgresMigration.test.ts` (8/8 on PGlite PG 19.0); requires external `DATABASE_URL` for remote cluster cutover |
| Multi-Agent AI Brain (`gemini-4-hydrogen`, Search Grounding, 25s Timeout, Telemetry) | TESTED | `tests/aiAndMarketData.test.ts` (5/5) + `GET /api/v1/ai/audit` (7 live orchestrator, 2 dedicated endpoints, 6 deterministic engines, 5 contract-only) |
| Market Data Readiness Registry & Data Quality Engine | VERIFIED | `GET /api/v1/markets/readiness` + `tests/aiAndMarketData.test.ts` |
| Live Licensed Exchange Data Feeds (NSE/BSE/NYSE/NASDAQ) | BLOCKED | Unconfigured commercial vendor licenses; platform transparently displays `SIMULATED_RESEARCH` |
| Security Hardening (Scrypt Auth, Session Revocation, RBAC, AI Isolation, SSRF/Redirect/Upload Guards, Strict CORS, Audit Immutability, 0 High CVEs) | VERIFIED | `tests/securityAndRecovery.test.ts` (7/7), `bun audit` (0 vulns), `ZERO_SECRETS_IN_DIST` |
| Observability Metrics & Atomic SQLite Backup/Restore (`VACUUM INTO`) | VERIFIED | `GET /api/v1/metrics` + `tests/securityAndRecovery.test.ts` |
| Native Android App (Kotlin/Compose/Retrofit/Room/Keystore) & GitHub Actions CI | IMPLEMENTED / BLOCKED (Local Container) | Complete under `android/` + `.github/workflows/android-ci.yml`; local container lacks JDK 17 / Android SDK |
