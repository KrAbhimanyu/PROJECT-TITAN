# PROJECT TITAN — Milestone 13: Configurable Portfolio Digital Twin & Rebalance Comparator

**Date:** 2026-04-06  
**Code Modules:**  
- `src/shared/digitalTwinEngine.ts`  
- `src/server/routes/apiV1.ts` (`/api/v1/portfolios/digital-twin/presets`, `/simulate`, `/compare`)  
- `src/client/components/Milestone13Workspaces.tsx` (`DigitalTwinLabWorkspace`)

---

## 1. Configurable Multi-Factor Stress Simulator

Built using arbitrary-precision `Decimal.js` arithmetic and strictly tagged `dataMode: 'SIMULATED_RESEARCH'`:

- **Configurable Shock Factors:**
  - Broad Equity Shock (`-80%` to `+50%`; named presets for `-10%`, `-20%`, `-30%`)
  - Interest-Rate Shock (`-500` to `+800` bps; applies modified duration + quadratic convexity approximation on `FIXED_INCOME` and discount-rate sensitivity on long-duration `EQUITY`/`FUND_REAL_ASSET`)
  - Inflation Shock (`-5%` to `+15%`; computes nominal and inflation-adjusted `realPurchasingPowerValueUsd`)
  - Currency / FX Translation Shocks (`fxShockPctByCurrency`, e.g., `INR: -10%`, `EUR: -5%`, `JPY: +5%`)
  - Commodity Shock (`-60%` to `+80%`)
  - Sector-Specific Shocks (`sectorShocksPct`, e.g., `Technology: -25%`)
  - Correlation Breakdown Multiplier (`1.0x` normal to `2.5x` crisis tail amplification)
  - Liquidity Deterioration Haircut (`0%` to `30%`, weighted heavier on concentrated >12% holdings and derivatives/digital assets)

- **Outputs & Attribution:**
  - `baselineValueUsd`, `stressedValueUsd`, `absoluteChangeUsd`, `pctChange`, `realPurchasingPowerValueUsd`
  - Exact reconciliation across `assetClassContribution`, `currencyContribution` (separating total vs FX impact), `sectorContribution`, and per-holding `riskContributionByHolding`
  - Concentration metrics (`baselineHhi`, `stressedHhi`, top-1 and top-3 weights)
  - Explicit `liquidityConcerns`, `assumptions`, and `limitations`

---

## 2. Portfolio Allocation & Rebalance Comparator

`POST /api/v1/portfolios/digital-twin/compare` evaluates current vs proposed target weights:
- Validates all weights are in `[0, 100]` and total weight <= `100%` (remainder treated as USD cash); rejects invalid allocations with HTTP 400.
- Computes implied `SIMULATED_BUY` / `SIMULATED_SELL` / `HOLD` deltas, estimated turnover, configurable transaction cost (bps), weighted volatility proxy delta, HHI concentration delta, currency exposure shifts, and illustrative capital gains tax impact notice (`US_FEDERAL_2026` or `INDIA_FY2025_26`).
- **Safety Invariant:** Strictly returns `executionStatus: 'SIMULATION_ONLY_NO_AUTO_REBALANCE'` — never automatically places orders or guarantees future returns.
