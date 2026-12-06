# PROJECT TITAN — Production Deployment Architecture (Milestone 14)

**Status:** `VERIFIED` (Local runtime, Dockerfile, Cloud Run manifest, CI/CD workflow, health probes & smoke test) | `BLOCKED_EXTERNAL` (Actual Cloud Run staging/production deployment requires external GCP Workload Identity Federation & `gcloud` runner)

---

## 1. Environment Isolation Matrix

Implemented in `src/server/services/deploymentConfig.ts` (`resolveDeploymentEnvironment`, `getEnvironmentProfile`):

| Environment (`TITAN_ENV`) | Primary Database | Registration Default | Log Level | Secrets Source | Approval Gate |
|---|---|---|---|---|---|
| `local` | SQLite WAL (`./data/titan.db`) | `OPEN` | `debug` | Local `.env` (never prod secrets) | N/A |
| `test` | Ephemeral SQLite `:memory:` + PGlite / test Cloud SQL | `OPEN` | `debug` | Ephemeral CI env | Automatic CI |
| `staging` | Managed Cloud SQL PostgreSQL 18.6 (staging DB) | `INVITE_ONLY` | `info` | GCP Secret Manager (staging) | Automatic on `main` post-CI |
| `production` | Managed Cloud SQL PostgreSQL 18.6 (prod DB) | `INVITE_ONLY` | `warn` | GCP Secret Manager (prod) | **Mandatory Human Reviewer Approval** |

---

## 2. Hosting Architecture (Compatible With Existing Stack)

No unnecessary cloud migration or architectural rewrite was introduced. The deployment target maps directly onto the existing Node 22 + Express + Vite + Managed Cloud SQL PostgreSQL 18.6 + Firebase Auth stack:

| Layer | Selected Component | Rationale & Artifact |
|---|---|---|
| Web SPA + REST API | Google Cloud Run (gen2, `asia-southeast1`) serving compiled Vite `dist/` + Express `/api/v1/*` | Single container, scale-to-zero cost control, TLS/HTTPS managed at Google ingress (`Dockerfile`, `deploy/cloudrun-service.yaml`) |
| Relational Database | Managed Cloud SQL PostgreSQL 18.6 (`asia-southeast1`) | Already provisioned and verified at 47-table schema parity (`src/db/schema.ts`, `tests/cloudsqlIntegration.test.ts`) |
| Distributed Rate Limiting | Optional Redis (`REDIS_URL`) | Single-instance sliding-window rate limiter works out-of-the-box; add managed Memorystore Redis when scaling Cloud Run `maxScale > 1` |
| Backups & Object Storage | Cloud SQL automated daily backups + GCS bucket for SHA-256 checksummed logical snapshots | Verified locally via `VACUUM INTO` + SHA-256 sidecars (`observability.ts`, `opsAlerting.ts`) |
| Identity Provider | Firebase Google Sign-In + Server-side scrypt/Bearer sessions | Already integrated (`firebase-applet-config.json`, `auth.ts`) |
| Observability | Cloud Logging (JSON structured logs with `redactSensitiveObject`) + `/api/v1/ops/alerts` | Zero secrets/PII emitted |

---

## 3. CI/CD Pipeline & Zero-Downtime Rollback Procedure

Authored in `.github/workflows/ci-cd-pipeline.yml`:
1. **`ci-validate`:** Runs `npm run lint` (`tsc --noEmit`), `npm audit --audit-level=high`, `npm test` (21 suites including PostgreSQL forward/rollback migrations), `npm run build` (`vite build`), and boots an ephemeral local server to execute `node deploy/smoke-test.mjs`.
2. **`deploy-staging`:** Authenticates via GCP Workload Identity Federation (no long-lived JSON keys), deploys to `project-titan-staging`, and executes `node deploy/smoke-test.mjs` against staging. Fails cleanly if external GCP secrets are unconfigured.
3. **`deploy-production`:** Protected by GitHub `environment: production` (requiring manual human reviewer approval). Deploys candidate revision with `--no-traffic --tag rc-<sha>`, executes smoke verification against the tagged canary URL, and only then shifts traffic.
4. **Rollback:** Instant traffic split rollback via `gcloud run services update-traffic project-titan-prod --to-revisions <previous-rev>=100` paired with additive, backward-compatible SQL migrations (`.down.sql` verified in `tests/postgresMigration.test.ts`).

---

## 4. Production Health & Readiness Endpoints

| Endpoint | Purpose | Verified Live Response (`http://localhost:3000`) |
|---|---|---|
| `GET /api/v1/health/live` | Container liveness probe | `200 OK` (`12ms`) — `status: "ALIVE"` |
| `GET /api/v1/health/ready` | Deep readiness probe (SQLite, Cloud SQL config, provider adapters, reconciliation queue, AI service, auth) | `200 OK` (`25ms`) — returns `503` if any critical check fails; zero secrets/URIs exposed |
| `GET /api/v1/health/build` | Build version, API version, safety lock flags | `200 OK` — `liveBrokerExecutionLocked: true` |
| `GET /api/v1/ops/deployment-profile` | Admin-only environment isolation inspection | `200 OK` (`ADMIN`), `403` (`VIEWER`/`ANALYST`/AI) |

**Live Smoke Verification (`node deploy/smoke-test.mjs http://localhost:3000`):** **9/9 passed, 0 failed**, zero secret patterns detected.
