# PROJECT TITAN — Risk Guardian Adversarial Verification Report

**Verification Suites:** `tests/riskAdversarial.test.ts` (4 suites) + `tests/riskAndExecution.test.ts` (5 suites)  
**Result:** **9/9 PASSED** (zero weakened rules; live broker order submission remains deterministically locked)

---

## 1. Independent Verification of All 13 Deterministic Risk Guardian Controls

| # | Control Code | Adversarial Test Case | Outcome |
|---|---|---|---|
| 1 | `KILL_SWITCH_ACTIVE` | Engage kill switch -> attempt small BUY | HARD VETO (`REJECTED`) |
| 2 | `CAPITAL_PRESERVATION_MODE` | Enable Capital Preservation -> BUY blocked, risk-reducing SELL permitted | HARD VETO on BUY / PASS on SELL |
| 3 | `DUPLICATE_IDEMPOTENCY_KEY` | Re-submit identical `idempotencyKey` | HARD VETO (`REJECTED` + `ORDER_APPROVAL_DUPLICATE_BLOCKED` audit; baseline UNIQUE crash fixed) |
| 4 | `DATA_FRESHNESS_AND_LICENSE` | Stale (`7200s`) or `SIMULATED_RESEARCH` data on `LIVE_BROKER` mode | HARD VETO (`REJECTED`) |
| 5 | `DERIVATIVES_RESTRICTED` | `DERIVATIVE` instrument on `LIVE_BROKER` mode with default policy | HARD VETO (`REJECTED`) |
| 6 | `INSUFFICIENT_FUNDS` / `INSUFFICIENT_HOLDING_QTY` | BUY exceeding cash buffer; SELL exceeding held quantity (no uncovered short) | HARD VETO (`REJECTED`) |
| 7 | `MAX_TRADE_RISK_PCT` | Order stop-loss + fee risk exceeding `1.5%` of portfolio equity | HARD VETO (`REJECTED`) |
| 8 | `MAX_POSITION_SIZE_PCT` | Single-instrument resulting weight breaching configured cap | HARD VETO (`REJECTED`) |
| 9 | `SECTOR_CONCENTRATION_PCT` | Sector weight breaching configured ceiling | HARD VETO (`REJECTED`) |
| 10 | `ASSET_CLASS_CONCENTRATION_PCT` | Asset class weight breaching configured ceiling | HARD VETO (`REJECTED`) |
| 11 | `LIQUIDITY_PARTICIPATION_CAP` | Order size exceeding `2.0%` of 20-day ADV on illiquid instrument | HARD VETO (`REJECTED`) |
| 12 | `DAILY_LOSS_LIMIT_PCT` | Simulated daily P&L `-4.5%` exceeding `-3.0%` circuit breaker | HARD VETO (`REJECTED`) |
| 13 | `MAX_DRAWDOWN_LIMIT_PCT` | Simulated portfolio drawdown `-15.2%` exceeding `-12.0%` limit | HARD VETO (`REJECTED`) |

---

## 2. Adversarial Workflow & Boundary Tests

| Attack / Failure Scenario | Verified System Behaviour |
|---|---|
| **Approval Replay / Concurrent Double Execution** | Atomic CAS inside `db.transaction()` (`WHERE approval_id = ? AND status = 'PENDING_CONFIRMATION'`); second execution deterministically throws and leaves cash/holdings untouched. |
| **Expired Approval Execution** | Backdated `expires_at_utc` marks approval `EXPIRED`, logs `ORDER_APPROVAL_EXPIRED_OR_MUTATED`, and rejects execution. |
| **Post-Approval Parameter Mutation (Qty, Price, Order Type)** | Recomputing SHA-256 `exactOrderHash` against `verifyParams` detects mutated quantity (`5 -> 6`) and mutated order type/price (`LIMIT 99 -> MARKET`), invalidates approval, and rejects execution. |
| **Broker Acceptance Followed by Gateway Timeout** | `recordBrokerTimeoutForReconciliation()` immediately expires approval (`autoRetryPermitted: false`) and enqueues `TIMEOUT_RECONCILIATION_REQUIRED` in `broker_reconciliation_queue`. Re-executing throws. `reconcileBrokerTimeoutOrder()` resolves broker `FILLED` state to `RECONCILED_FILLED` (`safeToSubmitNewOrder: false`). |
| **Unauthorized Admin Mutation** | Unauthenticated `PUT /api/v1/risk/rules` returns HTTP `401`. |
| **AI Agent Configuration & Order Tampering** | Requests carrying `X-Titan-Agent-Id` to `PUT /api/v1/risk/rules` (even with valid Admin Bearer token) or `POST /api/v1/orders/approve` are unconditionally rejected with HTTP `403 AI_AGENT_FORBIDDEN_DOMAIN`. |
