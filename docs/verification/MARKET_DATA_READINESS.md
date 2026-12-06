# PROJECT TITAN — Market Data Readiness & Data Quality Report

**Verification Suite:** `tests/aiAndMarketData.test.ts` (Task 6 checks: PASSED)  
**Live Readiness Endpoint:** `GET /api/v1/markets/readiness` (HTTP 200 verified on `localhost:3000`; 4 providers registered, `dqHealthy: true` on reference dataset)

---

## 1. Provider Readiness Registry (12-Field Governance Contract)

| Provider ID | Classification | Asset Classes | Exchanges | Licensing Status | Redistribution | Typical Latency | Cost Model | Live Execution |
|---|---|---|---|---|---|---|---|---|
| `titan-reference-sim-v1` | `SIMULATED_RESEARCH` | All 7 asset classes | NSE, BSE, NYSE, NASDAQ, LSE, TSE, SGX, DFM, GLOBAL_OTC | `ACTIVE_INTERNAL_SIM` | `INTERNAL_RESEARCH_ONLY` | 2 ms | $0/mo (internal) | **BLOCKED (`false`)** |
| `nse-bse-official-vendor` | `LIVE_LICENSED` | Equity, Derivative, Fixed Income, Funds | NSE, BSE | `UNCONFIGURED_REQUIRES_LICENSE` | `PROHIBITED_WITHOUT_CONTRACT` | 85 ms | $1,500–$4,500/mo + exchange fees | **BLOCKED (`false`)** |
| `us-equities-sip-adapter` | `LIVE_LICENSED` / `DELAYED_PUBLIC` | Equity, Funds, FX | NYSE, NASDAQ | `UNCONFIGURED_REQUIRES_LICENSE` | `PROHIBITED_WITHOUT_CONTRACT` | 180 ms | $49–$499/mo + display license | **BLOCKED (`false`)** |
| `gemini-4-hydrogen-grounding` | `DELAYED_PUBLIC` | All 7 (News/Filings/Macro) | `GLOBAL_PUBLIC_WEB` | Configured when `GEMINI_API_KEY` set | `PUBLIC_CITATION_LINKS` | 2,400 ms | Token + grounding metered | **BLOCKED (`false`)** |

---

## 2. Deterministic Data Quality & Reconciliation Verification

Tested via `auditMarketDataQuality()` in `src/server/services/dataQualityEngine.ts`:

| Fault Scenario | Detection Rule | Verified Outcome |
|---|---|---|
| **Stale Data** | `ageSec > maxStaleSeconds` (`7200s > 900s`) | Flagged `CRITICAL: STALE_DATA`; `liveExecutionEligible = false` |
| **Duplicate Candles** | Repeated `barDate` within series | Flagged `CRITICAL: DUPLICATE_CANDLES`; `healthy = false` |
| **Missing Candle Gaps** | Consecutive bar calendar gap `> 5` days | Flagged `WARNING: MISSING_CANDLES` |
| **Unadjusted Price / OHLC Anomaly** | `high < close`, `close <= 0`, or `>35%` daily jump without known corporate action | Flagged `CRITICAL: PRICE_ANOMALY` |
| **Known Corporate Action Split** | 2:1 split (`200 -> 100`) on registered `knownCorporateActionDates` | Accepted cleanly (`healthy = true`) without false positive |
| **Cross-Source Price Conflict** | Primary vs secondary divergence `> 0.50%` (`180` vs `170`) | Flagged `CRITICAL: SOURCE_CONFLICT`; blocks live execution |

All simulated research data remains visibly tagged `SIMULATED_RESEARCH` in every API envelope and UI banner. No unlicensed external feeds were activated.
