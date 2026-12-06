# PROJECT TITAN — Milestone 18 Read-Only Baseline Audit

**Audit Timestamp (UTC):** `2026-12-06T15:49:12Z`  
**Audit Mode:** Strictly Read-Only (zero source, database, or configuration mutations prior to recording this baseline)  
**Actual Project Root:** `/app/applet` (verified via `pwd` and directory listing)

---

## 1. Repository, Git & Toolchain Baseline

| Component | Observed Baseline State | Status |
| --- | --- | --- |
| Project root directory | `/app/applet` (`server.ts`, `src/`, `tests/`, `deploy/`, `android/`, `docs/`, `data/`, `.github/workflows/`) | `VERIFIED` |
| `.git` repository directory | Absent (`ls: cannot access '.git': No such file or directory`) | `BLOCKED_EXTERNAL` |
| `git` executable | `/usr/bin/git` installed; no repository initialized | `BLOCKED_EXTERNAL` |
| Configured Git remote & commit SHA | None (no `.git` repo) | `BLOCKED_EXTERNAL` |
| GitHub CLI (`gh`) & auth tokens | `gh: NOT_FOUND`; `GITHUB_TOKEN=false`, `GH_TOKEN=false` | `BLOCKED_EXTERNAL` |
| GitHub Actions workflows present | `.github/workflows/ci-cd-pipeline.yml`, `.github/workflows/android-ci.yml` | `VERIFIED` |
| Node / npm / Bun | `node` (`v22.23.5`), `npm` (`10.9.9`), `bun` (`1.4.5`), `bun.lock` (`147,168 bytes`) | `VERIFIED` |
| Android build toolchain (`java`, `javac`, `gradle`, `adb`) | All `NOT_FOUND` in container | `BLOCKED_EXTERNAL` |
| GCP / Container toolchain (`gcloud`, `docker`, `psql`, `pg_dump`) | All `NOT_FOUND` in container | `BLOCKED_EXTERNAL` |

---

## 2. Database & Migration Baseline (SQLite WAL + Managed Cloud SQL PostgreSQL)

### 2.1 SQLite WAL (`data/titan.db`)
- **Active files identified:** `data/titan.db` (`4.0K`), `data/titan.db-wal` (`2.4M`), `data/titan.db-shm` (`32K`), plus verified backup snapshots in `data/backups/`.
- **Integrity check (`PRAGMA integrity_check`):** `ok`
- **Journal mode (`PRAGMA journal_mode`):** `wal`
- **User table count:** **`51` tables**
- **Applied forward migrations & SHA-256 checksums (`6/6` applied, `6/6` down scripts paired, `0` mismatches):**
  1. `001_initial_schema` (`2026-12-06T05:26:06.589Z`) — `d7ea38a4b3c592c7a79ac42099c3cb4424e0026fa0e7de30ed0419b68333ea07`
  2. `002_hardening_and_audit_immutability` (`2026-12-06T05:48:28.929Z`) — `c76d0186fe3102668614cd684992eebc26b353bb96e88783bbe63c8544fbb4e9`
  3. `003_watchlists` (`2026-12-06T06:41:04.715Z`) — `aca8dca1c5e9998b60a6af5d685b2b36afaa3ec32d7e669e2ce6efcaba3f14ed`
  4. `004_milestone13_beta_research_ops` (`2026-12-06T12:20:24.015Z`) — `cad992ce1807bc03dc024b14c2811a42d33b81277bf54af1e050433366f8d7a7`
  5. `005_milestone14_beta_activation_ai_commercial` (`2026-12-06T13:02:06.628Z`) — `1af0239d6ad7c8bd82b94b3d97a6f100ca6f29c2923a43ef3b9cc25fb0f7b3ef`
  6. `006_milestone15_pilot_security_dr_compliance` (`2026-12-06T13:13:37.571Z`) — `68f4b00783a4cecee00b8919d73bb0caed7250f0a5b39f74c14790cbebfa962a`

