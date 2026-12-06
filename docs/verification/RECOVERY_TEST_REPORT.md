# PROJECT TITAN — Observability, Failure Simulation & Recovery Report

**Verification Suites:** `tests/securityAndRecovery.test.ts` (Task 9: 2/2 PASSED), `tests/riskAdversarial.test.ts` (Broker Timeout Reconciliation: PASSED), live `GET /api/v1/metrics` (HTTP 200 verified)

---

## 1. Observability & Telemetry Capabilities Verified

| Telemetry Pillar | Implementation | Verified Evidence |
|---|---|---|
| **Request Tracing** | Unique UUID `X-Request-Id` attached to every HTTP response, error envelope, and immutable `audit_logs` record | Live `curl -D - /api/v1/health` returned `X-Request-Id` header |
| **Runtime Metrics Endpoint** | `GET /api/v1/metrics` returns uptime, `httpRequestsTotal`, `httpErrorsTotal`, `riskVetoesTotal`, `aiCallsTotal`, `aiErrorsTotal`, `databaseIntegrity`, `riskDecisionsByStatus`, `aiTelemetry`, `dataQualityEventsCount`, `pendingBrokerReconciliations`, and `modelsWithDriftAlert` | Live `GET /api/v1/metrics` returned `databaseIntegrity: "ok"`, `modelsWithDriftAlert: 1` |
| **AI Latency, Cost & Failure Telemetry** | `ai_telemetry` table records `agent_id`, `model_version`, `latency_ms`, `prompt_tokens`, `completion_tokens`, `estimated_cost_usd`, and status (`SUCCESS`, `TIMEOUT`, `PROVIDER_ERROR`, `INJECTION_SANITIZED`, `PERMISSION_DENIED`) with 25s timeout guard | Verified via `src/server/services/observability.ts` & `aiBrain.ts` |
| **Data Quality Alerting** | `data_quality_events` table + `GET /api/v1/markets/readiness` audit reports | Verified via `tests/aiAndMarketData.test.ts` & live HTTP 200 |

---

## 2. Controlled Failure & Disaster Recovery Simulations

| Simulation | Executed Test Procedure | Observed Result |
|---|---|---|
| **Primary SQLite Database Destruction & Restoration** | 1. Seeded temp primary DB (`primary.db`). 2. Executed `backupAndVerifySqlite(db, backup.db)` using atomic `VACUUM INTO` + SHA-256 digest + independent read-only `PRAGMA integrity_check`. 3. Closed and deleted `primary.db` (`fs.unlinkSync`). 4. Restored from `backup.db` and verified `PRAGMA integrity_check === 'ok'` and exact `holdings` & `audit_logs` row parity. | **PASS** — 100% ledger parity restored |
| **Broker Gateway Timeout After Submission** | Enqueued `TIMEOUT_RECONCILIATION_REQUIRED` via `recordBrokerTimeoutForReconciliation()`. Verified approval expired (`autoRetryPermitted: false`), blind retry threw error, and `reconcileBrokerTimeoutOrder()` resolved `FILLED` -> `RECONCILED_FILLED` (`safeToSubmitNewOrder: false`). | **PASS** — Zero duplicate order risk |
| **Database Transaction Failure Rollback** | Executed PostgreSQL `BEGIN` -> debit `portfolios.cash_usd` -> `ROLLBACK` in `tests/postgresMigration.test.ts`. | **PASS** — Exact pre-transaction balance preserved |
| **AI Provider Timeout / Unavailable** | `withTimeout(promise, 25_000)` catches timeout, logs `TIMEOUT` in `ai_telemetry`, and returns HTTP `503 AI_PROVIDER_ERROR` without fabricating advice. | **PASS** — Fail-closed verified |
