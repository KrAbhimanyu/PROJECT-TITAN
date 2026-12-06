# PROJECT TITAN — Milestone 15 Cloud Run Deployment Report

**Report Timestamp (UTC):** 2026-12-06T13:16:00Z  
**Staging Cloud Run Deployment Gate:** `BLOCKED_EXTERNAL` (No `gcloud`/`docker`/GCP deploy credentials in sandbox; staging URL NOT fabricated)  
**Production Cloud Run Deployment Gate:** `BLOCKED_EXTERNAL` (Requires explicit user approval + verified staging deployment)  
**Local Deployment Readiness & Smoke Verification:** `VERIFIED`

---

## 1. Status Classification by Deliverable

| Deliverable | Artifact / Verification | Status | Evidence |
|---|---|---|---|
| **Environment Separation (`local`, `development`, `test`, `staging`, `production`)** | `src/server/services/deploymentConfig.ts` | `VERIFIED` | Tested via `npm run lint`, `npm test`, and `GET /api/v1/health/build` (`1.15.0-pilot`) |
| **Cloud Run Staging Service Spec** | `deploy/cloudrun-service.yaml` | `IMPLEMENTED_NOT_EXECUTED` | Added `serviceAccountName`, `startupProbe`, `readinessProbe`, `livenessProbe`, Cloud SQL attachment, Secret Manager bindings (`GEMINI_API_KEY`, `DATABASE_URL`, `TITAN_JWT_SECRET`, `TITAN_ADMIN_PASSCODE`) |
| **Cloud Run Production Service Spec** | `deploy/cloudrun-production.yaml` | `IMPLEMENTED_NOT_EXECUTED` | Dedicated production spec (`minScale: 1`, `maxScale: 20`, `internal-and-cloud-load-balancing`, prod SA & Secret Manager refs) |
| **Least-Privilege IAM, Cloud SQL PITR & Monitoring Alerts** | `deploy/iam-and-monitoring.yaml` | `IMPLEMENTED_NOT_EXECUTED` | Scoped runtime roles (`cloudsql.client`, `secretmanager.secretAccessor`, `logging.logWriter`, `monitoring.metricWriter`), 7-day PITR config, 5 Cloud Monitoring alert policies |
| **CI/CD Workflow with Approval-Gated Production** | `.github/workflows/ci-cd-pipeline.yml` | `IMPLEMENTED_NOT_EXECUTED` | Added strict `npm audit --audit-level=high`, `verify-migrations.mjs`, `smoke-test.mjs`, `dr-restore-drill.mjs`, `--service-account`, `--add-cloudsql-instances`, `--set-secrets`, and manual production approval gate |
| **Pre-Deploy Migration Verification Script** | `deploy/verify-migrations.mjs` | `VERIFIED` | Executed `node deploy/verify-migrations.mjs`: `6/6` SQLite migrations, `0` checksum mismatches, `51` tables, `5/5` PG migration pairs |
| **Post-Deploy Smoke Test Script (12 Checks)** | `deploy/smoke-test.mjs` | `VERIFIED` | Executed `node deploy/smoke-test.mjs http://localhost:3000`: **12/12 passed, 0 failed**, `x-content-type-options: nosniff` verified, `401` RBAC verified, zero secret leaks |
| **Deterministic Rollback Script** | `deploy/rollback-cloudrun.sh` | `IMPLEMENTED_NOT_EXECUTED` | Traffic-shift rollback (`gcloud run services update-traffic`) + post-rollback smoke check |
| **Live Cloud Run Staging Deployment** | External GCP Project (`asia-southeast1`) | `BLOCKED_EXTERNAL` | Container lacks `gcloud`, `docker`, and GCP Workload Identity / deploy credentials |
| **Live Cloud Run Production Deployment** | External GCP Project (`asia-southeast1`) | `BLOCKED_EXTERNAL` | Requires explicit user authorization and verified staging release first |

---

## 2. Actual Local Verification Output

Command: `node deploy/verify-migrations.mjs`
- `[PASS] SQLite Migration Pairing: 6 up / 6 down files`
- `[PASS] PostgreSQL Migration Pairing: 5 up / 5 down files`
- `[PASS] SQLite PRAGMA integrity_check: {"integrity_check":"ok"}`
- `[PASS] SQLite Journal Mode WAL: {"journal_mode":"wal"}`
- `[PASS] SQLite All Forward Migrations Applied: 6/6 applied`
- `[PASS] SQLite Migration Checksum Integrity: 0 mismatch(es)`
- `[PASS] SQLite Table Count: 51 tables verified`

Command: `node deploy/smoke-test.mjs http://localhost:3000`
- **12/12 passed, 0 failed** (SPA root, `/api/v1/health/live`, `/api/v1/health/ready`, `/api/v1/health/build`, `/api/v1/health`, `/api/v1/ops/status`, `/api/v1/markets/provenance/inst-nasdaq-msft`, `/api/v1/markets/providers/adapters`, `/api/v1/research/company/inst-nasdaq-msft`, `/api/v1/portfolios/digital-twin/presets`, `/api/v1/commercial/plans`, and unauthenticated `/api/v1/ops/deployment-profile` -> `401`).

---

## 3. External Actions Required to Clear `BLOCKED_EXTERNAL`

1. Push repository to GitHub and configure Workload Identity Federation secrets (`GCP_WORKLOAD_IDENTITY_PROVIDER`, `GCP_PROJECT_ID`, `GCP_STAGING_DEPLOY_SA`, `GCP_STAGING_CLOUDSQL_CONNECTION`).
2. Provision least-privilege staging runtime SA (`titan-staging-runtime@<PROJECT_ID>.iam.gserviceaccount.com`) and Secret Manager secrets (`titan-staging-*`).
3. Execute `.github/workflows/ci-cd-pipeline.yml` staging job and archive the genuine Cloud Run HTTPS URL, live `smoke-test.mjs` log, and Cloud SQL connectivity verification.
4. Keep production deployment gated behind GitHub Environment required reviewers and explicit user authorization.
