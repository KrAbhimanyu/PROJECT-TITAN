# PROJECT TITAN — Cloud Run Staging Deployment Report (Milestone 16)

**Report Date (UTC):** 2026-12-06  
**Overall Section Status:** `BLOCKED_EXTERNAL` (Live External GCP Cloud Run Staging Deploy) / `VERIFIED` (Local Runtime Parity, Container/Service Manifests & Automated Gate Scripts)

---

## 1. Execution Status Summary

| Capability | Status | Evidence / Blocker |
| --- | --- | --- |
| Local `gcloud` CLI, `docker`, GCP IAM deploy credentials | `BLOCKED_EXTERNAL` | Independently verified via `which gcloud docker` -> not installed in container. |
| External GCP Cloud Run staging deployment (`project-titan-staging`, `asia-southeast1`) | `BLOCKED_EXTERNAL` | Requires user-authorized GCP project, Artifact Registry repository, Secret Manager secrets, and Workload Identity Federation (or authenticated `gcloud`). |
| AI Studio sandbox preview endpoint distinction | `VERIFIED` (Honest Classification) | The AI Studio workspace exposes internal preview URLs for sandbox development only; these are **NOT** treated or reported as an independently deployed GCP Cloud Run staging service. |
| Production deployment | `NOT_APPLICABLE` / `NOT_APPROVED_FOR_PRODUCTION` | Strictly prohibited in Milestone 16. |
| Deployment artifacts (`Dockerfile`, `deploy/cloudrun-service.yaml`, `deploy/iam-and-monitoring.yaml`, `deploy/rollback-cloudrun.sh`) | `VERIFIED` (Static Audit) / `IMPLEMENTED_NOT_EXECUTED` (Cloud Run) | Multi-stage non-root Node 22 Dockerfile, `minScale: 0` cost-capped staging manifest, `concurrency: 80`, `/api/v1/health/live` & `/api/v1/health/ready` probes, rollback script ready. |
| Pre-deploy & post-deploy automated verification scripts executed locally against `http://localhost:3000` | `VERIFIED` | `deploy/verify-migrations.mjs` (`PASSED`), `deploy/smoke-test.mjs` (`12/12`), `deploy/e2e-staging-validate.mjs` (`27/27`, including `dist/` secret scan). |

---

## 2. Deployment Configuration & Cost-Capped Staging Parameters

Verified across `Dockerfile`, `deploy/cloudrun-service.yaml`, and `.github/workflows/ci-cd-pipeline.yml`:

| Parameter | Staging Setting | Rationale |
| --- | --- | --- |
| Service Name | `project-titan-staging` | Isolated from any future production service |
| Region | `asia-southeast1` | Co-located with Managed Cloud SQL PostgreSQL 18.6 |
| Runtime Environment | `TITAN_ENV=staging`, `NODE_ENV=production`, `PORT=3000` | Strict staging isolation, non-production banner |
| Scaling (`min` / `max`) | `--min-instances 0 --max-instances 5` | ₹0 idle cost when unused; bounded burst cap |
| Compute | `--cpu 1 --memory 1Gi`, `concurrency: 80` | Minimum viable staging footprint |
| Container User | Non-root `titan` (`UID 1001`) | Hardened multi-stage `node:22-slim` image |
| Real-Money Broker Lock | `liveBrokerExecutionLocked: true` (hardcoded server invariant) | Cannot be bypassed via env var |
| Payment Collection | `paymentCollectionDisabled: true`, `billingActive: false` | Zero billing or card storage |
| Live Market-Data Providers | Fail-closed `HTTP 412 — PROVIDER_NOT_AUTHORIZED` | Explicit `SIMULATED_RESEARCH` provenance until licensed |
| Secrets Delivery | Google Secret Manager references only (`TITAN_JWT_SECRET`, `SQL_PASSWORD`, `GEMINI_API_KEY`, `TITAN_ADMIN_PASSCODE`) | Zero secrets baked into image or `dist/` |
| Probes | `/api/v1/health/live` (200), `/api/v1/health/ready` (200), `/api/v1/health/build` (200) | Verified locally (`7–32 ms`) |

---

## 3. Exact Commands for Authorized Staging Deployment & Rollback

Once authenticated to the user's authorized GCP project (`gcloud auth login` / Workload Identity Federation in GitHub Actions) and after creating the staging Secret Manager entries:

```bash
export GCP_PROJECT_ID="<YOUR_GCP_PROJECT_ID>"
export GCP_REGION="asia-southeast1"
export IMAGE_URI="${GCP_REGION}-docker.pkg.dev/${GCP_PROJECT_ID}/titan/project-titan:staging-$(git rev-parse --short HEAD)"

# 1. Build & push container image (zero secrets in build args)
gcloud builds submit --tag "${IMAGE_URI}" .

# 2. Deploy cost-capped staging revision
gcloud run deploy project-titan-staging \
  --image "${IMAGE_URI}" \
  --region "${GCP_REGION}" \
  --platform managed \
  --allow-unauthenticated \
  --port 3000 \
  --min-instances 0 \
  --max-instances 5 \
  --cpu 1 \
  --memory 1Gi \
  --set-env-vars "NODE_ENV=production,TITAN_ENV=staging,SQL_DB_NAME=cloud_sql_development_database" \
  --set-secrets "TITAN_JWT_SECRET=titan-staging-jwt-secret:latest,SQL_PASSWORD=titan-staging-sql-password:latest,GEMINI_API_KEY=titan-staging-gemini-key:latest"

# 3. Verify live staging endpoint with Milestone 16 smoke + E2E suite
STAGING_URL="$(gcloud run services describe project-titan-staging --region "${GCP_REGION}" --format='value(status.url)')"
node deploy/smoke-test.mjs "${STAGING_URL}"
node deploy/e2e-staging-validate.mjs "${STAGING_URL}" --skip-dist

# 4. Instant traffic rollback if any check fails
./deploy/rollback-cloudrun.sh project-titan-staging "${GCP_REGION}"
```

**Honesty Attestation:** No external GCP Cloud Run staging revision or public staging URL was deployed from this sandbox because `gcloud`, `docker`, and GCP deployment credentials are absent. Zero cloud charges were incurred.
