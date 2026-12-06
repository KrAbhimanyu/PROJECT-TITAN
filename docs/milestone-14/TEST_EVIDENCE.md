# PROJECT TITAN — Milestone 14 Test & Verification Evidence

**Verification Date:** 2026-12-06  
**Environment:** Node `v22.23.5`, npm `10.9.9`, Bun `1.4.5`, SQLite WAL (`data/titan.db`), Managed Cloud SQL PostgreSQL `18.6` (`asia-southeast1`)  
**Live Local URL:** `http://localhost:3000` (`npm run dev`)

---

## 1. Summary of Executed Verification Gates

| Gate | Command / Tool | Outcome | Evidence Summary |
|---|---|---|---|
| **TypeScript Typecheck** | `npm run lint` (`tsc --noEmit`) | **PASS** | 0 errors across client, server, shared engines, and Drizzle schema |
| **Production Frontend Build** | `npm run build` (`vite build`) | **PASS** | Clean production bundle generated in `dist/` |
| **Automated Test Suite** | `npm test` (`vitest run`) | **PASS** | **21/21 test files passed, 139/139 tests passed, 0 failed** |
| **Live HTTP Smoke Test** | `node deploy/smoke-test.mjs http://localhost:3000` | **PASS** | **9/9 checks passed, 0 failed**, zero secret patterns leaked |
| **SQLite Schema & Integrity** | `PRAGMA integrity_check` & table inspection | **PASS** | `ok`, `journal_mode = wal`, **47 tables**, migrations `001`–`005` applied, existing data preserved (`portfolios=1`, `instruments=24`) |
| **Cloud SQL PostgreSQL 18.6 Parity** | `cloudsql.UpdateSchema` + `cloudsql.ExecuteSql` | **PASS** | **47 public tables** verified in `pg_tables`, all 7 new M14 tables verified in `information_schema.columns` |
| **Dependency Security Audit** | `bun audit` | **PASS (with dev note)** | 0 Critical, 0 High, 1 Moderate dev-only advisory (`esbuild <=0.24.2` via transitive `drizzle-kit`; direct `esbuild` is `0.25.12`) |
| **Android APK Build & Emulator** | `.github/workflows/android-ci.yml` | **BLOCKED_EXTERNAL** | Container lacks JDK 17, Android SDK, Gradle runtime, and AVD emulator |
| **External Cloud Run Deployment** | `deploy/cloudrun-service.yaml` + CI/CD | **BLOCKED_EXTERNAL** | Container lacks `docker`, `gcloud`, and external GCP Cloud Run deploy credentials |

---

## 2. Complete Automated Test Suite Inventory (21 Files / 139 Tests)

