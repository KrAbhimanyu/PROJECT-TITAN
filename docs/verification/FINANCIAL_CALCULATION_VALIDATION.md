# PROJECT TITAN — Financial Calculation Validation Report

**Verification Suite:** `tests/financialValidation.test.ts` (16 tests) + `tests/financeEngine.test.ts` (10 tests)  
**Result:** **26/26 PASSED** (Vitest v5.1.2, exit code 0)  
**Precision Standard:** All monetary rounding, FX conversions, brokerage/fees, SIP compounding, backtest ledger accounting, and tax computations upgraded to arbitrary-precision `decimal.js` (`precision: 28`, `ROUND_HALF_UP`).

---

## 1. Validated Mathematical Models & Reference Cases

| Calculation Domain | Reference Benchmark / Formula | Boundary & Edge Cases Tested | Status |
|---|---|---|---|
| Monetary Precision & Minor Units | `0.1 + 0.2 === 0.30`, `1.005 -> 1.01`, `19.99 <-> 1999` minor units | `NaN`, `Infinity` rejected deterministically | VERIFIED |
| Multi-Currency Conversion | USD/INR/EUR/GBP/JPY/SGD/AED/AUD/HKD reference FX table | Same-currency identity, unknown currency (`XYZ`) throws, `NaN` throws | VERIFIED |
| Bond YTM, Duration, Convexity & DV01 | Par bond (`coupon == YTM => price == 100`, 5Y 6% semi-annual MacDur = `4.3931`, ModDur = `4.265`, DV01 = `ModDur * P / 10000`); Zero-coupon 10Y 5% (`MacDur == 10.00`) | Discount (`YTM > c`), premium (`YTM < c`), zero/negative maturity & negative price rejected | VERIFIED |
| Black-Scholes Pricing & Greeks | John Hull textbook benchmark (`S=42, K=40, r=10%, sigma=20%, T=0.5` => Call `4.76`, Put `0.81`); Put-Call Parity `C - P = S - K*e^(-rT)`; `Delta_C - Delta_P = 1` | Expiry boundary (`T=0` intrinsic value, `Gamma=0`), extreme volatility (`300%`) finite & bounded | VERIFIED |
| SIP & Inflation-Adjusted Projections | Zero-return principal exactness (`10,000 * 120 = 1,200,000`), monthly-compounded inflation deflation (`1,200,000 / (1 + 0.06/12)^120 = 659,559.28`), annual step-up | Zero return, zero inflation, step-up compounding | VERIFIED |
| Position Sizing & Brokerage Costs | 4-cap minimum (`RISK_BUDGET`, `POSITION_CAP`, `CASH`, `LIQUIDITY_ADV`) + exchange lot-size floor; exact bps brokerage/tax/slippage/half-spread | Zero stop distance returns `0` (`ZERO_STOP_DISTANCE`), negative notional rejected | VERIFIED |
| Corporate Actions | 2:1 split adjusts pre-ex-date OHLC by `/2` and volume by `*2` while leaving post-ex-date untouched | Bonus issues, dividend adjustments, chronological sort | VERIFIED |
| Calendar, Leap Years & Timezones | Leap years (`2024=true`, `2026=false`, `2000=true`, `1900=false`), UTC->`Asia/Kolkata` vs `America/New_York` day rollover, NSE holiday (`2026-01-26`) & weekends | Invalid timestamps/dates rejected | VERIFIED |
| Portfolio Summary & Walk-Forward Backtest | Multi-currency HHI concentration, chronological next-open fill (zero look-ahead), slippage + spread + brokerage + tax drag, max drawdown | In-sample / out-of-sample split, ADV partial fills | VERIFIED |

---

## 2. Tax Jurisdiction & Effective Date Audit

| Jurisdiction Code | Effective Statutory Basis | Status | Behaviour |
|---|---|---|---|
| `INDIA_FY2024_25` | Finance (No. 2) Act 2024 (Post-23 Jul 2024 listed equity: 20% STCG u/s 111A, 12.5% LTCG u/s 112A above ₹1.25L + 4% cess) | VERIFIED_STATUTORY_REFERENCE | Preserved historical calculation (`IN-FA2024-POSTJUL23-FY2425-v1`) |
| `INDIA_FY2025_26` | Finance (No. 2) Act 2024 (20% STCG, 12.5% LTCG above ₹1.25L + 4% cess) | VERIFIED_STATUTORY_REFERENCE | Active verified calculation (`IN-FA2024-FY2526-v1`) |
| `INDIA_FY2026_27` | Finance Act 2026 statutory rates not loaded/verified | **BLOCKED_UNVERIFIED_RULE** | Returns `null` for tax amounts; never invents rates |
| `US_FEDERAL_2025` | IRS Rev. Proc. 2024-40 (configurable `SINGLE`, `MARRIED_FILING_JOINTLY`, `HEAD_OF_HOUSEHOLD` + `taxableOrdinaryIncome`) | VERIFIED_STATUTORY_REFERENCE | Computes 0% / 15% / 20% LTCG bracket thresholds accurately |
| `US_FEDERAL_2026` | 2026 IRS Rev. Proc. inflation-adjusted brackets unverified | **BLOCKED_UNVERIFIED_RULE** | Explicitly tagged unverified prior-year reference; non-CPA disclaimer enforced |
