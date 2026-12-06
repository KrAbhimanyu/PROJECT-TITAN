# PROJECT TITAN — Market Data Truth Audit (Milestone 17)

**Audit Timestamp (UTC):** `2026-12-06T15:40:27.423Z`  
**Audit Mode:** Strictly Read-Only (zero database mutations, zero external provider activations, zero fabricated labels)  
**Overall Task Classification:** `VERIFIED` (Complete Pipeline Audit & Provenance CSV Generated)  
**Machine-Readable Provenance File:** `docs/milestone-17/INSTRUMENT_DATA_PROVENANCE.csv` (`24` displayed instruments + header = `25` rows)  
**Verification Script:** `node deploy/market-data-truth-audit.mjs http://localhost:3000 --write-csv docs/milestone-17/INSTRUMENT_DATA_PROVENANCE.csv`

---

## 1. Classification Totals Across All Displayed Instruments

| Classification | Count | Instruments |
| --- | :-: | --- |
| `VERIFIED_REAL_TIME` | **0** | None |
| `VERIFIED_DELAYED` | **0** | None |
| `VERIFIED_HISTORICAL` | **0** | None |
| `SIMULATED_RESEARCH` | **24** | All 24 displayed instruments across Equities (10), Fixed Income (3), FX (2), Commodities (2), Derivatives (2), Funds/ETFs/REITs (4), and Digital Assets (1) |
| `UNKNOWN_UNVERIFIED` | **0** | None |

---

## 2. Complete End-to-End Data Path Trace

```text
Frontend (src/App.tsx, src/client/api.ts, MarketWorkspaces.tsx, Milestone13Workspaces.tsx, TradingAndRiskWorkspaces.tsx, WealthAndGovernanceWorkspaces.tsx)
  │  Requests internal API endpoints:
  │  GET /api/v1/instruments, GET /api/v1/instruments/:id, GET /api/v1/markets/overview, GET /api/v1/markets/provenance/:id
  │  No client-side price ticking or synthetic price mutation. Displays exact API values.
  ▼
API Layer (src/server/routes/apiV1.ts)
  │  • GET /api/v1/instruments       -> listInstruments(db) (direct SQLite query, no cache)
  │  • GET /api/v1/instruments/:id   -> getInstrumentById(db) + getOhlcvPointInTime(db)
  │  • GET /api/v1/markets/overview  -> 15s in-memory overviewCache + static hardcoded REFERENCE_FX_TO_USD (src/shared/financeEngine.ts)
  ▼
Market Data Service (src/server/providers/marketDataProvider.ts)
  │  Queries SQLite WAL (data/titan.db: instruments, ohlcv_bars, exchanges, fundamentals, corporate_actions).
  │  Computes changePct from (last_price - prev_close)/prev_close and freshnessSeconds from (Date.now() - as_of_utc).
  ▼
Provider Adapter (src/server/providers/providerAdapterFramework.ts)
  │  • Active adapter: TitanReferenceSimAdapter ('titan-reference-sim-v1') -> wraps local SQLite queries only.
  │  • Commercial adapters (nse-bse-official-vendor, us-massive-polygon-adapter, global-twelvedata-finnhub-adapter):
  │    LicensedCommercialAdapterStub -> unconditionally throws NormalizedProviderError('UNCONFIGURED_REQUIRES_LICENSE').
  │    Static code inspection confirms ZERO outbound HTTP fetch() or WebSocket market-data client calls exist.
  ▼
External Provider
  │  NONE CALLED (0 outbound market-data requests).
  │  Verified env vars: ALPHAVANTAGE_API_KEY=false, FINNHUB_API_KEY=false,
  │  TITAN_NSE_LICENSED_API_KEY=false, TITAN_MASSIVE_API_KEY=false.
  │  (GEMINI_API_KEY=true is used solely for AI research/web grounding, never for instrument prices or OHLCV bars.)
  ▼
Database / Cache (data/titan.db — SQLite WAL)
  │  Populated once during bootstrap by seedReferenceData(db) at 2026-12-06T05:26:06.592Z:
  │  generateDeterministicOhlcv() synthesizes 180 weekday bars ending 2026-12-04 (available_at_utc = 2026-12-04T21:00:00.000Z)
  │  using a deterministic LCG PRNG + Box-Muller geometric Brownian motion starting from basePrice * 0.88.
  │  instruments.last_price = bars[179].close; prev_close = bars[178].close; provider_id = 'titan-reference-sim-v1'; data_mode = 'SIMULATED_RESEARCH'.
  ▼
Frontend Display
     Renders exact SQLite-seeded numbers (0.0000 delta vs DB) with explicit SIMULATED_RESEARCH provenance notice (isLiveAuthorized: false).
```

---

## 3. Price Comparison & Telemetry Discrepancies

