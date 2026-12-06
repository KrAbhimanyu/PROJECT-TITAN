# PROJECT TITAN — Milestone 18 Cloud SQL PITR & Recovery Verification Report

**Audit Timestamp (UTC):** 2026-12-06T15:57:29Z  
**Live Cloud SQL Connectivity & 51-Table Parity:** `VERIFIED`  
**Isolated Logical Snapshot -> Restore Drill:** `VERIFIED` (`$0` cost, `5.79s` total, `0` live mutations)  
**Managed GCP PITR Enablement & Clone Test:** `BLOCKED_EXTERNAL` / `BLOCKED_APPROVAL`

---

## 1. Live Managed Cloud SQL PostgreSQL 18.6 Audit (Read-Only)

Direct SQL inspection against the live Managed Cloud SQL Developer instance (`asia-southeast1`) confirmed:

| Parameter / Check | Observed Live Value | Assessment | Status |
| --- | --- | --- | --- |
| Database Engine | PostgreSQL `18.6` (`cloud_sql_development_database`) | Healthy & reachable | `VERIFIED` |
| Transport Security (`ssl`) | `on` | TLS enforced | `VERIFIED` |
| Schema Parity | `51 / 51` public tables matching SQLite WAL | Exact parity | `VERIFIED` |
| Row-Level Security (RLS) | `portfolios_tenant_isolation` active on `portfolios` | Enforced | `VERIFIED` |
| Audit Immutability Trigger | `trg_audit_logs_immutable` active on `audit_logs` | Enforced | `VERIFIED` |
| `wal_level` | `replica` | WAL replication format ready | `VERIFIED` |
| `archive_mode` | `off` | WAL archiving disabled on Developer free-tier instance | `BLOCKED_APPROVAL` |
| `archive_command` | `(disabled)` | No WAL archive destination enabled | `BLOCKED_APPROVAL` |
| `pg_stat_archiver.archived_count` | `0` | Zero archived WAL segments (PITR inactive) | `BLOCKED_APPROVAL` |
| Live Instance Mutated by Drill | `false` | Strictly read-only inspection & snapshot | `VERIFIED` |

---

## 2. Isolated Recovery Drill Results (Executed Live at ₹0 Cost)

### A. Managed Cloud SQL Read-Only Snapshot -> Isolated PostgreSQL Restore (`npx tsx deploy/cloudsql-recovery-drill.mjs`)
- **Result:** `VERIFIED` (`costUsd: 0`)
- **Snapshot SHA-256:** `a6f30cc7337989383cf096230b5ecb149b21d0455f6e1ed6e7b618ca9a887faf`
- **Forward Migrations Applied Cleanly:** `5/5` (`001`–`005`)
- **Schema Parity:** `51/51` tables (`missingInRestored: []`, `extraInRestored: []`)
- **Exact Row Parity Verified:** `exchanges=9`, `instruments=24`, `users=0`, `portfolios=1`, `holdings=8`, `risk_rules=1`, `audit_logs=60`
- **Security Controls Post-Restore:** `rlsVerified: true`, `auditUpdateBlocked: true`, `auditDeleteBlocked: true`, `immutabilityVerified: true`
- **Timings:** Snapshot `40 ms`, Isolated Restore `319 ms`, Total Drill `5,786 ms` (well inside `3,600 s` RTO target for logical restore)

### B. SQLite WAL Online Backup -> Restore Drill (`node deploy/dr-restore-drill.mjs`)
- **Result:** `PASSED`
- **Backup Artifact:** `data/backups/titan-dr-drill-2026-12-06T15-57-27-244Z.sqlite` (`1,712,128` bytes)
- **SHA-256:** `6f2a064074eebccf0c74bed6758bc2e3119a8daa0ab7d27e4f8f0b5a04c224af`
- **Restored `PRAGMA integrity_check`:** `ok`
- **Exact Row Parity:** `tables=51`, `portfolios=1`, `instruments=24`, `auditLogs=8`
- **Observed RTO:** `50 ms` (target: `3,600 s`)

---

## 3. Safe 12-Point Managed Cloud SQL PITR Enablement & Verification Plan

When the user explicitly approves staging PITR backup storage spend and runs from an authorized `gcloud` environment:

1. **Confirm Target Instance & Tier:** Verify staging instance name and region (`asia-southeast1`); never enable unbudgeted clones on development without approval.
2. **Estimate Backup & WAL Retention Cost:** Review GCP Cloud SQL automated backup + binary/WAL log retention pricing (`7-day` retention recommended for staging).
3. **Enable Automated Daily Backups + PITR:** Run `gcloud sql instances patch <INSTANCE> --backup-start-time=02:00 --enable-point-in-time-recovery --retained-backups-count=7 --retained-transaction-log-days=7`.
4. **Verify WAL Archiving Active:** Query `SHOW archive_mode;` (`on`) and `SELECT archived_count, last_archived_time FROM pg_stat_archiver;` (`archived_count > 0`).
5. **Create Non-Destructive Canary Timestamp Marker:** Record an audited read-only verification timestamp `T0` and verify baseline row counts (`51` tables, `audit_logs` count).
6. **Execute Non-Destructive Point-in-Time Clone:** Run `gcloud sql instances clone <SOURCE> <CLONE_NAME> --point-in-time='<T0>'` into an isolated temporary clone (never overwrite source instance).
7. **Validate Clone Connectivity & TLS:** Confirm `ssl=on` and zero errors connecting to the clone.
8. **Verify 51-Table Schema & Row Parity:** Confirm all 51 tables, foreign keys, indexes, and row counts match `T0`.
9. **Verify RLS & Audit Immutability on Clone:** Confirm `portfolios_tenant_isolation` policy and `trg_audit_logs_immutable` trigger block `UPDATE`/`DELETE` on `audit_logs`.
10. **Measure Observed RPO & RTO:** Record exact clone provisioning duration (RTO) and transaction-log replay granularity (RPO, target `<= 5 min`).
11. **Capture Signed Evidence:** Save command output, timestamps, clone duration, and checksums to `docs/milestone-18/CLOUD_SQL_PITR_VERIFICATION.md`.
12. **Immediately Delete Temporary Clone:** Run `gcloud sql instances delete <CLONE_NAME> --quiet` to stop clone compute/storage charges immediately after verification.
