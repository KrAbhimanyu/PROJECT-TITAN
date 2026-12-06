# PROJECT TITAN — Global Market Data Provider Readiness & Vendor Comparison
## India (NSE / BSE) and United States (NYSE / NASDAQ) Evaluation

**Audit Date:** 2026-12-05  
**Activation Status:** **NO LIVE PROVIDER ACTIVATED.** All external market data adapters remain safely locked (`UNCONFIGURED` / `SIMULATED_RESEARCH` fallback) until authorized commercial API credentials, signed exchange redistribution agreements, and compliance sign-offs are provisioned.

---

## 1. Executive Summary & Legal Redistribution Reality

A critical architectural and legal distinction separates **personal/single-user research APIs** from **multi-user SaaS/mobile redistribution** (showing live or delayed exchange prices to end-users in PROJECT TITAN Web & Android):

- **India (NSE / BSE):** Raw real-time exchange market data IP belongs exclusively to **NSE Data & Analytics Ltd.** and **BSE Ltd.** Broker APIs (such as Zerodha Kite Connect) explicitly prohibit redistributing market data to third-party platforms. Retail plans from NSE-authorized vendors (TrueData, Global Datafeeds) cover single-user/internal use only; multi-user redistribution requires an enterprise/sub-vendor agreement plus fixed annual corporate vendor fees and per-user monthly exchange reporting fees.
- **United States (NYSE / NASDAQ):** Consolidated real-time US equity quotes (NBBO) come from the **SIP (Securities Information Processor)** tape (CTA/UTP), while single-venue **IEX** represents ~2–3% of US volume. Standard retail API plans (Massive/Polygon Individual, Alpaca Algo Trader Plus, Finnhub Personal, Alpha Vantage Standard) are restricted to **personal/internal use** and forbid public redistribution. Multi-user distribution requires commercial/enterprise agreements and exchange subscriber reporting (NYSE/Nasdaq/Cboe agreements).

---

## 2. India Market Data Vendor Comparison (NSE & BSE)

