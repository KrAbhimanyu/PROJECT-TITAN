# PROJECT TITAN — Milestone 13: Production Operations, Alerting & Disaster Recovery

**Date:** 2026-04-06  
**Code Modules:**  
- `src/server/services/opsAlerting.ts`  
- `src/server/routes/apiV1.ts` (`GET /api/v1/ops/status`, `GET /api/v1/ops/alerts`, `GET /api/v1/status/services`)

---

## 1. Actionable Operational Alert Evaluator

`evaluateOperationalAlerts()` continuously evaluates 9 operational domains without exposing PII, passwords, or secrets in alert payloads:

| Domain | Condition Checked | Severity Thresholds |
| :--- | :--- | :--- |
| **Database Availability** | SQLite WAL connectivity (`SELECT 1`) & Cloud SQL configuration check | `CRITICAL` on query failure |
| **Cache / Queue (Redis)** | Presence of `REDIS_URL` | `INFO` when running in-memory single-process fallback (explicitly reported) |
| **HTTP 5xx Error Rate** | `httpErrorsTotal / httpRequestsTotal` (when >=10 requests) | `WARNING` >= 2%, `CRITICAL` >= 5% |
| **Authentication Spikes** | Sliding 15-minute failed login counter (`getRecentAuthFailureCount`) | `WARNING` >= 5, `CRITICAL` >= 15 (zero emails/credentials logged) |
| **AI Daily Cost Budget** | `checkAiDailyCostBudget(db)` vs `AI_DAILY_COST_CAP_USD` | `WARNING` >= 80%, `CRITICAL` >= 100% |
| **Risk Guardian Integrity** | Emergency kill switch and capital preservation status | `WARNING` when kill switch active |
| **Market-Data Providers & Freshness** | Adapter health metrics + `auditMarketDataQuality` on sampled instruments | `CRITICAL` degraded adapter; `WARNING` stale/quality anomalies |
| **Paper-Trading Reconciliation** | Pending items in `broker_reconciliation_queue` | `WARNING` when backlog > 0 |
| **Backup Archive** | Presence of verified snapshots in `data/backups/` | `INFO` if local archive empty |

---

## 2. In-App Service Availability (`GET /api/v1/ops/status` & `GET /api/v1/status/services`)

Exposes safe, non-sensitive service availability to beta users covering Core Web API, SQLite WAL, Managed Cloud SQL PostgreSQL, Market Data Engine (`SIMULATED_ONLY`), AI Research Brain, Independent Risk Guardian, Redis (`UNCONFIGURED` in single-node dev), and Live Broker Execution (`LOCKED_SAFETY_POLICY`).

---

## 3. Backup, Checksum Verification & Recovery

- `createVerifiedLogicalBackup(db, outputDir)` produces a JSON snapshot of critical non-secret operational tables (`portfolios`, `holdings`, `risk_rules`, `watchlists`, `beta_config`, `feature_flags`, `research_reports`) accompanied by a `.sha256` integrity sidecar file.
- Automated backup/restore verification is tested in `tests/milestone13BetaAndOps.test.ts` (SQLite logical checksum), `tests/productionOps.test.ts` (SQLite online backup & restore across restarts), and `tests/cloudsqlIntegration.test.ts` (live Cloud SQL PostgreSQL 18.6 checksummed snapshot & restore).
- Rollback and clean re-application of PostgreSQL migrations (`003` -> `002` -> `001` -> forward) is verified in `tests/postgresMigration.test.ts`.
