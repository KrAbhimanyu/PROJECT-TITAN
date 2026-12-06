# PROJECT TITAN — GitHub Repository & CI/CD Verification Report (Milestone 16)

**Report Date (UTC):** 2026-12-06  
**Overall Section Status:** `BLOCKED_EXTERNAL` (Live GitHub Remote & Actions Execution) / `VERIFIED` (Local Workflow Hardening & Equivalent CI Validation Suite)

---

## 1. Execution Status Summary

| Capability | Status | Evidence / Blocker |
| --- | --- | --- |
| Local Git repository inspection (`git status`, remotes, branches, commit SHA) | `BLOCKED_EXTERNAL` | No `.git/` directory exists in workspace (`/app/applet`) and `gh` CLI is absent (`which gh` -> not found). |
| GitHub Actions workflow hardening (`.github/workflows/ci-cd-pipeline.yml`, `.github/workflows/android-ci.yml`) | `VERIFIED` (Static Audit & Local Parity) / `IMPLEMENTED_NOT_EXECUTED` (GitHub Runner) | All GitHub Actions pinned to immutable commit SHAs; least-privilege `permissions: contents: read`; `concurrency` cancellation; PR deploy guard; `e2e-staging-validate.mjs` wired into CI. |
| Local execution of all `ci-validate` job steps (`lint`, `audit`, `test`, `build`, `migrations`, `smoke`, `e2e`, `dr-drill`) | `VERIFIED` | Executed locally on Node `v22.23.5`: `npm run lint` (0 errors), `npm test` (22/22 files, 143/143 tests), `npm run build` (clean `dist/`), `verify-migrations.mjs` (`PASSED`), `smoke-test.mjs` (`12/12`), `e2e-staging-validate.mjs` (`27/27`), `dr-restore-drill.mjs` (`PASSED`), `bun audit` (`0` High/Critical, `1` Moderate dev-only). |
| Live GitHub remote push, PR/branch CI trigger, Actions run URL & workflow logs | `BLOCKED_EXTERNAL` | Requires user-authorized GitHub repository URL, Git push credentials/SSH key or PAT, and GitHub Actions runner execution outside this sandbox. |
| GitHub Environment protection rules (`staging`, `production`) & required secrets | `BLOCKED_EXTERNAL` | Must be configured in GitHub repository Settings -> Environments & Secrets after repository push. |

---

## 2. Workflow Hardening Completed in Milestone 16

### 2.1 `.github/workflows/ci-cd-pipeline.yml`
1. **Immutable Action Pinning:** Replaced mutable version tags (`@v4`, `@v2`) with immutable commit SHAs:
   - `actions/checkout@11bd71901bbe5b1630ceea73d27597364c9af683` (`v4.2.2`)
   - `actions/setup-node@49933ea5288caeca8642d1e84afbd3f7d6820020` (`v4.4.0`)
   - `actions/upload-artifact@ea165f8d65b6e75b540449e92b4886f43607fa02` (`v4.6.2`)
   - `google-github-actions/auth@6fc4af4b145ae7821d527454aa9bd537d1f2dc5f` (`v2.1.7`)
   - `google-github-actions/setup-gcloud@e302b605c43a511be497ef9040b99c621c5db21f` (`v2.1.2`)
2. **Least-Privilege Permissions:** Set top-level `permissions: contents: read`; `id-token: write` is elevated ONLY inside `deploy-staging` and `deploy-production` jobs for Workload Identity Federation (OIDC).
3. **Concurrency Guard:** Added `concurrency: group: titan-cicd-${{ github.workflow }}-${{ github.ref }}` with `cancel-in-progress: ${{ github.event_name == 'pull_request' }}` so overlapping PR pushes cancel stale runs without interrupting main-branch deploys.
4. **Pull-Request Deploy Block:** Added explicit `github.event_name != 'pull_request'` guards on `deploy-staging` and `deploy-production`.
5. **E2E & Bundle Secret Scan Gate:** Wired `node deploy/e2e-staging-validate.mjs http://127.0.0.1:3099` into `ci-validate` and post-deploy verification into `deploy-staging`, plus `dist/` artifact upload (`project-titan-web-dist-${{ github.run_number }}`).
6. **Staging Cost Guardrails:** Added `--min-instances 0 --max-instances 5 --cpu 1 --memory 1Gi` to `deploy-staging` so staging scales to zero when idle.

### 2.2 `.github/workflows/android-ci.yml`
1. **Immutable Action Pinning:** Pinned `actions/checkout`, `actions/setup-java`, `android-actions/setup-android`, `gradle/actions/setup-gradle`, `actions/upload-artifact`, and `reactivecircus/android-emulator-runner` to full 40-character commit SHAs.
2. **Least-Privilege Permissions & Concurrency:** Enforced `permissions: contents: read` and PR concurrency cancellation.
3. **Explicit Android API 35 SDK Provisioning:** Added `sdkmanager "platforms;android-35" "build-tools;35.0.0"` before Gradle execution to match `compileSdk = 35` / `targetSdk = 35`.
4. **Artifact Integrity & Release Safety:** Computes `sha256sum` of `app-debug.apk`, names artifacts with build number and commit SHA (`project-titan-debug-apk-build-${{ github.run_number }}-${{ github.sha }}`), and verifies `compileReleaseKotlin` without creating or committing release signing keys.

---

## 3. Required GitHub Secrets & Environment Protection Checklist (External Setup)

No secrets are stored in this repository. Before triggering `deploy-staging`, configure the following in GitHub:

| Scope | Variable / Secret Name | Purpose |
| --- | --- | --- |
| Repo / `staging` Environment | `GCP_WIF_PROVIDER` | Workload Identity Federation provider resource name (no long-lived JSON SA keys) |
| Repo / `staging` Environment | `GCP_DEPLOY_SA` | Least-privilege Cloud Run deploy service account email |
| Repo / `staging` Environment | `GCP_PROJECT_ID` | Target GCP project ID |
| Repo / `staging` Environment | `GCP_REGION` | Target region (`asia-southeast1`) |
| `staging` Environment | `STAGING_CLOUD_SQL_CONNECTION` | Staging Cloud SQL instance connection name |
| `staging` Environment | `STAGING_RUNTIME_SA` | Least-privilege Cloud Run runtime service account |
| `production` Environment | Required Reviewers >= 1 | Mandatory manual human approval gate; production remains **NOT APPROVED** in Milestone 16 |

---

## 4. Exact Commands to Execute GitHub CI Externally

```bash
# 1. Initialize git repository (if exporting from AI Studio sandbox) and generate package-lock.json
git init -b main
npm install --package-lock-only
git add .
git commit -m "chore(titan): Milestone 16 hardened CI/CD, Android build fixes, E2E and Cloud SQL DR suite"

# 2. Attach authorized GitHub remote and push
git remote add origin https://github.com/<ORG>/<REPO>.git
git push -u origin main

# 3. Verify CI runs on GitHub Actions
gh run list --limit 5
gh run watch
```

**Honesty Attestation:** No GitHub Actions run URL, commit SHA on GitHub, or remote CI log exists yet because no `.git` remote or GitHub credentials are available inside this sandbox. All CI validation steps were executed locally with `100%` pass rate.
