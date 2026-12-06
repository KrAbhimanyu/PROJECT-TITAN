# PROJECT TITAN — Controlled Beta User Program Report (Milestone 14)

**Status:** `VERIFIED` (Automated API & RBAC tests passing in `tests/milestone13BetaAndOps.test.ts` and `tests/milestone14DeploymentAndBeta.test.ts`; live UI workspace mounted at `Beta Onboarding & Plans`)

---

## 1. Invitation Governance & RBAC Safeguards

- **Modes:** `OPEN`, `INVITE_ONLY`, and `CLOSED` controlled by administrators (`beta_config` table) with configurable user cap (`max_beta_users`).
- **Invite Security:** Cryptographically random single-use tokens, optional email binding, explicit expiration timestamps, instant revocation, and immutable `audit_logs` records on create/redeem/revoke.
- **Privilege Boundary:** Invitation redemption strictly permits `VIEWER` or `ANALYST` only — administrator privileges can never be granted via invitation tokens or self-registration.

---

## 2. Guided Beta Onboarding Workflow

Implemented in `src/server/services/betaProgramService.ts` (`GET /api/v1/beta/onboarding`, `PATCH /api/v1/beta/onboarding`) and `BetaOnboardingAndCommercialWorkspace`:
- Captures only lightweight, non-sensitive preferences: preferred exchanges (`NSE`, `BSE`, `NYSE`, `NASDAQ`, `LSE`, `TSE`, `SGX`, `DFM`), preferred currencies (`INR`, `USD`, `GBP`, `EUR`, `JPY`, `SGD`, `AED`), starter watchlist symbols, and beta walkthrough acknowledgment.
- Explicitly avoids collecting sensitive personal financial information (bank accounts, PAN/SSN, broker passwords, or payment cards).
- Displays a transparent **Feature Availability Catalog** clearly distinguishing `AVAILABLE_BETA`, `SIMULATED_ONLY`, and `LOCKED_REQUIRES_LICENSE` features alongside in-app beta support contact details.

---

## 3. Feedback & Cross-User Privacy Isolation

- Supports all 8 feedback categories: `BUG`, `FEATURE`, `DATA_QUALITY`, `UX`, `RESEARCH_REPORT`, `AI_RESPONSE`, `PERFORMANCE`, and `SUPPORT` via `POST /api/v1/feedback`, plus structured research quality ratings via `POST /api/v1/research/feedback`.
- `GET /api/v1/feedback/mine` and `GET /api/v1/research/feedback` enforce strict authenticated user scoping so users can never view other users' submissions.
- Administrators triage statuses (`OPEN` -> `TRIAGED` -> `RESOLVED`) with full audit trails.

---

## 4. Privacy-Conscious Beta Analytics

Implemented in `recordBetaAnalyticsEvent` and `getBetaAnalyticsSummary` (`GET /api/v1/admin/beta/analytics`, `ADMIN` only):
- Stores salted SHA-256 hashed user identifiers (`user_id_hash`) in `beta_analytics_events`.
- Reports DAU (24h), WAU (7d), onboarding completion rate, feature adoption counts, research report creation/revisits, watchlist usage, paper-trading counts, feedback volume, 7-day app errors, session failures, and p50/p95 latency.
- **Privacy Guarantee (`HASHED_AGGREGATES_ONLY_ZERO_PORTFOLIO_VALUES_OR_HOLDINGS`):** Never stores or exposes user emails, portfolio balances, holdings, or order details in aggregate analytics (explicitly asserted in `tests/milestone14DeploymentAndBeta.test.ts`).
