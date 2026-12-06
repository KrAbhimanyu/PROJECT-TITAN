# PROJECT TITAN — Milestone 13: Security & Safety Boundary Review

**Date:** 2026-04-06

---

## 1. Security Controls Verified in Milestone 13

1. **Least-Privilege Registration & Beta Invitations:**
   - Self-registration strictly assigns `VIEWER` (or `ANALYST` only via a verified, active, non-expired, single-use Admin invitation). Client-supplied `role: 'ADMIN'` is unconditionally ignored.
   - Email-bound invitations enforce exact lowercase email matching (`INVITE_EMAIL_MISMATCH`).
   - Beta capacity caps (`max_beta_users`) and registration modes (`OPEN`, `INVITE_ONLY`, `CLOSED`) are enforced server-side inside SQLite transactions.

2. **Session Lifecycle & Immediate Revocation:**
   - `POST /api/v1/auth/refresh` atomically rotates bearer tokens, revoking the old token hash and recording `AUTH_SESSION_REFRESHED`.
   - Suspending or deactivating a user immediately revokes all active rows in `sessions` AND enforces `user_account_profiles.status === 'ACTIVE'` on every authenticated request and login attempt (`403 ACCOUNT_INACTIVE`).
   - Auth tokens remain strictly in-memory on the web client (`src/client/api.ts`) — never persisted in `localStorage` or `sessionStorage`.

3. **Admin RBAC & AI Actor Isolation:**
   - All `/api/v1/admin/beta/*` and `/api/v1/ops/alerts` routes enforce BOTH `blockAiActorOnProtectedDomain` and `requireRole(['ADMIN'])`.
   - Non-admin users (`VIEWER`, `ANALYST`) and requests presenting `X-Titan-Actor-Type: AI_AGENT` receive HTTP `403`.

4. **Safety-Locked Feature Flags:**
   - `live_broker_execution` and `licensed_realtime_market_feeds` are deterministically guarded in `updateFeatureFlag()` and reject enablement attempts with HTTP `403 BLOCKED_BY_SAFETY_POLICY`.

5. **Data Portability, Deletion & Immutable Audit Trail:**
   - `GET /api/v1/account/export` returns only the authenticated user's own records and never includes `password_hash`, `password_salt`, or other users' data.
   - `POST /api/v1/account/delete-request` revokes all active sessions while preserving immutable `audit_logs` (enforced by database triggers on both SQLite WAL and Cloud SQL PostgreSQL 18.6).

6. **Alert Payload Sanitization & Dependency Audit:**
   - Operational alerts (`evaluateOperationalAlerts`) report aggregate failure counts only — zero PII, emails, passwords, or secrets.
   - `bun audit --audit-level=high` confirmed **0 High / 0 Critical vulnerabilities** (1 Moderate advisory isolated to offline dev-CLI `drizzle-kit > esbuild@0.18.20`).