### 2.2 Live Managed Cloud SQL PostgreSQL (`cloudsql.ExecuteSql` Read-Only)
- **PostgreSQL version:** `18.6`
- **Public table count:** **`51` tables** (exact parity with SQLite)
- **SSL:** `on`
- **WAL & PITR state:** `archive_mode = off`, `archive_command = (disabled)`, `pg_stat_archiver.archived_count = 0` (`BLOCKED_APPROVAL` / `BLOCKED_EXTERNAL` for managed PITR enablement).

---

## 3. Milestone 17 Evidence Files Verification

All 7 Milestone 17 evidence files verified present and non-empty in `docs/milestone-17/`:
1. `GITHUB_EXECUTION_REPORT.md` (`2.7K`)
2. `ANDROID_APK_VERIFICATION.md` (`2.1K`)
3. `MARKET_DATA_TRUTH_AUDIT.md` (`11K`)
4. `INSTRUMENT_DATA_PROVENANCE.csv` (`16K`, 25 lines = header + 24 instruments)
5. `CLOUD_RUN_READINESS.md` (`4.3K`)
6. `CLOUD_SQL_PITR_READINESS.md` (`5.2K`)
7. `MILESTONE_17_FINAL_REPORT.md` (`5.4K`)

---

## 4. Baseline Test, Build, Market-Data & Security Audit Findings

- **Existing tests (Milestone 17 baseline):** `22/22` Vitest files, `143/143` tests passing; `tsc --noEmit` (`0` errors); `vite build` clean; `deploy/verify-migrations.mjs` (`PASSED`); `deploy/e2e-staging-validate.mjs` (`27/27` passed).
- **Market-data adapter activation state:** Only `titan-reference-sim-v1` active (`SIMULATED_RESEARCH`, `isLiveAuthorized: false`, `0` external API calls); all 3 commercial adapters (`nse-bse-official-vendor`, `us-massive-polygon-adapter`, `global-twelvedata-finnhub-adapter`) inactive and fail-closed (`UNCONFIGURED_REQUIRES_LICENSE` / `HTTP 412`).
- **Deployment state:** Running locally on `http://localhost:3000`; external GCP Cloud Run staging is **NOT deployed** (`BLOCKED_EXTERNAL`).
- **Critical actionable findings identified during baseline audit to remediate in Milestone 18:**
  1. **`.env.example` secret hygiene catch:** Line 3 of `.env.example` (modified externally prior to Milestone 18) contained a live-looking token string instead of the safe placeholder `"MY_GEMINI_API_KEY"`. Must be sanitized immediately without logging the token value.
  2. **Market-data provenance truthfulness gaps:**
     - `src/server/services/dataQualityEngine.ts` uses `new Date().toISOString()` on every request for `lastSuccessfulUpdateUtc` instead of reporting `'NEVER_EXTERNAL_SYNC'` / `'NEVER_CONNECTED'`.
     - `src/server/services/providerActivation.ts` populates `lastSuccessfulSyncUtc` with `inst.asOfUtc` (static SQLite seed time) instead of `null` for non-live simulated reads, and computes `dataDelaySeconds` from seed time instead of observed bar time.
     - `src/server/routes/apiV1.ts` returns static `fxReferenceRatesToUsd` without explicit `fxReferenceProvenance` labeling it as a static simulated reference table.
     - `src/server/providers/marketDataProvider.ts` marks `BTC/USD` (`DIGITAL_ASSET`) closed on weekends via `GLOBAL_OTC` FX rules instead of 24/7 crypto session handling.
     - `src/client/components/MarketWorkspaces.tsx` only shows a 1-line provenance string rather than the complete 8-field provenance panel (Source, Status, Observed time, Data age, Market session, Entitlement, Data freshness, Data limitations) explicitly labeled `SIMULATED RESEARCH`.
  3. **Targeted Milestone 18 regression test coverage needed:** Add dedicated Vitest tests covering all 17 requirements in Milestone 18 Section 9.
