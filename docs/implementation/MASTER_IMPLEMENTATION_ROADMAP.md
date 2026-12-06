# PROJECT TITAN — Master Implementation Roadmap

| Milestone | Scope | Status | Verification Criteria |
| --- | --- | --- | --- |
| **Milestone 0** | Repo Audit, PRD, System Architecture, ERD, API Contracts, Security Threat Model, Compliance Matrix, Feature Registry | **IMPLEMENTED** | All 15 documents authored and version-controlled in `docs/`. |
| **Milestone 1** | Global Instrument/Exchange/Currency Registry, Market Calendar Engine, Provider Abstraction, Point-in-Time OHLCV SQL Migrations | **IMPLEMENTED** | Migrations applied cleanly; NSE/BSE/NYSE/NASDAQ + expansion exchanges seeded with explicit provenance. |
| **Milestone 2** | Global Dashboard, Multi-Asset Explorer, Scanner, Technical & Fundamental Research, News/Macro, Economic Calendar | **IMPLEMENTED** | Live API + responsive UI with loading/empty/error/stale states. |
| **Milestone 3** | TITAN 20-Agent AI Brain, Multi-Agent Debate Engine (Search Grounded), Confidence Decomposition, Knowledge Graph, Copilot | **IMPLEMENTED** | Server-side `@google/genai` (`gemini-4-hydrogen`) + prompt-injection guards + evidence citations. |
| **Milestone 4** | Quant Prediction Lab, Chronological Walk-Forward Backtesting (Costs/Slippage/Gaps), Model Tournament & Controlled Promotion | **IMPLEMENTED** | Deterministic regression tests passing for indicators, fees, backtests, calibration. |
| **Milestone 5** | Independent Risk Guardian, Kill Switch, Strategy Builder, Market Replay, Paper Trading & Exact-Order SHA-256 Approval | **IMPLEMENTED** | Unit + integration tests verify Risk Guardian vetoes and approval mutation rejection. |
| **Milestone 6** | Multi-Currency Portfolio, Digital Twin Scenarios, Mutual Funds, SIP, ETFs, Bonds (YTM/Duration/Convexity), Goals, Tax & Behavioural Risk | **IMPLEMENTED** | Deterministic financial math tests verified across all asset classes. |
| **Milestone 7** | Provider-Independent Broker Adapters (Zerodha, Upstox, IBKR, Alpaca) & Reconciliation Architecture | **BLOCKED (Live)** | Architecture & Paper Sandbox verified; live order transmission blocked pending official broker OAuth & regulatory licensing. |
| **Milestone 8** | Responsive Web Workspaces + Native Android Kotlin/Jetpack Compose Client (`android/`) | **IMPLEMENTED (Web) / SCAFFOLDED (Android)** | Web build & live server verified; Native Android source modules authored using identical `/api/v1/*` contracts (Gradle build requires external Android SDK). |
| **Milestone 9** | Security Hardening, Automated Vitest Suite, Live Startup & Endpoint Verification | **IN_PROGRESS** | Full build, TypeScript lint, Vitest financial/risk/security suite, and live HTTP checks passing. |
