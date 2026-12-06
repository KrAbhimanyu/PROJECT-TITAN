# PROJECT TITAN — Milestone 15 Controlled Beta Pilot Plan & Telemetry

**Report Timestamp (UTC):** 2026-12-06T13:16:00Z  
**Real External Beta Users Onboarded:** `0` (`BLOCKED_EXTERNAL` — intentionally withheld until Cloud Run staging validation and minimum security readiness are completed)  
**Controlled Pilot Governance & Telemetry Platform:** `VERIFIED`

---

## 1. Controlled Cohort Onboarding & Safety Controls

Backed by `beta_pilot_cohorts` (synced across SQLite WAL & Cloud SQL PostgreSQL 18.6) and `src/server/services/betaPilotService.ts`:

| Control | Implementation | Status |
|---|---|---|
| **Invitation-Only Cohort Cap** | Default cohort `pilot-cohort-01` capped at `25` users (`max_users = 25`), `pilot_status = 'PREPARED'` | `VERIFIED` |
| **No Automatic Expansion** | `auto_expand_blocked = true` enforced in schema and service (`MANUAL_ADMIN_APPROVAL_ONLY_NO_AUTO_EXPAND`) | `VERIFIED` |
| **Staging & Security Pre-Launch Gates** | `require_staging_validated = true`, `require_security_readiness = true` | `VERIFIED` |
| **Consent & Terms Acknowledgement** | Versioned consent (`v1.15-pilot`) and terms tracking + clear simulated-data notices | `VERIFIED` |
| **Account Suspension & Revocation** | Immediate session revocation + admin status patch (`PATCH /api/v1/admin/beta/users/:userId/status`) | `VERIFIED` |
| **Incident Stop Mechanism** | `POST /api/v1/admin/pilot/incident-stop` sets `PAUSED_INCIDENT` and suspends affected capabilities (e.g., `AI_RESEARCH`, `PAPER_TRADING`); reversible via `POST /api/v1/admin/pilot/incident-clear` | `VERIFIED` |
| **Paper vs Live Separation** | Paper trading strictly isolated; `LIVE_BROKER` hard-disabled by Risk Guardian | `VERIFIED` |

---

## 2. Privacy-Safe 10-Metric Pilot Monitoring Dashboard (`GET /api/v1/admin/pilot/monitoring`)

**Privacy Guarantee (`VERIFIED`):** `NO_PORTFOLIO_BALANCES_HOLDINGS_CREDENTIALS_OR_PII_COLLECTED`. Active user counts use salted SHA-256 hashed identifiers only.

| # | Required Pilot Metric | Data Source | Status |
|---|---|---|---|
| 1 | Successful Onboarding Rate | `beta_user_onboarding` (`walkthrough_completed`) / `users` | `VERIFIED` |
| 2 | Active Users (DAU / WAU) | Salted SHA-256 `beta_analytics_events` | `VERIFIED` |
| 3 | API Reliability (%) | `observability.counters.httpRequestsTotal` vs `httpErrorsTotal` | `VERIFIED` |
| 4 | Application Crashes / 5xx Count | `observability.counters.httpErrorsTotal` | `VERIFIED` |
| 5 | Data Freshness & Quality | `instruments` + `data_quality_events` (`SIMULATED_RESEARCH` labeled) | `VERIFIED` |
| 6 | AI Agent Failures | `observability.counters.aiErrorsTotal` | `VERIFIED` |
| 7 | Research Report Reproducibility | `research_reports` with mandatory `reproducibilityMetadata` | `VERIFIED` |
| 8 | Risk Guardian Rejections | Immutable `audit_logs` risk-block & denial count | `VERIFIED` |
| 9 | User-Reported Incorrect Outputs | `research_feedback` non-empty `incorrect_statement_note` count | `VERIFIED` |
| 10 | Support Response Times / Open Queue | `user_feedback` open tickets vs 24h target SLA | `VERIFIED` |

---

## 3. Prerequisites Before Inviting the First External Cohort

1. Verified Cloud Run staging HTTPS URL passing all 12 checks in `deploy/smoke-test.mjs`.
2. Minimum security readiness met (staging IAM + Secret Manager active, Firebase IdP MFA enforced for admins, third-party pentest scheduled/completed on staging).
3. Explicit admin transition of `pilot-cohort-01` from `PREPARED` to `ACTIVE` and issuance of single-use email-bound invites.
