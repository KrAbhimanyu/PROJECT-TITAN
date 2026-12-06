# PROJECT TITAN — Milestone 15 Operations & Disaster Recovery Report

**Report Timestamp (UTC):** 2026-12-06T13:16:00Z  
**Live SQLite Backup & Isolated Restore Drill:** `VERIFIED` (`53 ms` observed RTO, `51` tables exact parity, SHA-256 verified)  
**Cloud SQL PITR Live Clone Drill (GCP):** `BLOCKED_EXTERNAL` (No `gcloud` CLI / external staging clone permissions in container)  
**Architecture Discipline:** Modular Monolith preserved — zero unnecessary Kafka, Kubernetes, or microservices introduced.

---

## 1. Recovery Objectives (Targets vs Demonstrated Evidence)

| Objective | Proposed Target | Local SQLite Drill Evidence | Cloud SQL GCP PITR Status |
|---|---|---|---|
| **RPO (Recovery Point Objective)** | `5 minutes` (`300s`) | `0s` synchronous online WAL snapshot (`VERIFIED`) | `BLOCKED_EXTERNAL` (Target configured in `deploy/iam-and-monitoring.yaml`: 7-day transaction logs + daily automated backups) |
| **RTO (Recovery Time Objective)** | `60 minutes` (`3600s`) | **`53 ms` (`0.053s`)** (`VERIFIED`) | `BLOCKED_EXTERNAL` (Must be demonstrated via live `gcloud sql instances clone --point-in-time` on staging) |

---

## 2. Actual Live Restore Drill Evidence (`node deploy/dr-restore-drill.mjs`)

- **Timestamp (UTC):** `2026-12-06T13:15:24.195Z`
- **Backup Artifact:** `data/backups/titan-dr-drill-2026-12-06T13-15-24-142Z.sqlite` (`1,695,744 bytes`)
- **SHA-256 Checksum:** `f286e683b6e4bb76279c64dee8c38b24fb1cb0d5541e7de9bdf9ac7c57056739`
- **Restored `PRAGMA integrity_check`:** `ok`
- **Row & Schema Parity:** Source = Restored (`51` tables, `1` portfolio, `24` instruments, `7` audit logs)
- **Observed Restore Time:** `53 ms`
- **Also Verified via API:** `POST /api/v1/admin/ops/dr-drill` tested in `tests/milestone15ReleaseAndPilot.test.ts` and persisted in `dr_drill_runs` (SQLite + Cloud SQL schema synced).

---

## 3. Incident Severity Matrix & Ownership

| Severity | Definition | Target Ack SLA | Incident Owner | Escalation |
|---|---|---|---|---|
| **SEV-1** | Security incident, data corruption, Risk Guardian failure, or full service outage | `15 min` | Incident Commander + Security Lead | Executive Leadership & Legal (if data breach) |
| **SEV-2** | 5xx > 1%, Cloud SQL degradation, provider/AI outage, or unexpected cost spike | `30 min` | Backend / SRE On-Call | Platform Architect |
| **SEV-3** | Single provider rate limit, cache degradation, or AI daily cap 80% warning | `4 hours` | Platform Engineering | Engineering Manager |
| **SEV-4** | Non-blocking UI bug or cosmetic beta feedback | `24 hours` | Product Engineering | Product Lead |

---

## 4. Operational Runbooks (All 14 Required Scenarios — `GET /api/v1/admin/ops/resilience`)

| # | Scenario | Recovery Command / Procedure | Status |
|---|---|---|---|
| 1 | Database Backups (SQLite WAL) | `node deploy/dr-restore-drill.mjs` | `VERIFIED` |
| 2 | Backup & Migration Integrity Checks | `node deploy/verify-migrations.mjs` | `VERIFIED` |
| 3 | Isolated Restore Drill | `POST /api/v1/admin/ops/dr-drill` | `VERIFIED` |
| 4 | Cloud SQL PITR Recovery | `gcloud sql instances clone <SRC> <RESTORE> --point-in-time=<RFC3339>` | `IMPLEMENTED_NOT_EXECUTED` |
| 5 | Application Rollback (Cloud Run) | `./deploy/rollback-cloudrun.sh <SVC> <PROJECT> asia-southeast1 <REV> <URL>` | `IMPLEMENTED_NOT_EXECUTED` |
| 6 | Market-Data Provider Outage | Fail-closed to `UNAVAILABLE` / stale banner; suspend affected pilot views | `VERIFIED` |
| 7 | AI Provider (Gemini) Outage | Automatic fallback to deterministic 20-agent specialist executors | `VERIFIED` |
| 8 | Redis / Cache Queue Outage | Graceful single-node degradation to memory / SQLite WAL | `VERIFIED` |
| 9 | WebSocket Disconnection Storm | Client exponential backoff + REST `/api/v1/*` fallback | `VERIFIED` |
| 10 | Broker Timeout Reconciliation | Inspect `broker_reconciliation_queue`; `LIVE_BROKER` remains hard-locked | `VERIFIED` |
| 11 | Emergency Credential Rotation | Rotate Secret Manager `latest`, redeploy revision, revoke active `auth_sessions` | `IMPLEMENTED_NOT_EXECUTED` |
| 12 | Security Incident & Pilot Stop | `POST /api/v1/admin/pilot/incident-stop` + Risk Guardian kill switch | `VERIFIED` |
| 13 | Data Corruption Detection | Halt writes, verify `PRAGMA integrity_check`, restore verified SHA-256 snapshot | `VERIFIED` |
| 14 | Unexpected Cost Increase | Lower `AI_DAILY_COST_CAP_USD`, cap Cloud Run `maxScale`, audit `usage_metering_ledger` | `VERIFIED` |

---

## 5. Incident Communication Template & Post-Incident Review

- **User Notice Template:** *"PROJECT TITAN Incident Update [SEV-X]: We identified an issue affecting [component] at [UTC]. [Mitigation / Pilot Pause] is active. Simulated research and portfolio data remain protected. Next update in [30m]."*
- **Post-Incident Review (PIR) Requirement:** Mandatory blameless PIR within 48 hours for every SEV-1/SEV-2 documenting root cause, detection gap, timeline, automated regression test added, and action owner due dates.
