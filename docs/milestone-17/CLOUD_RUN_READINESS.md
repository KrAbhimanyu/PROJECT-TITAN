# PROJECT TITAN — Cloud Run Staging Readiness Report (Milestone 17)

**Report Timestamp (UTC):** `2026-12-06T15:39:30Z`  
**Overall Task Classification:** `VERIFIED` (Manifests, Dockerfile, IAM Policy & Cost Cap Alignment) / `BLOCKED_EXTERNAL` (GCP Project Auth, WIF, Secret Manager Inspection & Live Staging Deployment) / `NOT_APPLICABLE` (Production Deployment)

---

## 1. GCP Environment & Credential Boundary Check

| Check | Observed Result | Classification |
| --- | --- | --- |
| `gcloud` CLI & `docker` daemon | `NOT_FOUND` in container | `BLOCKED_EXTERNAL` |
| GCP deployment env vars (`GOOGLE_APPLICATION_CREDENTIALS`, `GCP_PROJECT_ID`, `GOOGLE_CLOUD_PROJECT`, `GCP_WIF_PROVIDER`) | All `false` (checked boolean presence only; zero credentials printed) | `BLOCKED_EXTERNAL` |
| Live GCP IAM, Workload Identity Federation (WIF) pool & Secret Manager inspection | Unavailable without authenticated GCP API access | `BLOCKED_EXTERNAL` |
| Cloud Run staging deployed (`project-titan-staging`)? | **NO** — stopped at external permission & spending approval boundary (AI Studio internal preview URLs are sandbox endpoints, not an independently deployed GCP staging service) | `BLOCKED_EXTERNAL` |
| Production deployment (`project-titan-prod`) | Explicitly prohibited in Milestone 17 | `NOT_APPLICABLE` |

---

## 2. Verified Manifests, Container & IAM Posture

Independently audited `Dockerfile`, `deploy/cloudrun-service.yaml`, `deploy/iam-and-monitoring.yaml`, `deploy/rollback-cloudrun.sh`, and `.github/workflows/ci-cd-pipeline.yml`:

1. **Manifest Cost-Cap Alignment Fix Applied in Milestone 17:**
   - Updated `deploy/cloudrun-service.yaml` from `maxScale: "10"`, `cpu: "2"`, `TITAN_BUILD_VERSION: "1.15.0-pilot"` to `minScale: "0"`, `maxScale: "5"`, `cpu: "1"`, `memory: "1Gi"`, `TITAN_BUILD_VERSION: "1.17.0-staging"` so it matches `.github/workflows/ci-cd-pipeline.yml` identically.
2. **Multi-Stage Non-Root Container (`Dockerfile`):**
   - `node:22-slim` two-stage build (`npm run lint && npm run build`), drops root to dedicated `titan` user, exposes port `3000`, includes `/api/v1/health/live` healthcheck.
3. **Least-Privilege IAM (`deploy/iam-and-monitoring.yaml`):**
   - Runtime service account (`titan-staging-runtime@<PROJECT_ID>.iam.gserviceaccount.com`) restricted to `roles/cloudsql.client`, per-secret `roles/secretmanager.secretAccessor`, `roles/logging.logWriter`, `roles/monitoring.metricWriter`.
   - Explicitly forbids `roles/owner`, `roles/editor`, `roles/iam.securityAdmin`, `roles/cloudsql.admin`.
4. **Secret Manager Wiring (Zero Secrets in Repo/Image):**
   - References `titan-staging-gemini-api-key`, `titan-staging-database-url`, `titan-staging-jwt-secret`, `titan-staging-admin-passcode` via `secretKeyRef` / `--set-secrets`.
5. **Pre-Deploy Smoke-Test IAM Nuance Flagged:**
   - `.github/workflows/ci-cd-pipeline.yml` deploys staging with `--no-allow-unauthenticated` (good default security!), meaning post-deploy `smoke-test.mjs` / `e2e-staging-validate.mjs` against a private staging URL will require passing an IAM identity token header (`Authorization: Bearer $(gcloud auth print-identity-token)`) once WIF is active.
6. **Deterministic Rollback (`deploy/rollback-cloudrun.sh`):**
   - Verified syntax, fail-closed `gcloud` guard, `gcloud run services update-traffic --to-revisions <REV>=100`, and optional post-rollback smoke check.

---

## 3. Staging Cost Estimate (Informational — Requires User Approval Before Deploy)

| Resource | Staging Configuration | Estimated Monthly Cost (Idle / Light QA) |
| --- | --- | --- |
| Cloud Run (`project-titan-staging`, `asia-southeast1`) | `minScale=0`, `maxScale=5`, `1 vCPU`, `1 GiB RAM`, request-based billing | `$0.00 – $5.00/mo` (scales to `$0` when idle; Google Cloud free tier covers 2M requests + 180k vCPU-s/mo) |
| Artifact Registry (`titan` Docker image ~350 MB) | 1–3 retained staging images | `$0.00 – $0.15/mo` (first 0.5 GB free) |
| Secret Manager (4 staging secrets) | Active versions + low access count | `$0.00 – $0.24/mo` (first 6 active secret versions free) |
| Cloud Monitoring / Logging | Basic logs & alerts | `$0.00` within monthly free log ingestion quota (50 GiB/mo) |
| **Total New Staging Spend Incurred in Milestone 17** | **Not deployed** | **`₹0` (`$0.00`)** |
