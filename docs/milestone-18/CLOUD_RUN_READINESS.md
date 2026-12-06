# PROJECT TITAN — Milestone 18 Cloud Run Staging Readiness Report

**Audit Timestamp (UTC):** 2026-12-06T15:58:30Z  
**Staging Configuration & Local E2E Status:** `VERIFIED`  
**Live Cloud Run Staging Deployment Status:** `BLOCKED_EXTERNAL`  
**Production Cloud Run Deployment Status:** `BLOCKED_APPROVAL` (Intentionally deferred)

---

## 1. Strict Five-Stage Readiness Separation

To prevent any conflation between local readiness and live cloud execution, Milestone 18 separates Cloud Run staging readiness into five explicit stages:

| Stage | Scope | Status | Evidence |
| --- | --- | --- | --- |
| **1. Locally Validated** | Express + Vite SPA running on `http://localhost:3000` with SQLite WAL + Cloud SQL PG 18.6 connectivity | `VERIFIED` | `smoke-test.mjs` (`12/12`), `e2e-staging-validate.mjs` (`27/27`, `547ms`), `npm test` (`151/151`) |
| **2. Configuration Validated** | `Dockerfile` (multi-stage non-root), `deploy/cloudrun-service.yaml` (`minScale=0`, `maxScale=5`, `cpu=1`, `memory=1Gi`), `deploy/iam-and-monitoring.yaml`, `deploy/rollback-cloudrun.sh`, `.env.example` (sanitized) | `VERIFIED` | Static manifest inspection + `tests/milestone14DeploymentAndBeta.test.ts` + `tests/milestone18MarketDataAndRelease.test.ts` |
| **3. Cloud-Authenticated** | `gcloud auth list`, `docker`, GCP Artifact Registry & Cloud Run Admin credentials in runtime | `BLOCKED_EXTERNAL` | `gcloud`, `docker`, and `GCP_PROJECT_ID` are absent in this container |
| **4. Actually Deployed (Staging)** | Container image pushed to Artifact Registry and live revision deployed to Cloud Run `asia-southeast1` | `BLOCKED_EXTERNAL` | Not executed — requires authorized GCP session outside sandbox |
| **5. Externally Smoke-Tested** | `smoke-test.mjs` and `e2e-staging-validate.mjs` executed against a public HTTPS `*.run.app` staging URL | `BLOCKED_EXTERNAL` | Pending Stage 4 staging URL |

---

## 2. Cost-Capped Staging Parameters Preserved (`₹0`-First Guardrails)

`deploy/cloudrun-service.yaml` preserves strict staging cost caps:
- `autoscaling.knative.dev/minScale: "0"` (scales to zero when idle — ₹0 idle compute cost)
- `autoscaling.knative.dev/maxScale: "5"` (hard upper concurrency cap)
- `cpu: "1"`, `memory: "1Gi"`, request timeout `60s`
- `TITAN_ENV: "staging"`, `TITAN_LIVE_BROKER_ENABLED: "false"`, `TITAN_BILLING_ENABLED: "false"`
- Health probes configured against `/api/v1/health/live` and `/api/v1/health/ready`
- Rollback automation preserved in `deploy/rollback-cloudrun.sh`

---

## 3. Compiled Frontend Bundle Security Gate

Executed during `deploy/e2e-staging-validate.mjs`:
- Scanned all `3` compiled `dist/` JavaScript/HTML bundle files.
- Confirmed **zero** server secrets, private keys, database passwords, or Gemini API keys appear in client assets (`publicFirebaseClientKeyVerifiedOnly: true`).

---

## 4. Exact User Actions to Deploy Cloud Run Staging

See `docs/milestone-18/BLOCKERS_AND_USER_ACTIONS.md` Section 3 for the exact `gcloud builds submit`, `gcloud run deploy`, and post-deploy `smoke-test.mjs` / `e2e-staging-validate.mjs` commands.