### 3.1 Price Comparison
- **Displayed Frontend / API `lastPrice` vs. SQLite `instruments.last_price` & `ohlcv_bars[2026-12-04].close`:** Exact match (`0.0000` delta) across all 24 instruments (`allDisplayedMatchSqliteSeed: true`).
- **Displayed `lastPrice` vs. Original Upstream Provider Response:** **No upstream provider response exists** because zero external market-data API calls occurred. Synthetic prices visibly diverge from real-world market prices (e.g., `BTC/USD = 40,288.7836`, `USD/INR = 72.2133`, `MSFT = 357.5262`, `BRENT = 52.1211`, `UST-10Y = 83.1302`).

### 3.2 Telemetry & Provenance Discrepancies Observed (Logged Without Altering Pipeline)
1. **`src/server/services/dataQualityEngine.ts` (lines 42, 74, 90):** `/api/v1/markets/readiness` emits `lastSuccessfulUpdateUtc: new Date().toISOString()` dynamically on every request for `titan-reference-sim-v1` and `gemini-4-hydrogen-grounding` instead of an actual last fetch timestamp.
2. **`src/server/services/providerActivation.ts` (line 568):** `/api/v1/markets/provenance/:id` sets `lastSuccessfulSyncUtc: inst.asOfUtc` (`2026-12-06T05:26:06.592Z`), which is the local DB seed timestamp rather than an external sync timestamp.
3. **`src/server/providers/marketDataProvider.ts` (line 160) & `src/server/routes/apiV1.ts` (line 480):** `freshnessSeconds` measures age since DB seeding (`36,861 s`) rather than bar observation (`2026-12-04T21:00:00.000Z`, `153,627 s`), and readiness checks pass `maxStaleSeconds = 86400 * 30` (30 days).
4. **`src/shared/financeEngine.ts` (line 47) & `src/server/routes/apiV1.ts` (line 458):** `fxReferenceRatesToUsd` in `/api/v1/markets/overview` is a static hardcoded table independent of both live FX feeds and the simulated `USD/INR` / `EUR/USD` SQLite rows.
5. **`src/server/providers/marketDataProvider.ts` (line 100):** `BTC/USD` shares `GLOBAL_OTC` with FX/Commodities, reporting `isOpenNow: false` on weekends despite the note citing `(Crypto 24/7)`.

---

## 4. Instrument-by-Instrument Summary (Full Columns in `INSTRUMENT_DATA_PROVENANCE.csv`)

For all 24 instruments: `provider_id = titan-reference-sim-v1`, `upstream_request_occurred = NO`, `original_upstream_response_timestamp_utc = NONE`, `last_successful_external_retrieval_utc = NEVER`, `local_db_seed_timestamp_utc = 2026-12-06T05:26:06.592Z`, `exchange_bar_timestamp_utc = 2026-12-04T21:00:00.000Z`, `is_live_authorized = NO`, `licensing_state = INTERNAL_SIMULATION_NO_COMMERCIAL_LICENSE`, `displayed_vs_db_delta = 0`.

