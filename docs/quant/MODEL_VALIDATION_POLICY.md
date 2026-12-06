# PROJECT TITAN — Quantitative Model Validation Policy

## 1. Chronological Walk-Forward Discipline
Random train/test splits are strictly prohibited for financial time series. Every model in the Quantitative Prediction Laboratory is evaluated using expanding or rolling chronological walk-forward folds with an explicit purge/embargo gap to prevent look-ahead leakage.

## 2. Mandatory Evaluation Metrics
- **Forecasting & Calibration:** MAE, RMSE, Brier Score, Expected Calibration Error (ECE), Precision, Recall, Information Coefficient (IC).
- **Economic & Portfolio Validity:** Net Return after transaction costs/slippage/taxes, Turnover, Sharpe Ratio, Sortino Ratio, Maximum Drawdown, and Regime Stability across trending, mean-reverting, and high-volatility regimes.

## 3. Controlled Model Promotion Gate
No model is promoted to `PRODUCTION_APPROVED` automatically based on an in-sample or single-backtest Sharpe ratio. Promotion requires:
1. Out-of-sample walk-forward completion across at least 3 market regimes.
2. Calibration error (`ECE <= 0.08`) and positive out-of-sample Information Coefficient (`IC > 0.02`).
3. Drift monitor (`PSI < 0.20`) passing.
4. Explicit human reviewer approval recorded in `audit_logs`.
