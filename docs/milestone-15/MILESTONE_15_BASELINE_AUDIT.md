# PROJECT TITAN — Milestone 15 Baseline Audit Report

**Audit Timestamp (UTC):** 2026-12-06T13:05:00Z  
**Auditor Role:** Independent Pre-Implementation Repository & Runtime Verification  
**Local Runtime:** `Node v22.23.5`, `npm 10.9.9`, `Bun 1.4.5`

---

## 1. Executive Baseline Verification (Reported vs Independently Verified)

| Reported Baseline Claim | Independently Verified Result | Status | Evidence |
|---|---|---|---|
| **47 SQLite WAL tables** | Confirmed: `47` tables, `PRAGMA integrity_check = ok`, `journal_mode = wal`, migrations `001`–`005` applied with SHA-256 checksums (`portfolios=1`, `instruments=24`, `quant_models=4`, `audit_logs=5`) | `VERIFIED` | Direct `better-sqlite3` query against `data/titan.db` |
| **47 Cloud SQL PostgreSQL 18.6 tables** | Confirmed: `PostgreSQL 18.6 on x86_64-pc-linux-gnu`, `47` public tables live in `asia-southeast1` | `VERIFIED` | Live `cloudsql.ExecuteSql` query (`0.012s`) |
| **20 Registered AI Agents** | Confirmed: `SPECIALIST_AGENTS.length === 20`, zero duplicate IDs | `VERIFIED` | `src/server/services/aiBrain.ts` + `tests/milestone12AgentEvaluation.test.ts` |
| **21 Web Workspaces** | Confirmed: 21 navigation items across 5 groups in `src/App.tsx` | `VERIFIED` | Direct inspection of `src/App.tsx` |
| **139 Passing Automated Tests** | Confirmed: **21/21 test files, 139/139 tests passed** (`31.52s`) | `VERIFIED` | Live `npm test` execution prior to M15 edits |
| **Dependency Security Posture** | Confirmed: `0` Critical, `0` High, `1` Moderate dev-only advisory (`esbuild <=0.24.2`, GHSA-67mh-4wv8-2f99 via transitive `drizzle-kit@0.31.11`; direct `esbuild` is `0.25.12`) | `VERIFIED` | Live `bun audit` output |
| **Git Repository / CI Trigger** | No `.git` directory inside container sandbox | `BLOCKED_EXTERNAL` | `git status` -> `fatal: not a git repository` |
| **Cloud Run Deployment CLI (`gcloud` / `docker`)** | Neither `gcloud` nor `docker` is installed in container | `BLOCKED_EXTERNAL` | `gcloud: not found`, `docker: not found` |
| **Native Android Toolchain (`java`, `javac`, Android SDK, `adb`)** | None installed in container; `android/gradlew` script not present (`setup-gradle` used in CI) | `BLOCKED_EXTERNAL` | `java: not found`, `javac: not found`, `adb: not found` |

---

## 2. Gaps Identified for Milestone 15 Execution

1. **Cloud Run Deployment Pipeline Gaps:**
   - `deploy/cloudrun-service.yaml` covered staging only; lacked dedicated `deploy/cloudrun-production.yaml`, explicit `serviceAccountName`, `readinessProbe`, `TITAN_JWT_SECRET` Secret Manager reference, least-privilege IAM & Cloud Monitoring alert spec (`deploy/iam-and-monitoring.yaml`), rollback script (`deploy/rollback-cloudrun.sh`), and pre-deploy migration verification script (`deploy/verify-migrations.mjs`).
   - `.github/workflows/ci-cd-pipeline.yml` used `npm audit --audit-level=high || true` (soft-failing High/Critical vulns) and omitted `--service-account`, `--add-cloudsql-instances`, and pre-deploy migration checks.
   - `src/server/services/deploymentConfig.ts` supported `local|test|staging|production` but lacked explicit `development` environment differentiation and pre-deploy migration checksum verification helper.
2. **Native Android CI & Test Gaps:**
   - `android/app/build.gradle.kts` lacked secret-driven release signing config (`TITAN_KEYSTORE_PATH` etc., zero committed keys) and Room testing dependency.
   - `android/app/src/test/` had 3 contract tests in `TitanContractConsistencyTest.kt`, lacking explicit unit tests for Room `MIGRATION_1_2`, stale market-data visibility thresholds, and Risk Guardian kill-switch enforcement.
   - `.github/workflows/android-ci.yml` lacked `workflow_dispatch`, instrumentation/emulator job configuration, and optional CI-secret-gated signed release check.
3. **Security Assessment Readiness Gaps:**
   - No persistent **Vulnerability & Remediation Register** (`security_assessment_findings`), no staging pentest test-account matrix (strictly blocked in production), and no unified 14-domain pentest pre-flight verifier.
4. **Controlled Beta Pilot & Monitoring Gaps:**
   - Lacked cohort-gated pilot management (`beta_pilot_cohorts`) with `auto_expand_blocked`, incident stop kill-switch for suspending affected pilot features, and unified 10-metric pilot monitoring dashboard.
5. **Operational Resilience & Restore Drill Gaps:**
   - Lacked persistent `dr_drill_runs` ledger, executable live backup-and-restore drill CLI (`deploy/dr-restore-drill.mjs`) measuring real observed RTO/RPO against proposed targets (RPO 5m / RTO 60m), and structured 14-scenario operational runbook API.
6. **AI Quality & Governance Gaps:**
   - Existing suite covered 22 cases; needed expansion to **32 cases** including adversarial financial traps, conflicting documents, bad assumptions, regime shifts, out-of-sample checks, unsupported tax/regulatory questions, agent disagreement, tool/provider cascades, and explicit tracking of model drift, false positives/negatives, calibration notes, and anti-overclaim hallucination caveat.
7. **Legal & Compliance Readiness Matrix Gaps:**
   - Lacked persistent jurisdiction-specific compliance readiness matrix (`legal_compliance_reviews`) covering India, US, EU/UK, and Singapore/UAE across all 7 required regulatory domains.
