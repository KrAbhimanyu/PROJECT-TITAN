# PROJECT TITAN — Independent Risk Guardian Specification

## 1. Architectural Independence
Risk Guardian (`src/server/services/riskGuardian.ts`) is a deterministic, non-AI safety subsystem.
- **No LLM Override:** Neither Gemini prompts nor specialist agents possess permissions or API hooks to alter `risk_rules` or suppress a Risk Guardian decision.
- **Fail-Closed Default:** If required portfolio equity, price, liquidity, or data freshness inputs are missing or stale, Risk Guardian returns `REJECTED` with explicit reason codes.

## 2. Deterministic Hard Controls
1. `KILL_SWITCH_ACTIVE` — Halts all new order approvals immediately.
2. `CAPITAL_PRESERVATION_MODE` — Restricts all new BUY orders and caps risk to 25% of baseline.
3. `DATA_STALE_OR_UNLICENSED` — Blocks live broker orders when `dataMode !== 'LIVE_LICENSED'` or data age exceeds `maxDataAgeSeconds`.
4. `MAX_TRADE_RISK_PCT` — Rejects trades where `(entry - stop) * qty / portfolioEquity > maxTradeRiskPct` (default `1.5%`).
5. `MAX_POSITION_SIZE_PCT` — Rejects orders that push single-instrument exposure above `maxPositionPct` (default `15%`).
6. `SECTOR_CONCENTRATION_PCT` — Rejects orders pushing any sector above `maxSectorPct` (default `35%`).
7. `ASSET_CLASS_CONCENTRATION_PCT` — Enforces asset-class ceiling (default `80%`).
8. `DAILY_LOSS_LIMIT_PCT` — Blocks new risk when realized/unrealized daily loss exceeds `dailyLossLimitPct` (default `3.0%`).
9. `MAX_DRAWDOWN_LIMIT_PCT` — Triggers preservation lock when portfolio drawdown breaches `maxDrawdownPct` (default `12.0%`).
10. `LIQUIDITY_PARTICIPATION_CAP` — Rejects orders exceeding `maxAdvParticipationPct` (default `2.0%` of 20-day average daily volume).
11. `INSUFFICIENT_FUNDS` — Verifies cash reserve after estimated brokerage, exchange fees, taxes, and slippage buffer.
12. `DUPLICATE_IDEMPOTENCY_KEY` — Prevents double-submission of identical order requests.
13. `DERIVATIVES_RESTRICTED` — Derivatives live execution is blocked by default; restricted to research/simulation unless separately authorized.

## 3. Stop-Loss Reality Notice
Position sizing accounts for stop distance, estimated costs, and gap risk; however, stop-loss prices never guarantee execution at the exact trigger price during market gaps or illiquid sessions.
