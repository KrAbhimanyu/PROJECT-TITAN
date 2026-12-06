# PROJECT TITAN — End-to-End Staging Validation Report (Milestone 16)

**Report Date (UTC):** 2026-12-06T15:26:31Z  
**Target Executed Against:** Local Production-Mode Server (`http://localhost:3000`) + Freshly Built `dist/` Bundle  
**Overall Section Status:** `VERIFIED` (Local Full-Stack E2E, Smoke & 143-Test Regression Suite) / `BLOCKED_EXTERNAL` (Live External Cloud Run Staging URL)

---

## 1. Automated E2E Validation Summary (`deploy/e2e-staging-validate.mjs`)

**Command:** `node deploy/e2e-staging-validate.mjs http://localhost:3000`  
**Result:** **`27/27 PASSED` (`0` failed)** in **`524 ms`**  
**Complemented By:** `node deploy/smoke-test.mjs http://localhost:3000` (**`12/12 PASSED`**) and `npm test` (**`22/22` test files, `143/143` tests PASSED** in `39.91 s`).

| # | Validation Check | HTTP / Outcome | Latency | Status |
| --- | --- | --- | --- | --- |
| 1 | Frontend Bundle Secret Scan (`dist/` — 3 files; zero server secrets, zero Gemini/SQL/JWT keys; public Firebase client identifier isolated) | `PASS` | `0 ms` | `VERIFIED` |
| 2 | SPA Root Delivery (`GET /`) | `200` | `49 ms` | `VERIFIED` |
| 3 | Health Liveness + Security Headers (`x-content-type-options: nosniff`, `referrer-policy`) | `200` | `8 ms` | `VERIFIED` |
| 4 | Health Readiness Probe (`GET /api/v1/health/ready`) | `200` | `32 ms` | `VERIFIED` |
| 5 | Build Metadata & Real-Money Broker Lock (`liveBrokerExecutionLocked: true`) | `200` | `4 ms` | `VERIFIED` |
| 6 | Auth Status Probe (`GET /api/v1/auth/status`) | `200` | `4 ms` | `VERIFIED` |
| 7 | RBAC Fail-Closed: Unauthenticated `/api/v1/admin/security/assessment/preflight` | `401` | `3 ms` | `VERIFIED` |
| 8 | RBAC Fail-Closed: Unauthenticated `/api/v1/ops/deployment-profile` | `401` | `3 ms` | `VERIFIED` |
| 9 | RBAC Fail-Closed: Unauthenticated `/api/v1/account/profile` | `401` | `4 ms` | `VERIFIED` |
| 10 | Risk Guardian AI Actor Hard Block (`x-titan-actor-type: AI_AGENT` -> `/api/v1/admin/beta/overview`) | `403` | `7 ms` | `VERIFIED` |
| 11 | Risk Guardian Status & Active Capital Protection Rules (`maxTradeRiskPct`, `maxDrawdownPct`) | `200` | `5 ms` | `VERIFIED` |
| 12 | All 7 Asset Classes Present in Instruments Catalog (`24` instruments across `7` asset classes) | `200` | `5 ms` | `VERIFIED` |
| 13 | Multi-Asset Analytics Engine (`inst-nasdaq-msft`) | `200` | `6 ms` | `VERIFIED` |
| 14 | Derivatives Implied Volatility Engine (Black-Scholes Newton-Raphson -> `impliedVolPct: 20.005%`, `converged: true`, `pricingError: 0`) | `200` | `9 ms` | `VERIFIED` |
| 15 | Wealth SIP Compounding Engine (`nominalCorpus: 249,673.88`, `realPurchasingPowerCorpus: 185,032.22`) | `200` | `10 ms` | `VERIFIED` |
| 16 | Wealth Capital Gains Tax Engine (`INDIA_FY2025_26`) | `200` | `7 ms` | `VERIFIED` |
| 17 | 20-Agent AI Orchestration Registry (`20` registered agents) | `200` | `5 ms` | `VERIFIED` |
| 18 | Company Intelligence Dossier & Canonical MIC (`XNAS`) | `200` | `212 ms` | `VERIFIED` |
| 19 | Peer Intelligence Matrix (`inst-nasdaq-msft`) | `200` | `81 ms` | `VERIFIED` |
| 20 | Portfolio Digital Twin Presets (`>= 6` Macro Scenarios) | `200` | `2 ms` | `VERIFIED` |
| 21 | Portfolio Digital Twin Live Stress Simulation (`rate-shock-200bps` on `port-global-core`) | `200` | `15 ms` | `VERIFIED` |
| 22 | Portfolios & Holdings Read Integrity (`port-global-core`, `8` holdings) | `200` | `5 ms` | `VERIFIED` |
| 23 | Paper-Trading Brokers Registry (Zero live-money execution brokers active) | `200` | `3 ms` | `VERIFIED` |
| 24 | Data Provenance Labeling (`SIMULATED_RESEARCH`, `isLiveAuthorized: false`) | `200` | `5 ms` | `VERIFIED` |
| 25 | Market-Data Licensing Matrix (Fail-Closed `HTTP 412` guard confirmed) | `200` | `2 ms` | `VERIFIED` |
| 26 | Compliance & Legal Matrix (`realMoneyBrokerExecutionDisabled: true`, `paymentCollectionDisabled: true`) | `200` | `3 ms` | `VERIFIED` |
| 27 | Commercial Plans Catalog (`billingActive: false`) | `200` | `2 ms` | `VERIFIED` |

---

## 2. Full Vitest Regression Coverage (`npm test`)

All **22 test files / 143 tests** passed on `2026-12-06T15:26:36Z` (`39.91 s`), covering:
- **Financial reference calculations across all 7 asset classes** (`milestone12FinancialRef.test.ts`, `financialValidation.test.ts`, `financeEngine.test.ts`, `multiAssetAndSpecialists.test.ts`).
- **20-Agent AI evaluation & 32-case adversarial/PIT harness** (`milestone12AgentEvaluation.test.ts`, `milestone14ProviderAndAiQuality.test.ts`, `milestone15ReleaseAndPilot.test.ts`).
- **Risk Guardian adversarial boundary tests** (`riskAdversarial.test.ts`, `riskAndExecution.test.ts`).
- **Authentication, scrypt hashing, session revocation, RBAC, rate limiting & audit immutability** (`milestone12Security.test.ts`, `securityAndRecovery.test.ts`, `productionOps.test.ts`).
- **Live Managed Cloud SQL PostgreSQL 18.6 integration & PostgreSQL forward/down migrations** (`cloudsqlIntegration.test.ts`, `postgresMigration.test.ts`).
- **End-to-end 14-workflow & load/latency tests** (`e2eWorkflows.test.ts`, `milestone12E2eAndReliability.test.ts` — observed `120` requests, Cloud SQL `p50 = 4.64 ms`, `p95 = 72.08 ms`).

---

## 3. External Staging Execution Gap

Because no external Cloud Run staging URL has been provisioned yet (`CLOUD_RUN_STAGING_DEPLOYMENT.md`), these 27 E2E checks are `VERIFIED` locally and `BLOCKED_EXTERNAL` against a public Cloud Run staging hostname. The identical script (`deploy/e2e-staging-validate.mjs`) is already wired into `.github/workflows/ci-cd-pipeline.yml` to execute automatically against both CI ephemeral servers and live Cloud Run staging revisions.
