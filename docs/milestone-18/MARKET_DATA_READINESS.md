# PROJECT TITAN — Milestone 18 Market Data Readiness & Truth Verification Report

**Audit Timestamp (UTC):** 2026-12-06T15:57:11Z  
**Provenance Labeling & Fail-Closed Licensing Status:** `VERIFIED`  
**Live / Delayed Commercial Market Data Integration Status:** `BLOCKED_EXTERNAL` (No commercial vendor keys or exchange redistribution licenses authorized; ₹0 spend enforced)  
**Real-Time / Delayed Instruments Active:** `0 / 24`  
**Simulated Research Instruments Active:** `24 / 24`  

---

## 1. Executive Truth Summary

PROJECT TITAN displays **24 multi-asset instruments** across 7 asset classes (`EQUITY`, `FIXED_INCOME`, `FX`, `COMMODITY`, `DERIVATIVE`, `FUND_REAL_ASSET`, `DIGITAL_ASSET`).

End-to-end verification (`node deploy/market-data-truth-audit.mjs http://localhost:3000 --write-csv docs/milestone-17/INSTRUMENT_DATA_PROVENANCE.csv`) independently confirmed:

- **External market-data upstream HTTP requests executed:** `0`
- **`VERIFIED_REAL_TIME`:** `0`
- **`VERIFIED_DELAYED`:** `0`
- **`VERIFIED_HISTORICAL`:** `0`
- **`SIMULATED_RESEARCH`:** `24`
- **`UNKNOWN_UNVERIFIED`:** `0`
- **Displayed price vs SQLite deterministic seed bar delta:** `0.0000` across all 24 instruments (`allDisplayedMatchSqliteSeed: true`).

---

## 2. Milestone 18 Market Data Truth & Provenance Fixes Implemented

| Finding / Gap Addressed | Code Change Implemented | Verification Evidence | Status |
| --- | --- | --- | --- |
| Dynamic `new Date().toISOString()` on simulated/disconnected provider registry (`lastSyncUtc`) | Updated `src/server/services/dataQualityEngine.ts` to report `'NEVER_EXTERNAL_SYNC'` for `titan-reference-sim-v1`, `'NEVER_CONNECTED'` for commercial stubs, and `'NO_MARKET_QUOTE_SYNC'` for Gemini search grounding | `tests/milestone18MarketDataAndRelease.test.ts` (asserts zero ISO timestamps on non-live providers) | `VERIFIED` |
| `BTC/USD` (`DIGITAL_ASSET`) inherited OTC weekend closure label | Added `evaluateInstrumentSession()` in `src/server/providers/marketDataProvider.ts` so `DIGITAL_ASSET` instruments accurately evaluate as `OPEN` (`24/7 Digital Asset Market (UTC)`) while FX/Commodity OTC weekend pause remains accurate | Live CSV (`inst-crypto-btc` = `OPEN, 24/7 Digital Asset Market (15:57 UTC)`) + unit test | `VERIFIED` |
| Missing explicit provenance fields on `/api/v1/markets/provenance/:id` | Enriched `buildMarketDataProvenanceView()` in `src/server/services/providerActivation.ts` with `lastSuccessfulSyncUtc: null`, `retrievalTimestampUtc: null`, `publishedTimestampUtc: null`, `localSeedTimestampUtc`, `dataAgeSeconds` (from observed bar timestamp), `marketSessionIsOpen`, `marketSessionNote`, `entitlementStatus`, `displayRights`, `redistributionRights`, `dataFreshnessLabel`, and `dataLimitations` | Live API + `tests/milestone18MarketDataAndRelease.test.ts` | `VERIFIED` |
| Static FX reference table lacked explicit provenance envelope on `/api/v1/markets/overview` | Added `fxReferenceProvenance` (`dataStatus: 'SIMULATED_RESEARCH'`, `source: 'STATIC_CODE_REFERENCE_TABLE'`, `isLiveAuthorized: false`, `lastExternalSyncUtc: null`) in `src/server/routes/apiV1.ts` | `tests/milestone18MarketDataAndRelease.test.ts` | `VERIFIED` |
| Instrument Research UI needed explicit multi-field provenance visibility | Updated `InstrumentResearchWorkspace` in `src/client/components/MarketWorkspaces.tsx` to fetch `/api/v1/markets/provenance/:id` and display an explicit `SIMULATED RESEARCH` header notice plus an 8-field Market Data Provenance strip (Source, Status, Observed Time, Data Age, Market Session, Entitlement, Data Freshness, Data Limitations) | `npm run build` + `npm run lint` + live SPA check | `VERIFIED` |
| Provenance CSV missing full 16 governance fields | Expanded `deploy/market-data-truth-audit.mjs` to emit all 40 governance/provenance columns into `docs/milestone-17/INSTRUMENT_DATA_PROVENANCE.csv` | Live script run (`VERIFIED`, 24 rows) | `VERIFIED` |

