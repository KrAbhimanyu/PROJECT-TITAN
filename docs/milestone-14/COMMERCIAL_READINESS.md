# PROJECT TITAN — Milestone 14 Commercial Readiness & Unit Economics Report

**Audit Date:** 2026-12-06  
**Commercial Status:** `VERIFIED` (Architecture Ready — **Billing Explicitly Disabled**)  
**Payment Collection Active:** `false` (`NO_PAYMENT_COLLECTED_BETA`)  
**Payment Card Storage Allowed:** `false`  
**Service Implementation:** `src/server/services/commercialService.ts`  
**Database Tables:** `user_subscriptions`, `usage_metering_ledger` (Synced across SQLite & Cloud SQL PostgreSQL 18.6)

---

## 1. Non-Negotiable Commercial Safeguards

- **Zero Payment Collection During Beta:** `paymentCollectionEnabled = false`. No Stripe/Razorpay checkout sessions, recurring charges, or invoices are triggered.
- **Zero Card Storage:** `cardStorageAllowed = false`. No PAN, CVV, expiry, or raw payment tokens exist in any database table, API payload, or log.
- **Transparent Proposed Pricing:** Every tier returned by `GET /api/v1/commercial/tiers` carries `pricingStatus: "PROPOSED_NOT_FINAL_PRICING"` and a disclaimer stating that beta access is complimentary and indicative numbers are subject to licensing, tax, and market validation.

---

## 2. Proposed Subscription Tiers (`PROPOSED_NOT_FINAL_PRICING`)

| Tier Code | Display Name | Indicative Monthly USD | Monthly AI Research Reports | Daily Agent Runs | Peer Comparison Matrix | Institutional Export |
|---|---|---:|---:|---:|:---:|:---:|
| `FREE_RESEARCH` | Free Research | $0 (Proposed) | 10 | 20 | No | No |
| `ADVANCED_RESEARCH` | Advanced Research | $29 (Proposed) | 75 | 150 | Yes | No |
| `PROFESSIONAL_INTELLIGENCE` | Professional Intelligence | $99 (Proposed) | 300 | 600 | Yes | Yes |
| `INSTITUTIONAL` | Institutional Desk | $499 (Proposed) | 2,500 | 5,000 | Yes | Yes |

All tier allowances are enforced consistently via `checkFeatureEntitlement(tenantId, userId, featureKey)` and exposed via `GET /api/v1/commercial/entitlements/check`.

---

## 3. Subscription Lifecycle & Usage Metering

- **Lifecycle States Supported:** `BETA_FREE`, `ACTIVE`, `GRACE_PERIOD`, `CANCELLED`.
- **Grace Period & Cancellation:** `updateUserSubscription()` transitions accounts cleanly with explicit `gracePeriodEndsUtc` or `cancelledAtUtc` timestamps while preserving user data access and auditability (`audit_logs` + `usage_metering_ledger`).
- **Usage Metering Ledger (`usage_metering_ledger`):** Records per-tenant, per-user metered units (`AI_REPORT`, `AGENT_RUN`, `SCENARIO_SIM`, `MARKET_DATA_CALL`) alongside `estimatedCostUsd` and `costBasis` (`MEASURED_ACTUAL` vs `ESTIMATED_MODEL_RATE`).
- **API Endpoints Verified:**
  - `GET /api/v1/commercial/tiers`
  - `GET /api/v1/commercial/subscription`
  - `POST /api/v1/commercial/subscription` (Admin-controlled beta tier/lifecycle transition; zero payment processing)
  - `GET /api/v1/commercial/entitlements/check`
  - `GET /api/v1/commercial/unit-economics` (Admin-only)

---

## 4. Unit Economics Methodology (Actual Measured vs Assumed Estimates)

`getUnitEconomicsSnapshot()` strictly separates measured runtime telemetry from assumed cloud estimates so no forecast is ever confused with realized production spend:

1. **Measured Actual Ledger Metrics (`measuredActual`):**
   - Total metered events, active metered users, and summed metered token/compute cost directly queried from `usage_metering_ledger`.
2. **Assumed Beta Infrastructure Estimates (`assumedInfrastructureEstimates` — explicitly labeled `ESTIMATE_ASSUMED_NOT_INVOICED`):**
   - Cloud Run (min-instances 0→1 beta profile): ~$35/mo assumed
   - Cloud SQL PostgreSQL Developer/Enterprise small tier: ~$45/mo assumed
   - Cloud Logging, Artifact Registry & Secret Manager: ~$12/mo assumed
   - Commercial Market-Data Vendor Licenses (India NSE/BSE + US + Global): **$0 currently active** (`BLOCKED_EXTERNAL` — vendor contracts not signed; real commercial feeds add material fixed + per-seat redistribution fees before any GA launch).
3. **Gross Margin Sensitivity Warning:**
   - Commercial launch unit economics **cannot** be finalized until real vendor redistribution fees (e.g., NSE/BSE non-display + display fees, US SIP/Polygon commercial license) and real beta AI token usage curves are measured under live traffic.

---

## 5. Verification Evidence

- Verified by `tests/milestone14CommercialAndSecurity.test.ts`:
  - Confirms `paymentCollectionEnabled === false` and `cardStorageAllowed === false`.
  - Confirms all 4 tiers carry `PROPOSED_NOT_FINAL_PRICING`.
  - Confirms entitlement checks respect tier boundaries and grace-period / cancellation state transitions persist cleanly.
  - Confirms unit economics snapshot clearly separates `measuredActual` from `assumedInfrastructureEstimates`.
