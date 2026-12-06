# PROJECT TITAN — API Contracts (`/api/v1/*`)

All REST endpoints are versioned under `/api/v1/`, shared identically by Web and Native Android clients, and return a standard response envelope with `requestId`, `timestampUtc`, `dataMode`, and `data` (or `error: { code, message, details }`).

## Authentication & Security Endpoints
- `GET /api/v1/health` — Service health, DB connectivity, provider status, migration version.
- `GET /api/v1/auth/status` — Checks whether admin bootstrap is required and validates current Bearer session.
- `POST /api/v1/auth/bootstrap` — One-time admin password setup (locked once claimed or if `TITAN_ADMIN_PASSCODE` is set).
- `POST /api/v1/auth/login` — Verifies credentials via `scrypt` timing-safe compare, issues Bearer session token.
- `POST /api/v1/auth/logout` — Revokes active session token and writes audit record.

## Market Infrastructure & Research
- `GET /api/v1/markets/overview` — Global exchange statuses (NSE, BSE, NYSE, NASDAQ, LSE, TSE, SGX, DFM), FX rates, macro snapshot, and explicit `dataMode` provenance.
- `GET /api/v1/instruments` — Filterable canonical instrument registry (`assetClass`, `exchange`, `search`, `currency`).
- `GET /api/v1/instruments/:id` — Full multi-asset research bundle (OHLCV point-in-time series, technicals, fundamentals, corporate actions, bond/option/ETF analytics as applicable to `assetClass`).
- `GET /api/v1/scanner` — Deterministic technical + fundamental + risk screener across all asset classes.
- `GET /api/v1/calendar` — Global economic calendar, central-bank events, earnings, dividends, and exchange holidays with timezone metadata.

## TITAN Multi-Agent AI Brain & Knowledge Graph
- `GET /api/v1/ai/agents` — Registry of all 20 governed specialist agents with permissions, version, and governance constraints.
- `POST /api/v1/ai/research` — Runs Multi-Agent Debate Engine (Bullish, Bearish, Quant, Evidence Verification via Google Search Grounding, and Independent Risk Guardian check) returning structured confidence decomposition and research status (`BUY SETUP | SELL/EXIT SETUP | WAIT | AVOID | EXPIRED | INSUFFICIENT EVIDENCE`).
- `GET /api/v1/ai/runs` — Historical traceable agent execution log with timestamps, model version, and evidence links.
- `POST /api/v1/ai/copilot` — Personal Finance & Wealth Intelligence Copilot grounded in user portfolio/goals/tax rules.
- `GET /api/v1/knowledge-graph` — Relational entities and provenance-cited relationships (`company`, `sector`, `macro`, `event`, `regime`).

## Quantitative Lab, Strategies & Backtesting
- `GET /api/v1/quant/models` — Model registry with chronological walk-forward metrics (MAE, RMSE, Brier score, calibration error, IC, Sharpe, Sortino, max drawdown, drift status).
- `POST /api/v1/quant/models/:id/promote` — Controlled promotion workflow requiring validation pass + admin approval.
- `GET /api/v1/strategies` / `POST /api/v1/strategies` — Versioned strategy definitions.
- `POST /api/v1/backtests/run` — Deterministic walk-forward backtester modeling brokerage, exchange taxes/fees, spread, slippage, liquidity cap, and corporate actions.

## Independent Risk Guardian & Execution
- `GET /api/v1/risk/status` — Risk Guardian rules, kill switch, capital preservation mode, and recent deterministic decisions.
- `PUT /api/v1/risk/rules` — Admin-only risk configuration update (writes immutable audit record; blocked for AI agents).
- `POST /api/v1/risk/kill-switch` — Toggles emergency kill switch or capital preservation mode.
- `POST /api/v1/orders/approve` — Step 1–7 Exact-Order SHA-256 Approval generation (runs session check, freshness check, fee calc, and Risk Guardian evaluation).
- `POST /api/v1/orders/execute` — Step 8–11 Verifies approval hash hasn't mutated or expired, executes paper fill (or returns `BLOCKED_LIVE_BROKER` if live broker selected), updates holdings/cash, logs audit event.
- `GET /api/v1/orders` — Paper order blotter and fill history.

## Portfolio, Funds, Wealth, Tax, Brokers & Governance
- `GET /api/v1/portfolios` / `POST /api/v1/portfolios` — Multi-currency portfolios, holdings, tax lots, FX conversion, concentration HHI, and Digital Twin stress-test scenarios.
- `POST /api/v1/portfolios/digital-twin` — Deterministic hypothetical stress scenarios (-10/-20/-30% equity, rate hike, INR FX shock, inflation spike).
- `GET /api/v1/wealth/overview` — Mutual funds, SIPs, ETFs, Bonds, Financial Goals, Retirement simulator, Tax Estimator, Investment Journal, and Behavioural Risk warnings.
- `POST /api/v1/wealth/goals` / `POST /api/v1/wealth/sips` / `POST /api/v1/wealth/journal` — Persistent personal finance records.
- `GET /api/v1/brokers` — Provider-independent broker adapter status (Zerodha Kite, Upstox, Interactive Brokers, Alpaca — transparently marked `BLOCKED` pending official OAuth/licensing).
- `GET /api/v1/governance/overview` — Alerts, Entitlements (5 tiers), Audit Logs, Incidents, Provider Health, and Master Feature Registry.