| Criterion | NSE Data & Analytics Ltd. (Direct) | BSE Information Products (Direct) | TrueData Financial Information | Global Datafeeds (GFDL) | Zerodha Kite Connect API |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **Exchange Coverage** | NSE (Cash, F&O, Currency, Debt, Indices) | BSE (Cash, Derivatives, Debt, Indices) | NSE (Cash, F&O, Currency), BSE, MCX | NSE (Cash, F&O, Currency), BSE, MCX | NSE, BSE, NFO, CDS, MCX (broker-scoped) |
| **Asset-Class Coverage** | Equities, Index/Stock Derivatives, Sovereign/Corp Debt, ETFs, REITs | Equities, Derivatives, Debt, Mutual Fund StAR reference | Equities, F&O, Options Chains + Greeks, Indices, Commodities | Equities, F&O, Options Chains, Commodities, Currency | Equities, F&O, Currency, Commodities, Mutual Funds |
| **Real-Time & Delayed** | L1, L2, L3, Tick-by-Tick (TBT), Delayed & EOD feeds | Real-time, 1-sec snapshots, delayed & EOD | Tick-by-tick real-time WebSocket + REST + EOD | Real-time (tick / 1-sec L1) WebSocket + REST | Real-time WebSocket ticks (Connect tier only) |
| **Historical Depth** | Multi-decade archival data products (separate tariff) | Historical EOD & intraday archival packs | Multi-year tick, 1-min, and EOD history | Tick, minute, daily, weekly, monthly history | Intraday minute & daily candles (Connect tier) |
| **Corporate Actions** | Official exchange corporate actions & index notices | Official BSE corporate announcements & actions | Corporate data APIs available in higher packs | Adjusted historical series + exchange notices | Basic instrument master; not a full CA feed |
| **Fundamentals** | Exchange filings (XBRL) — requires separate parsing | BSE corporate filings — requires separate parsing | Not primary focus (market data specialist) | Not primary focus (market data specialist) | Not provided |
| **Derivatives** | Full NSE F&O depth, OI, settlement prices | BSE Sensex/Bankex derivatives | Full Option Chain APIs with live Greeks | Specialized Realtime Option Chain API | F&O quotes & depth (broker account scoped) |
| **News & Macro** | Exchange regulatory announcements only | Exchange filings & announcements only | Limited to market/corporate events | Exchange notices only | Not provided |
| **Licensing Model** | Direct Exchange Data Vendor Agreement | Direct BSE Market Data / Sub-vendor Agreement | NSE/BSE/MCX authorized downstream vendor | NSE/BSE/MCX authorized downstream vendor | Broker execution API (not a data vendor) |
| **Redistribution Rights** | **YES** (under executed Domestic/International Vendor Tariff + user reporting) | **YES** (under executed BSE Information Distribution Agreement) | **NO** on retail plans; **Enterprise B2B** requires vendor + exchange agreement | **NO** on retail plans; **Enterprise B2B** requires vendor + exchange agreement | **STRICTLY PROHIBITED** for external display/redistribution |
| **API Rate Limits** | Dedicated leased line / colocation / multicast feed | Dedicated feed / API per vendor contract | Symbol pack caps (e.g., 50–500+ symbols per stream) | Plan-scoped symbol & REST call quotas | Strict per-second REST throttling (e.g., 3 req/s quotes; 10 req/s orders); max 3000 tokens/WS |
| **Reliability** | Primary exchange source of truth (99.9%+ SLA) | Primary exchange source of truth | Exchange-authorized vendor infrastructure | Established vendor supporting charting & web APIs | Retail broker API (subject to trading-hour peaks) |
| **Latency** | Ultra-low (direct exchange feed) | Ultra-low (direct exchange feed) | Low-latency tick-by-tick WebSocket | Low-latency (tick / 1-sec L1) | Sub-second WebSocket ticks for individual account |
| **Pricing (Official)** | Annual fixed vendor/site fees + monthly per-user exchange fees (per NSE Data Tariff) | Annual fixed license/connection + subscriber variable tariff | Retail APIs ~₹2,599/mo (standalone) to ~₹3,999/mo (RT+Hist) + 18% GST; Enterprise custom | Inquiry-based custom quote by segment & API type | Personal: ₹0 (no market data); Connect: ₹500/mo per app (personal/proprietary use only) |
| **Recommended TITAN Role** | **Long-term institutional direct feed** (Phase 3 scale) | **Long-term BSE direct feed** (Phase 3 scale) | **Primary India research & B2B enterprise evaluation** | **Secondary India multi-exchange redundancy candidate** | **Broker execution adapter ONLY** (never SaaS market data redistribution) |

---

## 3. United States Market Data Vendor Comparison (NYSE & NASDAQ)

