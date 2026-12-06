# PROJECT TITAN — Milestone 13: Global Market-Data Provider Evaluation

**Date:** 2026-04-06  
**Status:** `VERIFIED_IN_DEV` (Architectural & Vendor Evaluation Complete; Commercial Feeds `BLOCKED_EXTERNAL` pending paid vendor contracts)

---

## 1. Licensing & Redistribution Integrity Policy

PROJECT TITAN enforces a strict licensing boundary:
- Unlicensed scraping or unauthorized redistribution of live exchange ticks is strictly prohibited.
- No market or instrument is labeled `LIVE` until an authorized commercial contract, API key, and display/redistribution license are active.
- Until commercial feeds are activated, all workspace views explicitly display `SIMULATED_RESEARCH` (or `DELAYED` / `HISTORICAL` / `UNAVAILABLE` where applicable).

---

## 2. India Markets Evaluation (NSE & BSE)

| Vendor / Source | Coverage | Delivery & Latency | Redistribution Rights | Typical Commercial Cost | Recommendation |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **NSE Data & Analytics (DotEx)** | NSE Cash Equities, F&O, Indices, Debt | Direct Leased Line / Co-lo / Authorized Vendor Feed (<50ms) | Full commercial web/mobile redistribution permitted upon signing NSE Data Vendor Agreement & paying per-user display fees | High: Annual fixed license + per-user real-time display fees (~$2,500–$6,000+/mo equivalent) | **Primary Production Target** for licensed live NSE display & multi-user beta/GA. |
| **BSE Market Data Services** | BSE Equities, SME, Mutual Fund Star, Debt | Direct / Authorized Redistributor Feed | Requires BSE Data Dissemination Agreement & per-terminal reporting | Moderate-High (~$1,000–$3,000+/mo + per-user fees) | **Secondary India Exchange** to pair with NSE for dual-exchange coverage. |
| **TrueData (Authorized NSE/MCX Vendor)** | NSE Equities, F&O, MCX Commodities | WebSocket + REST (~100–250ms) | Personal/desk use allowed on standard plans; multi-user app redistribution requires explicit B2B redistribution addendum | Low-Moderate for dev/internal (~$50–$250/mo); custom B2B pricing for multi-user redistribution | **Best Near-Term Sandbox / Staging Vendor** while negotiating B2B redistribution terms. |
| **Global Datafeeds (GFDL)** | NSE, NFO, MCX, CDS | WebSocket + REST (~100–300ms) | Authorized NSE vendor; B2B commercial redistribution requires vendor + exchange sign-off | Similar to TrueData; custom enterprise redistribution tier | **Viable India Staging Alternative** with mature corporate-action adjusted history. |
| **Zerodha Kite Connect** | NSE, BSE, NFO, MCX | WebSocket + REST (broker-authenticated) | **STRICTLY PROHIBITED for multi-user market-data redistribution.** Restricted to individual authenticated broker account holder only. | INR 2,000/mo per developer app (non-redistributable) | **NOT approved for shared market data.** Evaluate only for individual user-authenticated portfolio sync / broker OAuth in future phases. |

---

## 3. US & Global Markets Evaluation (NYSE, NASDAQ, UK, Japan, Singapore, UAE)

| Vendor / Source | Coverage | Delivery & Latency | Redistribution Rights | Typical Commercial Cost | Recommendation |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **Massive (formerly Polygon.io)** | US Equities (SIP/IEX), Options (OPRA), FX, Crypto | WebSocket + REST + Flat Files (<100ms) | Business / Commercial redistribution plans explicitly supported (with NASDAQ Basic / CTA / UTP / OPRA exchange display fees passed through) | Developer ~$29–$199/mo (non-commercial); Business/Commercial $499–$1,999+/mo + exchange fees | **Primary Production Target for US Equities & Options** (clean adapter contract already stubbed as `us-massive-polygon-adapter`). |
| **Alpaca Market Data** | US Equities (IEX free / SIP paid), Crypto | WebSocket + REST | Individual/broker-tied use; multi-user commercial redistribution requires separate SIP/exchange vendor agreement | $9–$99/mo (individual); enterprise custom | **Strong Paper/Sandbox Companion** for US equities testing, not standalone global redistributor. |
| **Finnhub** | Global Equities (US, LSE, TSE, SGX, NSE EOD), Fundamentals, News, Filings | REST + WebSocket | Commercial API tiers allow display subject to underlying exchange licensing rules | Free dev tier; Commercial $50–$500+/mo | **Best Delayed/EOD + Fundamentals & Global Coverage Bridge** for Beta Phase 2–3. |
| **Twelve Data** | Global Equities (US, UK, Japan, Singapore, UAE, India), FX, Commodities | REST + WebSocket | Commercial redistribution plans available (Enterprise tier required for multi-user apps) | $29–$229/mo (dev); Enterprise custom for redistribution | **Strong Multi-Region Expansion Adapter** covering LSE, TSE, SGX, and DFM. |
| **Alpha Vantage** | Global Equities EOD, FX, Economic Indicators | REST | Commercial license tier required for production SaaS redistribution | $49.99–$249.99/mo | **Low-Cost Backup EOD/Macro Feed** (rate-limited; unsuitable as primary real-time tick source). |

---

## 4. Recommended Phased Licensing Rollout

1. **Controlled Beta (Current):** `titan-reference-sim-v1` (`SIMULATED_RESEARCH`) + Gemini Search Grounding (`DELAYED_PUBLIC`, public citations only).
2. **Beta Phase 2 (Delayed Commercial):** Activate commercial Finnhub / Twelve Data EOD & fundamentals contracts (`DELAYED` / `HISTORICAL` explicitly tagged).
3. **Production GA (Licensed Real-Time):** Activate NSE Data & Analytics / BSE B2B agreements + Massive Business US SIP/OPRA contracts, enabling `LIVE` classification strictly on verified instruments with per-user entitlement tracking.