---

## 3. Complete 24-Instrument Provenance Summary (16 Required Governance Fields)

Full machine-readable audit table (40 columns) is saved at `docs/milestone-17/INSTRUMENT_DATA_PROVENANCE.csv`.

Common verified governance attributes across all 24 instruments:
- **Provider:** `titan-reference-sim-v1` (`TITAN Deterministic Multi-Asset Research Dataset`)
- **Upstream Request Occurred:** `NO` (`NONE_LOCAL_SQLITE_SEED`)
- **Published Timestamp (UTC):** `NONE`
- **Available Timestamp (UTC):** `2026-11-23T21:00:00.000Z` (deterministic bar availability)
- **Retrieval Timestamp (UTC):** `NONE_NEVER_EXTERNALLY_RETRIEVED`
- **Local DB Seed Timestamp (UTC):** `2026-12-06T05:26:06.592Z`
- **Provider Authorization:** `INTERNAL_SIMULATION_ONLY (Not Live Authorized)`
- **Display Rights:** `INTERNAL_RESEARCH_SIMULATION_ONLY`
- **Redistribution Rights:** `PROHIBITED`
- **Last Verified Source Response:** `NONE (zero outbound market-data requests executed)`
- **Classification:** `SIMULATED_RESEARCH`

| Symbol | Asset Class | Exchange (MIC) | Currency | Displayed Price | Exchange Bar (UTC) | Exchange TZ | Market Session (at 15:57 UTC Sun) | Status |
| --- | --- | --- | --- | ---: | --- | --- | --- | --- |
| `BRENT` | COMMODITY | GLOBAL_OTC (`XOFF`) | USD | `52.1211` | `2026-12-04T21:00:00Z` | UTC | `CLOSED` (OTC weekend pause) | `SIMULATED_RESEARCH` |
| `XAU/USD` | COMMODITY | GLOBAL_OTC (`XOFF`) | USD | `2498.5387` | `2026-12-04T21:00:00Z` | UTC | `CLOSED` (OTC weekend pause) | `SIMULATED_RESEARCH` |
| `NIFTY-24500CE` | DERIVATIVE | NSE (`XNSE`) | INR | `331.1921` | `2026-12-04T21:00:00Z` | Asia/Kolkata | `CLOSED` (Weekend) | `SIMULATED_RESEARCH` |
| `SPY-585P` | DERIVATIVE | NYSE (`XNYS`) | USD | `8.6595` | `2026-12-04T21:00:00Z` | America/New_York | `CLOSED` (Weekend) | `SIMULATED_RESEARCH` |
| `BTC/USD` | DIGITAL_ASSET | GLOBAL_OTC (`XOFF`) | USD | `40288.7836` | `2026-12-04T21:00:00Z` | UTC | `OPEN` (24/7 Digital Asset Market) | `SIMULATED_RESEARCH` |
| `7203.T` | EQUITY | TSE (`XTKS`) | JPY | `2134.905` | `2026-12-04T21:00:00Z` | Asia/Tokyo | `CLOSED` (00:57 local) | `SIMULATED_RESEARCH` |
| `AAPL` | EQUITY | NASDAQ (`XNAS`) | USD | `247.173` | `2026-12-04T21:00:00Z` | America/New_York | `CLOSED` (Weekend) | `SIMULATED_RESEARCH` |
| `AZN.L` | EQUITY | LSE (`XLON`) | GBP | `97.9712` | `2026-12-04T21:00:00Z` | Europe/London | `CLOSED` (Weekend) | `SIMULATED_RESEARCH` |
| `HDFCBANK.NS` | EQUITY | NSE (`XNSE`) | INR | `1709.0399` | `2026-12-04T21:00:00Z` | Asia/Kolkata | `CLOSED` (Weekend) | `SIMULATED_RESEARCH` |
| `INFY.BO` | EQUITY | BSE (`XBOM`) | INR | `1863.9681` | `2026-12-04T21:00:00Z` | Asia/Kolkata | `CLOSED` (Weekend) | `SIMULATED_RESEARCH` |
| `JPM` | EQUITY | NYSE (`XNYS`) | USD | `275.8563` | `2026-12-04T21:00:00Z` | America/New_York | `CLOSED` (Weekend) | `SIMULATED_RESEARCH` |
| `MSFT` | EQUITY | NASDAQ (`XNAS`) | USD | `357.5262` | `2026-12-04T21:00:00Z` | America/New_York | `CLOSED` (Weekend) | `SIMULATED_RESEARCH` |
| `NVDA` | EQUITY | NASDAQ (`XNAS`) | USD | `162.8749` | `2026-12-04T21:00:00Z` | America/New_York | `CLOSED` (Weekend) | `SIMULATED_RESEARCH` |
| `RELIANCE.NS` | EQUITY | NSE (`XNSE`) | INR | `2624.9214` | `2026-12-04T21:00:00Z` | Asia/Kolkata | `CLOSED` (Weekend) | `SIMULATED_RESEARCH` |
| `TCS.NS` | EQUITY | NSE (`XNSE`) | INR | `4213.9262` | `2026-12-04T21:00:00Z` | Asia/Kolkata | `CLOSED` (Weekend) | `SIMULATED_RESEARCH` |
| `IN-GSEC-10Y` | FIXED_INCOME | NSE (`XNSE`) | INR | `86.4628` | `2026-12-04T21:00:00Z` | Asia/Kolkata | `CLOSED` (Weekend) | `SIMULATED_RESEARCH` |
| `LQD-CORP` | FIXED_INCOME | NYSE (`XNYS`) | USD | `108.5272` | `2026-12-04T21:00:00Z` | America/New_York | `CLOSED` (Weekend) | `SIMULATED_RESEARCH` |
| `UST-10Y` | FIXED_INCOME | GLOBAL_OTC (`XOFF`) | USD | `83.1302` | `2026-12-04T21:00:00Z` | UTC | `CLOSED` (OTC weekend pause) | `SIMULATED_RESEARCH` |
| `EMBASSY.NS` | FUND_REAL_ASSET | NSE (`XNSE`) | INR | `446.8571` | `2026-12-04T21:00:00Z` | Asia/Kolkata | `CLOSED` (Weekend) | `SIMULATED_RESEARCH` |
| `NIFTYBEES.NS` | FUND_REAL_ASSET | NSE (`XNSE`) | INR | `237.296` | `2026-12-04T21:00:00Z` | Asia/Kolkata | `CLOSED` (Weekend) | `SIMULATED_RESEARCH` |
| `PPFAS-FLEXI` | FUND_REAL_ASSET | NSE (`XNSE`) | INR | `83.339` | `2026-12-04T21:00:00Z` | Asia/Kolkata | `CLOSED` (Weekend) | `SIMULATED_RESEARCH` |
| `SPY` | FUND_REAL_ASSET | NYSE (`XNYS`) | USD | `525.3324` | `2026-12-04T21:00:00Z` | America/New_York | `CLOSED` (Weekend) | `SIMULATED_RESEARCH` |
| `EUR/USD` | FX | GLOBAL_OTC (`XOFF`) | USD | `1.0497` | `2026-12-04T21:00:00Z` | UTC | `CLOSED` (OTC weekend pause) | `SIMULATED_RESEARCH` |
| `USD/INR` | FX | GLOBAL_OTC (`XOFF`) | INR | `72.2133` | `2026-12-04T21:00:00Z` | UTC | `CLOSED` (OTC weekend pause) | `SIMULATED_RESEARCH` |

---

## 4. Provider Fail-Closed Activation Readiness

All commercial market-data adapters (`nse-india-licensed`, `massive-us-equities`, `twelvedata-global-delayed`) remain fail-closed:
- Missing commercial API key or unsigned licensing attestation triggers deterministic **`HTTP 412 — PROVIDER_NOT_AUTHORIZED`** (verified in `tests/milestone18MarketDataAndRelease.test.ts` and `tests/milestone15ReleaseAndPilot.test.ts`).
- Zero unauthorized scraping, zero free-tier TOS violations, and ₹0 vendor spend incurred.
- Enabling genuine delayed/EOD or real-time market feeds is `BLOCKED_EXTERNAL` / `BLOCKED_APPROVAL` pending user-approved vendor API licensing and commercial display rights agreements.