| Criterion | Massive (formerly Polygon.io) | Alpaca Market Data API | Finnhub | Twelve Data | Alpha Vantage |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **Exchange Coverage** | All US Equities (SIP/NYSE/NASDAQ/Cboe), Options (OPRA), Indices, FX, Crypto, Futures | US Equities (IEX free; full SIP paid), US Options (OPRA via enterprise), Crypto | US Equities (NYSE/NASDAQ), Global exchanges, FX, Crypto | US Equities, 50+ global exchanges (incl. NSE/BSE delayed/EOD), FX, Crypto | US Equities (NASDAQ official partner), Global, FX, Crypto, Commodities |
| **Asset-Class Coverage** | Equities, Options, Indices, Forex, Crypto, Futures | Equities, ETFs, Options, Crypto | Equities, ETFs, FX, Crypto, Macro | Equities, ETFs, Mutual Funds, Indices, FX, Crypto | Equities, ETFs, FX, Crypto, Commodities, Macro Indicators |
| **Real-Time & Delayed** | Basic: EOD; Starter/Dev: 15-min delayed (`wss://delayed.massive.com`); Advanced: Real-time (`wss://socket.massive.com`) | Free: IEX real-time + SIP 15-min delayed; Algo Trader Plus: Full US SIP real-time | Real-time US trades (plan-dependent) + WebSockets | Real-time & delayed WebSocket/REST (exchange-dependent) | Real-time (US premium entitlement) + 15-min delayed + EOD |
| **Historical Depth** | 2 yrs (Basic) / 5 yrs (Starter) / 10 yrs (Dev) / 20+ yrs (Advanced) + bulk Flat Files | 7+ years historical bars, quotes, trades | Multi-year historical OHLCV & tick (paid tiers) | Multi-decade EOD & deep intraday history | 20+ years daily & intraday history |
| **Corporate Actions** | Splits, dividends, ticker changes, IPOs (all tiers) | Corporate actions API (splits, dividends, mergers) | Splits, dividends, IPO calendar | Splits, dividends, earnings calendar | Splits & dividends adjusted series |
| **Fundamentals** | Financials, balance sheets & ratios (Advanced / Business) | Limited (focused on execution & price data) | Strong: SEC filings, financials, earnings, insider txns | Fundamentals & ratios on higher tiers | Strong: income statement, balance sheet, cash flow, earnings |
| **Derivatives** | Full OPRA Options chains, Greeks, trades/quotes (separate product tier) | Options market data (OPRA on paid/Broker tiers) | Limited option chain coverage | Options data limited compared to OPRA specialists | Historical/realtime US options on premium tiers |
| **News & Macro** | Ticker news & sentiment feeds | Benzinga/news API endpoint | Strong: market news, company news, economic calendar | Market news & macro endpoints | Alpha Intelligence news sentiment + US macro (CPI, GDP, Fed Funds) |
| **Licensing Model** | Individual (Personal) vs. Business/Commercial (`massive.com/business`) + mandatory exchange agreements | Retail Personal vs. Broker API Enterprise Partner tiers | Self-serve Personal vs. Custom Enterprise Agreement | Self-serve Developer (internal non-display) vs. Enterprise White-Label | Self-serve Developer vs. NASDAQ-compliant Enterprise |
| **Redistribution Rights** | **NO** on individual plans; **YES** only under Commercial/Business contract + exchange agreements | **NO** for retail SIP; **YES** only via Alpaca Broker API Partner Enterprise agreements | **NO** on self-serve plans; **YES** only via Enterprise contract | **Restricted** — attribution required; commercial redistribution requires Enterprise agreement | **NO** on standard tiers; requires Enterprise exchange license |
| **API Rate Limits** | Basic: 5 calls/min; Paid: Unlimited REST calls (concurrent WS caps, e.g., 3+) | Free: 200 RPM, 30 WS symbols; Paid: Unlimited / 1,000–10,000+ RPM on Broker API (`X-RateLimit-*` headers) | Free: 60 calls/min (30/sec burst); Paid: 150–900+ calls/min | Credit model: Free 8 credits/min & 800/day; Paid 377–1,500+ credits/min, no daily cap | Free: 25 req/day; Paid: 75+ req/min, no daily cap |
| **Reliability** | High (direct exchange feeds, bulk S3 flat files, status SLA) | High (production broker-grade infrastructure, 429 headers) | Good (broad fundamental & news breadth) | Good (broad multi-exchange normalized REST/WS) | Stable for research/EOD; lower concurrency for tick streaming |
| **Latency** | Low-latency WebSockets & REST | Low-latency SIP/IEX WebSockets | Low-to-moderate latency | Moderate latency (multi-exchange normalized) | Moderate (research-oriented, not HFT) |
| **Pricing (Official)** | Basic $0; Starter $29/mo; Dev $79/mo; Advanced $199/mo (Personal); Business custom | Free $0; Algo Trader Plus $99/mo (Personal); Broker API Enterprise $0–$2,000+/mo | Free $0; Paid self-serve tiers; Enterprise custom quote | Basic $0; Grow/Pro/Ultra paid tiers; Enterprise custom | Free $0; Premium starts ~$49.99/mo; Enterprise custom |
| **Recommended TITAN Role** | **Primary US Equities, Options & Flat-File Historical Candidate** (Commercial Business tier) | **Secondary US Equities SIP & US Broker API Candidate** (Broker Partner tier) | **Primary US Fundamentals, SEC Filings & News Candidate** (Enterprise tier) | **Expansion Multi-Exchange Backup (UK/EU/JP/SG)** | **Macro Series (CPI/GDP/Rates) Supplement** |

