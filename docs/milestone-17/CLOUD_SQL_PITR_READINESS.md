# PROJECT TITAN — Managed Cloud SQL PITR Readiness Report (Milestone 17)

**Report Timestamp (UTC):** `2026-12-06T15:39:43Z`  
**Overall Task Classification:** `VERIFIED` (Live Archive/PITR Configuration Inspection & Isolated Logical Snapshot Recovery) / `BLOCKED_EXTERNAL` (Managed GCP Cloud SQL PITR Enablement & Clone Drill — Requires `gcloud`, Admin IAM & Explicit Cost Approval)

---

## 1. Live Managed Cloud SQL Archive & PITR Configuration (`cloudsql.ExecuteSql` Read-Only)

Direct read-only queries executed against live Managed Cloud SQL (`cloud_sql_development_database`, `asia-southeast1`) at `2026-12-06T15:39:42Z` (zero database modifications):

### 1.1 `pg_settings` Snapshot
| Setting | Observed Live Value | Context | PITR Assessment |
| --- | --- | --- | --- |
| `server_version` | `18.6` | `internal` | Managed Cloud SQL PostgreSQL 18.6 active |
| `ssl` | `on` | `sighup` | Encrypted transport verified |
| `wal_level` | `replica` | `postmaster` | WAL level supports archiving once enabled |
| `archive_mode` | **`off`** | `postmaster` | **PITR NOT ENABLED** (requires instance patch + restart) |
| `archive_command` | **`(disabled)`** | `sighup` | No WAL archiving active |
| `archive_timeout` | `0 s` | `sighup` | Default |
| `max_wal_senders` | `10` | `postmaster` | Replication slots available |
| `max_connections` | `50` | `postmaster` | Developer-tier connection cap |

### 1.2 `pg_stat_archiver` Snapshot
| Metric | Observed Live Value |
| --- | --- |
| `archived_count` | **`0`** |
| `last_archived_wal` | `NULL` |
| `last_archived_time` | `NULL` |
| `failed_count` | `0` |
| `stats_reset` | `2026-12-04T02:14:04.728746Z` |

**Conclusion:** Zero WAL files have ever been archived on the current development Cloud SQL instance (`archived_count = 0`, `archive_mode = off`). Managed Point-in-Time Recovery (PITR) is **NOT active** and **NOT yet verified**.

---

## 2. Strict Separation: Verified Snapshot Restore vs. Unverified Managed PITR

| Recovery Capability | Classification | What Is Actually Proven | What Is NOT Proven |
| --- | --- | --- | --- |
| **SQLite WAL Online Backup & Isolated Restore (`deploy/dr-restore-drill.mjs`)** | `VERIFIED` | `1,712,128 bytes`, SHA-256 verified, `integrity_check = ok`, `51/51` tables, `57 ms` observed RTO, zero mutation of `data/titan.db`. | Does not validate managed GCP Cloud SQL backups. |
| **Live Cloud SQL Read-Only Logical Snapshot -> Clean Isolated PostgreSQL Restore (`deploy/cloudsql-recovery-drill.mjs`)** | `VERIFIED` | Read-only logical extract from live Cloud SQL (`mutatedByDrill: false`, `$0` cost), clean 5-migration bootstrap + atomic restore in `6.02 s`, `51/51` tables, exact row counts (`9` exchanges, `24` instruments, `1` portfolio, `8` holdings, `1` risk rule, `50` audit logs), `portfolios_tenant_isolation` RLS verified, `trg_audit_logs_immutable` blocking `UPDATE`/`DELETE`. | Does NOT test GCP WAL archiving, GCP automated daily snapshot restore, or point-in-time recovery (`--point-in-time`) on Cloud SQL infrastructure. |
| **Managed GCP Cloud SQL Automated Backups & PITR Clone Drill (`gcloud sql instances clone --point-in-time`)** | `BLOCKED_EXTERNAL` | Runbook prepared below; zero live mutation; zero unauthorized charges incurred. | Not yet enabled (`archive_mode=off`) and not yet executed due to missing `gcloud` CLI, Cloud SQL Admin IAM, and explicit user cost approval. |

---

## 3. Isolated Staging PITR Drill Plan (Requires Explicit User Cost Approval)

**Estimated Cost Before Approval:**
- Enabling 7-day automated backups + 7-day transaction log retention on a small staging Cloud SQL instance: ~$0.17/GB-month for backups + ~$0.17/GB-month for WAL logs (typically `< $2/month` at current `< 1 GB` size).
- Temporary isolated PITR clone instance (`db-f1-micro` / staging tier) running for ~15 minutes during drill, then immediately deleted: `< $0.10` one-time compute cost.
- **Current Milestone 17 Expenditure:** **`₹0` (`$0.00`)** — no billable PITR or clone resources were created.

**Non-Destructive Staging PITR Drill Procedure (Never Modifies Active Database):**
```bash
# Step 1 (Requires User Cost Approval): Enable automated backups + PITR on staging Cloud SQL
gcloud sql instances patch <STAGING_CLOUDSQL_INSTANCE> \
  --project="<GCP_PROJECT_ID>" \
  --backup-start-time=18:00 \
  --enable-point-in-time-recovery \
  --retained-backups-count=7 \
  --retained-transaction-log-days=7

# Step 2: Confirm archive_mode = on and archived_count > 0 via read-only SQL
# SELECT name, setting FROM pg_settings WHERE name IN ('wal_level', 'archive_mode');
# SELECT archived_count, last_archived_time FROM pg_stat_archiver;

# Step 3: Record safe point-in-time UTC timestamp T1, then clone into ISOLATED temp instance
CLONE_NAME="titan-pitr-drill-$(date -u +%Y%m%d%H%M)"
gcloud sql instances clone <STAGING_CLOUDSQL_INSTANCE> "${CLONE_NAME}" \
  --project="<GCP_PROJECT_ID>" \
  --point-in-time="$(date -u -d '3 minutes ago' +%Y-%m-%dT%H:%M:%SZ)"

# Step 4: Validate schema parity (51 tables), row counts, RLS policies & audit trigger against CLONE ONLY
# (Never write to or modify the primary instance)

# Step 5: Immediately delete temporary clone to stop billing
gcloud sql instances delete "${CLONE_NAME}" --project="<GCP_PROJECT_ID>" --quiet
```
