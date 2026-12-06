# PROJECT TITAN — Master Product Requirements Document (PRD)

**Product Positioning:** Global Financial Intelligence & Wealth Operating System  
**Tagline:** INTELLIGENCE BEFORE INVESTMENT.  
**Audit Date:** 2026-12-05

## 1. Repository Audit Summary (Milestone 0)
An exhaustive inspection of the initial workspace established:
- **Existing Web Stack:** React 19.0.1, Vite 8.3.0, TypeScript 7.0.2, Tailwind CSS 4.3.3 (`@tailwindcss/vite`), Lucide React, Motion.
- **Existing Backend Runtime:** Node.js 22 with Express 4.21.2 and `tsx` 4.21.0 (previously unconfigured; `server.ts` absent).
- **Existing AI SDK:** `@google/genai` upgraded from `2.4.0` to `3.7.0` for server-side Gemini 4 Hydrogen (`gemini-4-hydrogen`) reasoning and Google Search grounding.
- **Existing Database / Migrations / Auth / Tests / Android:** None existed prior to Milestone 0.
- **Architectural Decision:** Extend the working Node/TypeScript/React stack into a strict Modular Monolith (`server.ts` + `src/server/*` + `src/shared/*`) backed by a persistent relational SQL database (`better-sqlite3` with WAL mode, foreign keys, and versioned `.up`/`.down` SQL migrations with full PostgreSQL 16 DDL parity), paired with a native Kotlin + Jetpack Compose Android client (`android/`) sharing identical `/api/v1/*` contracts.

## 2. Core Engineering & Fiduciary Principles
1. **No Fabricated Live Data:** Every market series explicitly carries `data_mode` (`LIVE_LICENSED` vs `SIMULATED_RESEARCH`), provider provenance, and UTC timestamps. Live broker execution is deterministically blocked whenever live licensed market data is unavailable or stale.
2. **Deterministic Financial Engine:** All equity technicals, bond yields/duration/convexity, Black-Scholes-Merton Greeks, SIP/XIRR, walk-forward backtests, tax estimates, and portfolio stress scenarios are computed deterministically and covered by automated regression tests.
3. **Independent Capital Protection (Risk Guardian):** An isolated, deterministic risk service evaluates every trade/order request against hard exposure, loss, drawdown, liquidity, freshness, and idempotency rules. No AI agent can modify or bypass Risk Guardian.
4. **Evidence-Driven AI Brain:** All 20 specialist agents and the Multi-Agent Debate Engine output structured schemas with citations, confidence decomposition, model uncertainty, and disagreement metrics. Research outputs (`BUY SETUP`, `SELL/EXIT SETUP`, `WAIT`, `AVOID`, `EXPIRED`, `INSUFFICIENT EVIDENCE`) never trigger automatic orders.

## 3. Complete Scope (Divisions 1–18)
All 18 divisions are tracked permanently in `docs/implementation/FEATURE_ACCEPTANCE_MATRIX.md`:
- **Div 1:** Global Multi-Asset Intelligence (Equities, Fixed Income, FX, Commodities, Derivatives, Funds/REITs, Digital Assets)
- **Div 2:** Market Research & Analytics (Global Monitor, Scanner, Technicals, Fundamentals, Earnings, News/Macro, Corporate Actions, Watchlists, Opportunity/Risk Radar)
- **Div 3:** Global Market Infrastructure (Canonical Instrument/Exchange/Currency Registries, Market Session & Holiday Calendar Engine, Provider Adapters, Point-in-Time Historical OHLCV, Data Quality & Provenance)
- **Div 4:** TITAN Multi-Agent AI Brain (20 Specialist Agents, Multi-Agent Debate Engine, Confidence Decomposition, Evidence Verification, Governance)
- **Div 5:** Market Memory & Knowledge Graph (Relational Entities/Edges with Provenance, Regime Memory, Thesis & Outcome History)
- **Div 6:** Quantitative Prediction Laboratory (Chronological Walk-Forward Validation, Model Registry, Model Tournament, Calibration, Drift Monitoring, Controlled Promotion)
- **Div 7:** Trading & Strategy Laboratory (Strategy Builder, Versioning, Realistic Cost/Slippage/Gap Backtester, Market Replay, Paper Trading, Trade Journal)
- **Div 8:** Independent Capital Protection (Risk Guardian, Kill Switch, Capital Preservation Mode, Deterministic Veto Enforcement)
- **Div 9:** Portfolio & Wealth Intelligence (Multi-Currency Portfolios, Benchmark Comparison, Concentration/HHI, Correlation, Drawdown, Portfolio Digital Twin Scenarios)
- **Div 10:** Funds, Bonds & Alternative Investments (Mutual Funds, SIP Simulator, ETF Tracking Error, Bond YTM/Duration/Convexity)
- **Div 11:** Personal Finance & Planning (Copilot, Budgets, Emergency Fund, Goals, Retirement Simulator, Jurisdiction-Aware Tax Estimator, Behavioural Risk Detection)
- **Div 12:** Broker & Financial Integrations (Provider-Independent Adapters, 11-Step Exact-Order Hash Approval Workflow, Reconciliation — Live Brokers Marked BLOCKED Pending License/OAuth)
- **Div 13:** Responsive Web Application (All Workspaces with Real Loading/Empty/Error/Stale States)
- **Div 14:** Native Android Application (Kotlin, Jetpack Compose, MVVM/Clean Architecture, Retrofit, Room Offline Cache, Keystore)
- **Div 15:** Global Financial Calendar & Event Intelligence
- **Div 16:** Security, Privacy & Compliance (Scrypt Auth, Bearer Sessions, RBAC, Prompt Injection Defenses, Audit Trails, Compliance Matrix)
- **Div 17:** Reliability & Enterprise Operations (Structured Logging, Request IDs, Health Probes, Provider Health, Incident Tracking)
- **Div 18:** Product Business & Economics (5-Tier Entitlements, Usage Metering, Cost Modeling)
