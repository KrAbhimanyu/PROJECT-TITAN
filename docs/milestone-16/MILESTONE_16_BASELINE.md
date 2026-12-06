# PROJECT TITAN — Milestone 16 Baseline Audit Report

**Audit Timestamp (UTC):** 2026-12-06T15:18:24Z  
**Execution Scope:** Independent inspection of repository, Git state, toolchain, SQLite WAL, live Managed Cloud SQL PostgreSQL 18.6, GitHub Actions workflows, Cloud Run configs, and Android source/Gradle configuration.

---

## 1. Environment & Toolchain Reality Check

| Tool / Capability | Verified Result | Classification |
|---|---|---|
| Node.js / npm / Bun | `Node v22.23.5`, `npm 10.9.9`, `Bun 1.4.5` | `VERIFIED` |
| Git Working Tree / Remote | `fatal: not a git repository` (`.git` absent in container) | `BLOCKED_EXTERNAL` |
| GitHub CLI (`gh`) | `gh: not found` | `BLOCKED_EXTERNAL` |
| Google Cloud CLI (`gcloud`) | `gcloud: not found` | `BLOCKED_EXTERNAL` |
| Docker Engine (`docker`) | `docker: not found` | `BLOCKED_EXTERNAL` |
| JDK 17 / Android SDK / `adb` | `java: not found`, no Android SDK or emulator | `BLOCKED_EXTERNAL` |
| PostgreSQL CLI (`pg_dump` / `psql`) | `pg_dump: not found`, `psql: not found` | `BLOCKED_EXTERNAL` |
| Managed Cloud SQL PostgreSQL 18.6 (Live Pool + RPC) | Accessible via `SQL_HOST`, `SQL_DB_NAME`, `SQL_USER`, `SQL_ADMIN_USER` | `VERIFIED` |

---

## 2. Database Integrity & Configuration Audit

| Database Engine | Verified State | Key Finding | Status |
|---|---|---|---|
| **SQLite WAL (`data/titan.db`)** | `51` tables, `PRAGMA integrity_check = ok`, `journal_mode = wal`, `6/6` forward/down migration pairs, `0` checksum mismatches | Preserved intact | `VERIFIED` |
| **Managed Cloud SQL PostgreSQL 18.6** | `cloud_sql_development_database`, `51` public tables, `instruments=24`, `portfolios=1`, `holdings=8`, `risk_rules=1`, `audit_logs=50` | **`wal_level = replica`**, **`archive_mode = off`** on Developer-edition instance — managed PITR is **NOT active** on this dev instance and MUST be explicitly enabled on staging/production Cloud SQL | `VERIFIED` |

---

## 3. Concrete Defects & Readiness Gaps Found During Audit (Fixed in Milestone 16)

1. **Android Build-Breaking Gradle Config Bugs Found:**
   - Missing `android/gradle.properties` with `android.useAndroidX=true` — AGP 8.7.2 fails immediately on AndroidX libraries without this file!
   - `TitanLocalDatabase.kt` specifies `exportSchema = true`, while `android/app/build.gradle.kts` omitted `ksp { arg("room.schemaLocation", "$projectDir/schemas") }`, causing Room KSP build errors/warnings.
   - Missing explicit `android/app/src/main/res/xml/network_security_config.xml` referenced from `AndroidManifest.xml` for strict HTTPS/non-cleartext enforcement, and missing Gson JSON serialization/deserialization unit tests in `TitanSecurityAndMigrationTest.kt`.
2. **GitHub Actions Security Hardening Gaps Found:**
   - `.github/workflows/ci-cd-pipeline.yml` and `.github/workflows/android-ci.yml` used mutable tags (`@v4`, `@v3`, `@v2`) instead of immutable commit SHAs.
   - `.github/workflows/android-ci.yml` lacked explicit least-privilege top-level `permissions: contents: read` and `concurrency:` cancellation.
   - `.github/workflows/ci-cd-pipeline.yml` lacked an explicit `github.event_name != 'pull_request'` guard on `deploy-staging` and lacked an automated frontend bundle secret-leak scan step.
3. **Cloud SQL Recovery & End-to-End Staging Validation Gaps:**
   - Needed a real, non-billable **Live Cloud SQL Snapshot -> Isolated PostgreSQL Restore Drill** (`deploy/cloudsql-recovery-drill.mjs`) proving real connectivity, 51-table schema parity, representative record restoration, RLS isolation, and audit immutability with measured duration (while keeping billable GCP Cloud SQL instance cloning gated behind user approval).
   - Needed a comprehensive **End-to-End Staging & Frontend Bundle Security Validator** (`deploy/e2e-staging-validate.mjs`) testing all 7 financial calculation engines, Risk Guardian sizing/approval/duplicate/kill-switch/paper-trading/live-broker-lock, `HTTP 412 — PROVIDER_NOT_AUTHORIZED`, AI boundaries, cross-tenant isolation, and zero secrets inside `dist/` frontend assets.
