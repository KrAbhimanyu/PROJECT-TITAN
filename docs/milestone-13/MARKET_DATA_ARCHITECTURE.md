# PROJECT TITAN — Milestone 13: Market-Data Provider Adapter & Data Quality Architecture

**Date:** 2026-04-06  
**Code Modules:**  
- `src/server/providers/providerAdapterFramework.ts`  
- `src/server/services/dataQualityEngine.ts`  
- `src/server/routes/apiV1.ts` (`/api/v1/markets/providers/adapters`, `/api/v1/instruments/:id/canonical`, `/api/v1/markets/quality-audit`)

---

## 1. Provider-Independent Adapter Framework

All market-data access is mediated through the `MarketDataProviderAdapter` interface and executed via `ProviderAdapterRegistry.executeWithGuard()`:

- **Capabilities Covered:** Instrument search, canonical metadata, historical OHLCV, quotes, fundamentals, corporate actions, exchange status, market calendar, news/macro, and options snapshots.
- **Deterministic Guards Enforced on Every Call:**
  1. **Entitlement & Licensing Check:** Requests specifying `requireLiveEntitlement: true` fail closed (`ENTITLEMENT_DENIED`) unless the adapter is commercially licensed for `LIVE` data.
  2. **Credential Gate:** Commercial adapters (`nse-bse-official-vendor`, `us-massive-polygon-adapter`, `global-twelvedata-finnhub-adapter`) deterministically throw `NormalizedProviderError('UNCONFIGURED_REQUIRES_LICENSE')` unless valid credentials exist.
  3. **Per-Provider Sliding-Window Rate Limiter:** Enforces `rateLimitPerMinute` and emits `RATE_LIMITED` with usage counter increments.
  4. **Timeout + Exponential Backoff Retries:** Enforces `timeoutMs` and retries transient `PROVIDER_UNAVAILABLE` / `TIMEOUT` failures up to `maxRetries` using `baseBackoffMs * 2^(attempt-1)`.
  5. **Provenance & Cost Ledger:** Every response is wrapped in `ProviderProvenanceEnvelope<T>` containing `providerId`, `classification`, `fetchedAtUtc`, `dataTimestampUtc`, `freshnessSeconds`, `latencyMs`, `estimatedCostUsd`, and `entitlementVerified`.

---

## 2. Canonical Instrument Metadata & Progressive Global Coverage

`enrichInstrumentCanonicalMetadata()` adds non-breaking institutional metadata without altering existing instrument rows:
- **ISO 10383 MIC Codes:** `NSE -> XNSE`, `BSE -> XBOM`, `NYSE -> XNYS`, `NASDAQ -> XNAS`, `LSE -> XLON`, `TSE -> XTKS`, `SGX -> XSES`, `DFM -> XDFM`, `GLOBAL_OTC -> XOFF`.
- **FIGI Mapping Status:** Explicitly reports `UNMAPPED_REQUIRES_OPENFIGI_SYNC` when unmapped (never invented).
- **Contract Specs:** Lot size, tick size, settlement currency, trading timezone, and local session hours.
- **Progressive Global Coverage Matrix:** Tracks Phase 1 (India), Phase 2 (US), and Phase 3 (UK, Japan, Singapore, UAE) with honest `activeDataClassification: 'SIMULATED_RESEARCH'` and `liveFeedReadiness: 'BLOCKED_REQUIRES_COMMERCIAL_LICENSE'`.

---

## 3. Enhanced Market-Data Quality Engine

`auditMarketDataQuality()` and `assertCriticalDataQualityForAction()` validate:
- `STALE_DATA` (age > `maxStaleSeconds`)
- `TIMEZONE_ERROR` (missing explicit UTC/offset designation or future timestamps)
- `CURRENCY_MISMATCH` (reported currency != canonical currency)
- `MISSING_CANDLES` (empty series or >5 calendar day gaps)
- `DUPLICATE_CANDLES` (duplicate `barDate` entries)
- `OUT_OF_ORDER_EVENTS` (non-monotonic bar transitions)
- `NEGATIVE_OR_IMPOSSIBLE_PRICE` (<= 0, NaN, Infinity, or > 10,000,000)
- `PRICE_ANOMALY` (invalid OHLC bounds or >35% jump not explained by `knownCorporateActionDates`)
- `DELAYED_OR_INCOMPLETE` (missing/negative volume)
- `SOURCE_CONFLICT` (>0.50% cross-source divergence)

**Zero Silent Substitution Invariant:** When any `CRITICAL` issue is present, `dependentActionsBlocked` is set to `true`, `liveExecutionEligible` is `false`, and `assertCriticalDataQualityForAction()` blocks dependent research/simulated orders with explicit `blockingReasons`.
