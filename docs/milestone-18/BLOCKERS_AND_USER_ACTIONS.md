# PROJECT TITAN — Milestone 18 Blockers & Exact User Actions

**Audit Timestamp (UTC):** 2026-12-06T15:58:30Z  
**Spend Policy:** `₹0`-first strictly enforced (zero cloud deployments, zero billable clones, zero commercial vendor subscriptions initiated)  
**Credential Safety Rule:** Never paste API keys, GitHub tokens, GCP service account JSON, or passwords into chat. Execute all external commands from your own authenticated workstation or CI secret store.

---

## Summary of External & Approval Blockers

| # | Blocker | Classification | Why Blocked in Sandbox | Unblocks |
| --- | --- | --- | --- | --- |
| 1 | GitHub Repository & Remote CI Execution | `BLOCKED_EXTERNAL` | No `.git` repository/remote, `gh` CLI, or GitHub token in container | Remote `ci-cd-pipeline.yml` & `android-ci.yml` execution |
| 2 | Android Debug APK Compilation (`app-debug.apk`) | `BLOCKED_EXTERNAL` | No JDK 17, Gradle, Android SDK, or remote Android CI run | Compiled `app-debug.apk`, unit tests & SHA-256 artifact |
| 3 | Cloud Run Staging Deployment (`asia-southeast1`) | `BLOCKED_EXTERNAL` | No `gcloud`, `docker`, or GCP project auth in container | Live HTTPS `*.run.app` staging URL & external smoke/E2E tests |
| 4 | Managed Cloud SQL Automated Backups & PITR Clone | `BLOCKED_EXTERNAL` + `BLOCKED_APPROVAL` | `archive_mode=off` on Developer free-tier DB + requires user cost approval & `gcloud` | True managed GCP point-in-time recovery verification |
| 5 | Authorized Commercial Market-Data Feeds | `BLOCKED_EXTERNAL` + `BLOCKED_APPROVAL` | No paid vendor API keys or exchange display/redistribution licenses (`₹0` mode) | Genuine delayed/EOD or real-time market quotes |
| 6 | Independent Third-Party Penetration Test & Legal Review | `BLOCKED_EXTERNAL` | Requires external accredited security assessor & qualified legal counsel | External security sign-off & production compliance gate |

---

## Action 1 — Initialize Git, Push to GitHub & Run Remote CI Workflows

Run on your local authenticated workstation (inside the exported repository root):

```bash
git init -b main
git add .
git commit -m "chore: Milestone 18 external execution and market data truth readiness"
git remote add origin https://github.com/<YOUR_ORG_OR_USER>/<YOUR_REPO>.git
git push -u origin main

# Trigger both hardened workflows and inspect runs
gh workflow run ci-cd-pipeline.yml --ref main
gh workflow run android-ci.yml --ref main
gh run list --limit 5
```

Record the resulting commit SHA, workflow run URLs, and pass/fail status into `docs/milestone-18/GITHUB_CI_VERIFICATION.md`.

---

## Action 2 — Build & Verify Android Debug APK (`app-debug.apk`)

**Option A (Recommended — via GitHub Actions `android-ci.yml`):**
```bash
gh run download <ANDROID_RUN_ID> --name titan-android-debug-apk --dir ./android-artifact
ls -lh ./android-artifact/app-debug.apk
sha256sum ./android-artifact/app-debug.apk
```

**Option B (Local workstation with JDK 17 & Android SDK installed):**
```bash
cd android
./gradlew :app:testDebugUnitTest :app:assembleDebug
ls -lh app/build/outputs/apk/debug/app-debug.apk
sha256sum app/build/outputs/apk/debug/app-debug.apk
```

*Keep release keystore signing and Google Play uploads disabled until security review and approval.*

---

## Action 3 — Deploy Cost-Capped Cloud Run Staging (`asia-southeast1`)

Run with an authenticated `gcloud` session against your chosen staging GCP project (`minScale=0`, `maxScale=5` cost cap):

```bash
export GCP_PROJECT_ID="<YOUR_STAGING_PROJECT_ID>"
export REGION="asia-southeast1"
export IMAGE="asia-southeast1-docker.pkg.dev/${GCP_PROJECT_ID}/titan/titan-staging:1.18.0-staging"

gcloud config set project "${GCP_PROJECT_ID}"
gcloud builds submit --tag "${IMAGE}" .

gcloud run deploy titan-staging \
  --image "${IMAGE}" \
  --region "${REGION}" \
  --platform managed \
  --min-instances 0 \
  --max-instances 5 \
  --cpu 1 \
  --memory 1Gi \
  --set-env-vars "TITAN_ENV=staging,TITAN_LIVE_BROKER_ENABLED=false,TITAN_BILLING_ENABLED=false,TITAN_BUILD_VERSION=1.18.0-staging" \
  --allow-unauthenticated

# Capture staging URL and run live external verification
export STAGING_URL=$(gcloud run services describe titan-staging --region "${REGION}" --format='value(status.url)')
node deploy/smoke-test.mjs "${STAGING_URL}"
node deploy/e2e-staging-validate.mjs "${STAGING_URL}"
```

---

## Action 4 — Enable & Verify Managed Cloud SQL PITR (Requires User Cost Approval)

Execute only after reviewing GCP Cloud SQL automated backup + WAL storage pricing for your staging instance:

```bash
export CLOUDSQL_INSTANCE="<YOUR_STAGING_CLOUDSQL_INSTANCE>"
export CLONE_NAME="${CLOUDSQL_INSTANCE}-pitr-drill-$(date -u +%Y%m%d%H%M)"

# 1. Enable automated backups + 7-day PITR
gcloud sql instances patch "${CLOUDSQL_INSTANCE}" \
  --backup-start-time=02:00 \
  --enable-point-in-time-recovery \
  --retained-backups-count=7 \
  --retained-transaction-log-days=7

# 2. Wait until pg_stat_archiver shows archived_count > 0, then clone to a timestamp T0
export PITR_TS="$(date -u +%Y-%m-%dT%H:%M:%SZ)"
gcloud sql instances clone "${CLOUDSQL_INSTANCE}" "${CLONE_NAME}" --point-in-time="${PITR_TS}"

# 3. Verify 51 tables, RLS, and audit_logs immutability on the clone, then immediately delete clone to stop charges
gcloud sql instances delete "${CLONE_NAME}" --quiet
```

---

## Action 5 — Authorize Genuine Market-Data Vendor Feeds (Requires Budget & License Approval)

1. Choose an authorized vendor with explicit commercial/beta display rights for your target regions (e.g., NSE-authorized data vendor for India equities; Massive/Polygon or Twelve Data paid commercial plan for US/Global delayed/EOD).
2. Store API credentials strictly in GCP Secret Manager (never in `.env.example` or client bundles).
3. Record license contract ID and display/redistribution scope in TITAN's provider activation gate (`POST /api/v1/admin/providers/:id/activate`).
4. Re-run `node deploy/market-data-truth-audit.mjs <TARGET_URL>` to transition audited instruments from `SIMULATED_RESEARCH` to `VERIFIED_DELAYED` or `VERIFIED_REAL_TIME` with real upstream timestamps.

---

## Action 6 — External Security & Legal Sign-Off

1. Engage an independent security firm to perform black-box + gray-box penetration testing against the live Cloud Run staging URL (`Action 3`).
2. Obtain qualified legal review for India (SEBI), US (SEC), EU/UK, and SG/UAE before enabling any paid tier, external public registration, or real-money broker integration.