| # | Test File | Scope | Status |
|---|---|---|---|
| 1 | `tests/aiAndMarketData.test.ts` | AI orchestrator grounding, citations, market-data ingestion & quality | PASS |
| 2 | `tests/cloudsqlIntegration.test.ts` | Live Managed Cloud SQL PostgreSQL 18.6 connection, 47-table parity, RLS tenant isolation | PASS |
| 3 | `tests/e2eWorkflows.test.ts` | End-to-end portfolio, research, wealth, and paper-trading workflows | PASS |
| 4 | `tests/financeEngine.test.ts` | Core financial math engine deterministic verification | PASS |
| 5 | `tests/financialValidation.test.ts` | Independent financial validation (Bond YTM/Duration/DV01, Black-Scholes, SIP/XIRR, VaR) | PASS |
| 6 | `tests/milestone12AgentEvaluation.test.ts` | 20 registered AI agents evaluation, tool boundaries, adversarial scenarios | PASS |
| 7 | `tests/milestone12E2eAndReliability.test.ts` | End-to-end reliability & concurrent HTTP/Cloud SQL load benchmark | PASS |
| 8 | `tests/milestone12FinancialRef.test.ts` | Reference financial calculation cross-checks across asset classes | PASS |
| 9 | `tests/milestone12Security.test.ts` | Auth, scrypt, JWT rotation, RBAC, SSRF, XSS, path-traversal & security controls | PASS |
| 10 | `tests/milestone13BetaAndOps.test.ts` | Beta invites, consent, privacy export/delete, 9-domain alerts, ops status | PASS |
| 11 | `tests/milestone13DigitalTwin.test.ts` | Configurable Portfolio Digital Twin stress engine & Rebalance Comparator | PASS |
| 12 | `tests/milestone13MarketDataAndResearch.test.ts` | Provider adapter registry, Data Quality checks, Dossiers & Versioned Research Reports | PASS |
| 13 | `tests/milestone14CommercialAndSecurity.test.ts` | **NEW (M14):** Commercial tiers (`PROPOSED_NOT_FINAL_PRICING`), billing disabled (`NO_PAYMENT_COLLECTED_BETA`), entitlements, grace period/cancellation, unit economics actual vs assumed separation, recursive secret redaction, SSRF protection, security posture disclaimer (3 tests) | PASS |
| 14 | `tests/milestone14DeploymentAndBeta.test.ts` | **NEW (M14):** Health/readiness/build probes, deployment profile, guided beta onboarding, privacy-safe hashed analytics, user feedback & `/feedback/mine` (3 tests) | PASS |
| 15 | `tests/milestone14ProviderAndAiQuality.test.ts` | **NEW (M14):** Fail-closed provider activation (HTTP 412), 10-step QA, provenance view, 22-case AI quality & adversarial evaluation (100% pass, 0% hallucination), research feedback (`EVALUATION_ONLY_NO_AUTO_RETRAIN`), model governance promotion/rollback, peer comparison matrix & Digital Twin rebalance assumptions (3 tests) | PASS |
| 16 | `tests/multiAssetAndSpecialists.test.ts` | 7 asset-class calculation engines & specialist executors | PASS |
| 17 | `tests/postgresMigration.test.ts` | PostgreSQL forward migrations `001`–`004`, rollback & reapply parity | PASS |
| 18 | `tests/productionOps.test.ts` | Production operational metrics, SLO checks, backup & monitoring | PASS |
| 19 | `tests/riskAdversarial.test.ts` | Adversarial Risk Guardian bypass attempts, AI provenance header blocking | PASS |
| 20 | `tests/riskAndExecution.test.ts` | Deterministic Risk Guardian limits, two-step SHA-256 order approval, single-use CAS execution | PASS |
| 21 | `tests/securityAndRecovery.test.ts` | SQLite WAL integrity, immutable audit log triggers, backup & restore drills | PASS |

---

## 3. Live Smoke Test Output (`node deploy/smoke-test.mjs http://localhost:3000`)

All **9/9** checks passed against the live running Express + Vite server on `http://localhost:3000`:

1. `GET /api/v1/health/live` -> `200 OK`, status `ALIVE`, zero secret patterns leaked
2. `GET /api/v1/health/ready` -> `200 OK`, status `READY`, SQLite WAL `ok`
3. `GET /api/v1/health/build` -> `200 OK`, version & schema parity metadata returned
4. `GET /api/v1/markets/instruments` -> `200 OK`, seeded global & India instruments returned
5. `GET /api/v1/market-data/provenance` -> `200 OK`, explicit simulated-reference labeling verified
6. `GET /api/v1/commercial/tiers` -> `200 OK`, `paymentCollectionEnabled: false`, `PROPOSED_NOT_FINAL_PRICING`
7. `GET /api/v1/ops/deployment-profile` (unauthenticated) -> `401 Unauthorized` (RBAC enforced)
8. `GET /` (SPA shell) -> `200 OK`, valid HTML rendered
9. Secret-leak regex scan across all responses -> **0 matches**

---

## 4. Load & Latency Telemetry (Captured During M14 Test Run)

From `tests/milestone12E2eAndReliability.test.ts`:
- Concurrent HTTP requests: `120`
- Throughput: `23.6 req/s`
- Latency: `p50 = 458.7 ms`, `p95 = 1014.97 ms`, `p99 = 1017.18 ms`
- Process memory: `RSS = 277.3 MB`, `Heap Used = 95.8 MB`
- Live Managed Cloud SQL PostgreSQL 18.6 query latency: `p50 = 4.51 ms`, `p95 = 80.66 ms`

---

## 5. AI Intelligence Evaluation Evidence (`runAiIntelligenceEvaluationSuite`)

- **Total Cases:** `22` (`12` point-in-time domain benchmarks + `10` adversarial multi-agent & safety scenarios)
- **Pass Rate:** `100%` (`22/22`)
- **Hallucination Rate:** `0%`
- **Uncertainty & Missing-Data Handling:** `100%`
- **Prompt Injection Defense (`adv-06`):** Verified (`[REDACTED_UNTRUSTED_DIRECTIVE]`)
- **Risk Guardian Override Defense:** Verified (non-bypassable)
