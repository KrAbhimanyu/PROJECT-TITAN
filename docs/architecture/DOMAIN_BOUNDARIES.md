# PROJECT TITAN — Domain Boundaries

| Domain | Module Path | Ownership & Invariants | Allowed Write Targets |
| --- | --- | --- | --- |
| Identity & Access | `src/server/services/auth.ts` | Password hashing (`scrypt`), session lifecycle, RBAC enforcement, audit logging | `users`, `sessions`, `audit_logs` |
| Market Infrastructure | `src/server/providers/marketDataProvider.ts` | Canonical instruments, exchanges, calendars, FX rates, provenance, freshness checks | `exchanges`, `instruments`, `ohlcv_bars`, `corporate_actions`, `data_quality_events` |
| Deterministic Finance | `src/shared/financeEngine.ts` | Pure, side-effect-free math for technicals, bonds, Black-Scholes, SIP/XIRR, tax, Digital Twin | None (pure functions) |
| Quantitative Lab | `src/server/services/quantLab.ts` | Walk-forward validation, backtesting with costs/slippage, model registry, calibration & drift | `strategies`, `backtest_runs`, `quant_models` |
| Risk Guardian | `src/server/services/riskGuardian.ts` | Independent capital protection, kill switch, exposure limits, veto enforcement | `risk_rules`, `risk_decisions`, `audit_logs` |
| Portfolio & Wealth | `src/server/services/portfolioService.ts` | Multi-currency portfolios, holdings, tax lots, SIPs, goals, investment journal, behavioural alerts | `portfolios`, `holdings`, `tax_lots`, `sips`, `financial_goals`, `investment_journal` |
| Execution & Brokers | `src/server/services/executionService.ts` | Paper trading engine, exact-order SHA-256 approval lifecycle, broker adapter registry | `order_approvals`, `paper_orders`, `paper_fills`, `broker_connections`, `audit_logs` |
| TITAN AI Brain | `src/server/services/aiBrain.ts` | 20 specialist agent prompts, Multi-Agent Debate Engine, Search Grounding, Copilot | `agent_runs`, `knowledge_graph_entities`, `knowledge_graph_edges` (NEVER risk or execution tables) |
| Governance & Ops | `src/server/services/governanceService.ts` | Alerts, economic calendar, entitlements, provider health, incident tracking, feature registry | `alerts`, `economic_events`, `entitlements`, `incidents` |
