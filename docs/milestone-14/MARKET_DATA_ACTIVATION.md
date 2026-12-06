# PROJECT TITAN — Real Market-Data Activation Readiness Report (Milestone 14)

**Status:** `VERIFIED` (Admin entitlement activation workflow, 10-step validation battery & provenance display) | `BLOCKED_EXTERNAL` & `NOT_APPROVED_FOR_PRODUCTION` (Live commercial exchange feeds require signed vendor contracts, display/redistribution licenses, and API keys)

---

## 1. India & US Commercial Provider Comparison (Decision Summary)

Building upon `docs/milestone-13/MARKET_DATA_PROVIDER_EVALUATION.md`, commercial activation candidates are evaluated across licensing, display/redistribution rights, historical depth, asset coverage, and budget:

| Region / Candidate | Commercial Display & Redistribution | Asset Classes | Indicative Cost Range (External Vendor) | Activation Blocker |
|---|---|---|---|---|
| **India: Authorized NSE/BSE Data Vendor** (e.g., GlobalDatafeeds / TrueData / Exchange Direct License) | Requires formal NSE/BSE display & redistribution license agreement; retail API keys do NOT grant multi-user web/mobile display rights | Equities, F&O, Indices, Fixed Income | ~$1,500–$4,500+/mo + per-user exchange display fees | Signed commercial contract & exchange approval required |
| **US: Massive (Polygon.io) / Databento / Consolidated SIP** | Commercial Business/Redistribution plan required for multi-user SaaS display (SIP/UTP/CTA vendor reporting) | US Equities, ETFs, Options, FX, Crypto | ~$199–$2,500+/mo depending on real-time vs delayed & redistribution tier | Commercial API key + signed redistribution addendum required |
| **Global Expansion: Twelve Data / Finnhub Commercial** | Enterprise commercial plan required for multi-user display across LSE/TSE/SGX/DFM | Equities, FX, Commodities, Macro | ~$300–$1,500+/mo | Commercial contract & API credentials required |
| **Internal Reference: `titan-reference-sim-v1`** | Internal deterministic simulated dataset only | All 7 asset classes (24 instruments) | $0/mo | Permanently restricted to `SIMULATED_RESEARCH` (never `LIVE`) |

---

## 2. Admin-Controlled Provider Activation Workflow

Implemented in `src/server/services/providerActivation.ts` (`provider_entitlements` table):
- `GET /api/v1/admin/providers/entitlements` — Lists all registered providers, effective data status, and missing prerequisites.
- `PATCH /api/v1/admin/providers/entitlements/:providerId` — Configures contract status, account verification, permitted exchanges, asset classes, use cases, display rights, redistribution rights, data retention rights, rate limits, and monthly USD cost cap. Any entitlement edit automatically resets `activated = false` and `validation_status = NOT_VALIDATED`.
- `POST /api/v1/admin/providers/validate/:providerId` — Runs the 10-step live validation battery (credential auth, instrument retrieval, historical OHLCV depth, ISO 10383 MIC match, currency consistency, UTC timestamp & OHLC invariants via `dataQualityEngine`, reference price reconciliation <=15%, source attribution, and timeout/retry resilience).
- `POST /api/v1/admin/providers/activate/:providerId` — Returns `HTTP 412 Precondition Failed` with exact `missingPrerequisites` if ANY of the 12 prerequisites are unsatisfied. Permanently rejects promoting `titan-reference-sim-v1` to `LIVE` (`HTTP 400`).

---

## 3. Explicit Market-Data Provenance Display

`GET /api/v1/markets/provenance/:instrumentId` returns a structured provenance view displaying provider name, data status (`LIVE | DELAYED | HISTORICAL | SIMULATED_RESEARCH | UNAVAILABLE`), exchange, ISO 10383 MIC, instrument ID, symbol, currency, observation timestamp, retrieval timestamp, delay seconds, market session, and last sync timestamp. Delayed and simulated datasets are never visually labeled `LIVE`.