---

## 4. Recommended Phased Integration Architecture (Compliance-First)

1. **Current State (Verified Safe):** `titan-reference-sim-v1` operates exclusively in `SIMULATED_RESEARCH` mode with zero fabricated live claims and live broker execution deterministically locked.
2. **Phase 1 (US Commercial Research Launch):** Execute Commercial Business Agreement with **Massive (Polygon)** for US equities/options/corporate actions + **Finnhub Enterprise** for SEC filings/fundamentals. Store credentials strictly in server secrets (`MASSIVE_API_KEY`, `FINNHUB_API_KEY`); activate `DataQualityEngine` stale-tick circuit breaker (`> 900s` -> fail-closed).
3. **Phase 2 (India Commercial Launch):** Execute B2B/Sub-Vendor agreement with **TrueData** or **Global Datafeeds** (with formal NSE Data & Analytics Ltd. / BSE display & per-user reporting compliance). Keep **Zerodha Kite Connect** strictly isolated inside the Broker Execution Adapter layer (never feeding market data to non-authenticated users).
4. **Phase 3 (Global Expansion — UK, EU, Japan, Singapore, UAE):** Layer **Twelve Data Enterprise** or regional exchange-authorized vendors behind the existing `MarketDataProvider` interface and `exchanges` timezone/holiday calendar.

---

## 5. Official Source References

1. **Massive (formerly Polygon.io) Official Pricing & Docs:** `https://massive.com/pricing` and `https://massive.com/docs` (Individual vs. Commercial redistribution policies, `wss://socket.massive.com` vs. `wss://delayed.massive.com`, exchange agreements).
2. **Alpaca Official Market Data Documentation:** `https://docs.alpaca.markets/docs/market-data` and Broker API Market Data tiers (IEX vs. SIP, 200 RPM free tier, `X-RateLimit-*` headers, redistribution restrictions).
3. **NSE Data & Analytics Ltd. (Official Exchange Tariff & Authorized Vendors):** `https://www.nseindia.com` — Authorized Data Vendors directory and Real-Time Market Data Tariff for Domestic/International Vendors.
4. **BSE India Information Products & Tariff Schedules:** `https://www.bseindia.com` — Domestic/International Information Products Tariff and Market Data Guidelines.
5. **TrueData Financial Information Pvt. Ltd.:** `https://www.truedata.in` — NSE/BSE/MCX Authorized Real-Time & Historical API plans and enterprise licensing terms.
6. **Global Datafeeds (Global Financial Datafeeds LLP):** `https://globaldatafeeds.in` — NSE/BSE/MCX Authorized Realtime, Historical, and Option Chain APIs.
7. **Zerodha Kite Connect Official Terms & Pricing:** `https://kite.trade` / `https://zerodha.com` — Personal (₹0, no data) vs. Connect (₹500/mo) plans and explicit prohibition on external market data redistribution.
8. **Finnhub Official Pricing & Docs:** `https://finnhub.io/pricing` (60 calls/min free tier, Personal vs. Enterprise redistribution agreement).
9. **Twelve Data Official Pricing & Docs:** `https://twelvedata.com/pricing` (credit-based rate limits, 800 req/day free tier, attribution & commercial distribution terms).
10. **Alpha Vantage Official Premium & Docs:** `https://www.alphavantage.co/premium/` (25 req/day free tier, $49.99/mo paid starting tier, NASDAQ exchange licensing terms).
