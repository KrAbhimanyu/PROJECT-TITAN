# PROJECT TITAN — Managed Cloud SQL Backup & Recovery Verification Report (Milestone 16)

**Report Date (UTC):** 2026-12-06T15:25:58Z  
**Overall Section Status:** `VERIFIED` (Live Cloud SQL Read-Only Inspection, Logical Snapshot & Isolated PostgreSQL Restore Drill + SQLite Online Backup/Restore Drill) / `BLOCKED_EXTERNAL` (Managed GCP Cloud SQL PITR Clone)

---

## 1. Execution Status Summary

| Recovery Dimension | Status | Executed Evidence / Blocker |
| --- | --- | --- |
| Live Managed Cloud SQL PostgreSQL 18.6 read-only connectivity & settings audit (`asia-southeast1`) | `VERIFIED` | Connected via `pg.Pool` (`SQL_USER`) and `cloudsql.ExecuteSql`: `cloud_sql_development_database`, PostgreSQL `18.6`, `ssl=on`, `max_connections=50`, `51` public tables, `portfolios_tenant_isolation` RLS policy, `trg_audit_logs_immutable` trigger. |
| Live Cloud SQL Read-Only Snapshot -> Clean Isolated PostgreSQL Restore Drill (`deploy/cloudsql-recovery-drill.mjs`) | `VERIFIED` | Executed at `2026-12-06T15:25:58.593Z` at **₹0 / $0 cost**, **zero mutation** of live Cloud SQL (`mutatedByDrill: false`). Verified `51/51` table parity, exact restored row counts, RLS policy, and immutable audit trigger blocking `UPDATE`/`DELETE`. |
| Local SQLite WAL Online Backup, SHA-256 & Isolated Restore Drill (`deploy/dr-restore-drill.mjs`) | `VERIFIED` | Executed at `2026-12-06T15:26:33.204Z`: `1,712,128 bytes`, `integrity_check = ok`, `51/51` tables, observed RTO `57 ms`. |
| Live Cloud SQL PITR configuration check (`wal_level` & `archive_mode`) | `VERIFIED` (Critical Gap Identified) | Live `pg_settings` confirmed `wal_level = replica` and **`archive_mode = off`** (`pitrEnabledOnLiveInstance: false`) on the Developer-edition dev instance. |
| Managed GCP Cloud SQL automated backup / PITR clone (`gcloud sql instances clone`) | `BLOCKED_EXTERNAL` | Requires (1) enabling automated backups + PITR on a staging/production Cloud SQL tier, (2) `gcloud` CLI with Cloud SQL Admin IAM permissions, and (3) explicit user approval for temporary clone compute/storage cost. |

---

## 2. Live Cloud SQL Snapshot & Isolated Recovery Drill Evidence

**Command Executed:** `npx tsx deploy/cloudsql-recovery-drill.mjs`  
**Timestamp (UTC):** `2026-12-06T15:25:58.593Z`  
**Cost Incurred:** `$0` (`₹0`)  
**Live Database Mutated:** `false` (strictly read-only queries against live Cloud SQL)

### 2.1 Live Managed Cloud SQL Settings (`cloud_sql_development_database`)
- **PostgreSQL Version:** `18.6`
- **TLS/SSL:** `on`
- **Max Connections:** `50`
- **WAL Level:** `replica`
- **Archive Mode (PITR):** `off` *(Critical staging prerequisite: enable PITR before external pilot!)*
- **Active RLS Policy:** `portfolios_tenant_isolation` on `public.portfolios` (`rowsecurity = true`)
- **Active Immutability Trigger:** `trg_audit_logs_immutable` on `public.audit_logs`

### 2.2 Isolated Recovery Parity & Integrity Verification
- **Target Isolated Engine:** Clean ephemeral PostgreSQL instance (`pglite-pg16`, zero shared state)
- **Forward Migrations Executed:** `5/5` (`001_initial_schema.pg` through `005_milestone15_pilot_security_dr_compliance.pg`)
- **Snapshot SHA-256 Digest:** `6b0fc1d025f039cc959c536685df9d29390814f76735c19176fa1ed55b76b823`

| Table / Integrity Check | Live Cloud SQL | Isolated Restored PostgreSQL | Result |
| --- | --- | --- | --- |
| Public Tables Schema Parity | `51` | `51` (`0` missing, `0` extra) | `PASS` |
| `exchanges` | `9` | `9` | `PASS` |
| `instruments` | `24` | `24` | `PASS` |
| `users` | `0` | `0` | `PASS` |
| `portfolios` | `1` | `1` | `PASS` |
| `holdings` | `8` | `8` | `PASS` |
| `risk_rules` | `1` | `1` | `PASS` |
| `audit_logs` | `50` | `50` | `PASS` |
| `portfolios_tenant_isolation` RLS Policy | Present | Present | `PASS` |
| `audit_logs` `UPDATE` Tamper Attempt | Protected | Rejected by `trg_audit_logs_immutable` | `PASS` |
| `audit_logs` `DELETE` Tamper Attempt | Protected | Rejected by `trg_audit_logs_immutable` | `PASS` |

### 2.3 Measured Timings vs RPO / RTO Targets

| Metric | Target | Measured (Logical Cloud SQL -> Isolated PG) | Measured (SQLite WAL Online Backup -> Restore) |
| --- | --- | --- | --- |
| Snapshot / Backup Time | — | `46 ms` | `< 40 ms` (`1,712,128 bytes`) |
| Schema Migration + Atomic Restore Time | — | `352 ms` | `< 20 ms` |
| Total End-to-End Drill Duration (Observed RTO) | `<= 3,600 s` (`60 min`) | `6,022 ms` (`6.02 s`) | `57 ms` |
| Target RPO | `<= 300 s` (`5 min`) | `BLOCKED_EXTERNAL` until `archive_mode=on` (PITR) is enabled on staging Cloud SQL | Verified for local online backups (`WAL` checkpointing) |

**SQLite Online DR Drill Artifact:** `data/backups/titan-dr-drill-2026-12-06T15-26-33-147Z.sqlite` (SHA-256: `6f2a064074eebccf0c74bed6758bc2e3119a8daa0ab7d27e4f8f0b5a04c224af`, `integrity_check = ok`).

---

## 3. Managed GCP Cloud SQL PITR Enablement & Clone Runbook (Requires User Cost Approval)

Before admitting external beta users to staging Cloud SQL, execute the following with explicit GCP cost approval:

```bash
# 1. Enable automated daily backups + Point-in-Time Recovery (WAL archiving)
gcloud sql instances patch <STAGING_CLOUDSQL_INSTANCE> \
  --backup-start-time=02:00 \
  --enable-point-in-time-recovery \
  --retained-backups-count=7 \
  --retained-transaction-log-days=7

# 2. Verify archive_mode = on via SQL
# SELECT name, setting FROM pg_settings WHERE name IN ('wal_level', 'archive_mode');

# 3. Execute non-destructive PITR restore into an isolated temporary clone (billable while running)
gcloud sql instances clone <STAGING_CLOUDSQL_INSTANCE> titan-pitr-drill-$(date +%Y%m%d) \
  --point-in-time="$(date -u -d '2 minutes ago' +%Y-%m-%dT%H:%M:%SZ)"

# 4. Run parity/RLS/audit verification against clone, then IMMEDIATELY delete clone to stop billing
gcloud sql instances delete titan-pitr-drill-$(date +%Y%m%d) --quiet
```
