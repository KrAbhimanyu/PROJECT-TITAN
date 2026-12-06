# PROJECT TITAN — Data Provider Strategy & Provenance Policy

## 1. Provider Abstraction (`src/server/providers/marketDataProvider.ts`)
PROJECT TITAN never couples business logic or UI components to a single vendor. Every market dataset enters through `MarketDataProvider` adapters declaring:
- `providerId`
- `dataMode`: `LIVE_LICENSED` | `DELAYED_PUBLIC` | `SIMULATED_RESEARCH`
- `asOfUtc`: Exact data timestamp
- `freshnessSeconds`: Age in seconds
- `licenseStatus`: `ACTIVE` | `UNCONFIGURED_REQUIRES_KEY` | `BLOCKED_REDISTRIBUTION`

## 2. Explicit Licensing & Non-Fabrication Guarantee
- **Unconfigured Live Feeds:** When `ALPHAVANTAGE_API_KEY` or `FINNHUB_API_KEY` (or licensed NSE/BSE/NYSE feeds) are absent from `process.env`, PROJECT TITAN serves deterministic, reproducible `SIMULATED_RESEARCH` historical OHLCV and multi-asset benchmark datasets stored in SQLite so users can rigorously inspect technicals, fundamentals, bonds, derivatives, backtests, and paper trading.
- **Zero Deception:** Every API response and workspace banner transparently flags `SIMULATED_RESEARCH` datasets as *"Simulated Research Dataset — Not Live Market Data"*, and Risk Guardian deterministically blocks any attempt to submit live broker orders when `dataMode !== 'LIVE_LICENSED'` or `freshnessSeconds > maxStaleSeconds`.
- **Real-Time Public Intelligence:** News, macro commentary, and earnings catalysts powered by the TITAN AI Brain use server-side Gemini 4 Hydrogen with Google Search Grounding (`googleSearch: {}`), returning real web citation URLs and retrieval timestamps.