| Instrument ID | Symbol | Exchange (MIC) | Currency | Displayed `lastPrice` | Timezone & Session Status (`15:40Z` Sun) | Age (Seed / Bar) | Classification |
| --- | --- | --- | :-: | --: | --- | --- | --- |
| `inst-cmd-brent` | `BRENT` | `GLOBAL_OTC` (`XOFF`) | `USD` | `52.1211` | `UTC` · Closed (Weekend pause) | `36,861s` / `153,627s` | `SIMULATED_RESEARCH` |
| `inst-cmd-gold` | `XAU/USD` | `GLOBAL_OTC` (`XOFF`) | `USD` | `2498.5387` | `UTC` · Closed (Weekend pause) | `36,861s` / `153,627s` | `SIMULATED_RESEARCH` |
| `inst-drv-nifty-call` | `NIFTY-24500CE` | `NSE` (`XNSE`) | `INR` | `331.1921` | `Asia/Kolkata` · Closed (Sun 21:10) | `36,861s` / `153,627s` | `SIMULATED_RESEARCH` |
| `inst-drv-spy-put` | `SPY-585P` | `NYSE` (`XNYS`) | `USD` | `8.6595` | `America/New_York` · Closed (Sun 10:40) | `36,861s` / `153,627s` | `SIMULATED_RESEARCH` |
| `inst-crypto-btc` | `BTC/USD` | `GLOBAL_OTC` (`XOFF`) | `USD` | `40288.7836` | `UTC` · Closed (Weekend pause) | `36,861s` / `153,627s` | `SIMULATED_RESEARCH` |
| `inst-tse-7203` | `7203.T` | `TSE` (`XTKS`) | `JPY` | `2134.9050` | `Asia/Tokyo` · Closed (00:40 Mon) | `36,861s` / `153,627s` | `SIMULATED_RESEARCH` |
| `inst-nasdaq-aapl` | `AAPL` | `NASDAQ` (`XNAS`) | `USD` | `247.1730` | `America/New_York` · Closed (Sun 10:40) | `36,861s` / `153,627s` | `SIMULATED_RESEARCH` |
| `inst-lse-azn` | `AZN.L` | `LSE` (`XLON`) | `GBP` | `97.9712` | `Europe/London` · Closed (Sun 15:40) | `36,861s` / `153,627s` | `SIMULATED_RESEARCH` |
| `inst-nse-hdfcbank` | `HDFCBANK.NS` | `NSE` (`XNSE`) | `INR` | `1709.0399` | `Asia/Kolkata` · Closed (Sun 21:10) | `36,861s` / `153,627s` | `SIMULATED_RESEARCH` |
| `inst-bse-infy` | `INFY.BO` | `BSE` (`XBOM`) | `INR` | `1863.9681` | `Asia/Kolkata` · Closed (Sun 21:10) | `36,861s` / `153,627s` | `SIMULATED_RESEARCH` |
| `inst-nyse-jpm` | `JPM` | `NYSE` (`XNYS`) | `USD` | `275.8563` | `America/New_York` · Closed (Sun 10:40) | `36,861s` / `153,627s` | `SIMULATED_RESEARCH` |
| `inst-nasdaq-msft` | `MSFT` | `NASDAQ` (`XNAS`) | `USD` | `357.5262` | `America/New_York` · Closed (Sun 10:40) | `36,861s` / `153,627s` | `SIMULATED_RESEARCH` |
| `inst-nasdaq-nvda` | `NVDA` | `NASDAQ` (`XNAS`) | `USD` | `162.8749` | `America/New_York` · Closed (Sun 10:40) | `36,861s` / `153,627s` | `SIMULATED_RESEARCH` |
| `inst-nse-reliance` | `RELIANCE.NS` | `NSE` (`XNSE`) | `INR` | `2624.9214` | `Asia/Kolkata` · Closed (Sun 21:10) | `36,861s` / `153,627s` | `SIMULATED_RESEARCH` |
| `inst-nse-tcs` | `TCS.NS` | `NSE` (`XNSE`) | `INR` | `4213.9262` | `Asia/Kolkata` · Closed (Sun 21:10) | `36,861s` / `153,627s` | `SIMULATED_RESEARCH` |
| `inst-bond-in10y` | `IN-GSEC-10Y` | `NSE` (`XNSE`) | `INR` | `86.4628` | `Asia/Kolkata` · Closed (Sun 21:10) | `36,861s` / `153,627s` | `SIMULATED_RESEARCH` |
| `inst-bond-igcorp` | `LQD-CORP` | `NYSE` (`XNYS`) | `USD` | `108.5272` | `America/New_York` · Closed (Sun 10:40) | `36,861s` / `153,627s` | `SIMULATED_RESEARCH` |
| `inst-bond-us10y` | `UST-10Y` | `GLOBAL_OTC` (`XOFF`) | `USD` | `83.1302` | `UTC` · Closed (Weekend pause) | `36,861s` / `153,627s` | `SIMULATED_RESEARCH` |
| `inst-reit-embassy` | `EMBASSY.NS` | `NSE` (`XNSE`) | `INR` | `446.8571` | `Asia/Kolkata` · Closed (Sun 21:10) | `36,861s` / `153,627s` | `SIMULATED_RESEARCH` |
| `inst-etf-niftybees` | `NIFTYBEES.NS` | `NSE` (`XNSE`) | `INR` | `237.2960` | `Asia/Kolkata` · Closed (Sun 21:10) | `36,861s` / `153,627s` | `SIMULATED_RESEARCH` |
| `inst-mf-ppfas` | `PPFAS-FLEXI` | `NSE` (`XNSE`) | `INR` | `83.3390` | `Asia/Kolkata` · Closed (Sun 21:10) | `36,861s` / `153,627s` | `SIMULATED_RESEARCH` |
| `inst-etf-spy` | `SPY` | `NYSE` (`XNYS`) | `USD` | `525.3324` | `America/New_York` · Closed (Sun 10:40) | `36,861s` / `153,627s` | `SIMULATED_RESEARCH` |
| `inst-fx-eurusd` | `EUR/USD` | `GLOBAL_OTC` (`XOFF`) | `USD` | `1.0497` | `UTC` · Closed (Weekend pause) | `36,861s` / `153,627s` | `SIMULATED_RESEARCH` |
| `inst-fx-usdinr` | `USD/INR` | `GLOBAL_OTC` (`XOFF`) | `INR` | `72.2133` | `UTC` · Closed (Weekend pause) | `36,861s` / `153,627s` | `SIMULATED_RESEARCH` |
