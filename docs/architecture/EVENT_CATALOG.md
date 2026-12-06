# PROJECT TITAN — Event Catalog

All critical domain state transitions emit structured immutable audit events persisted in `audit_logs` with `event_id`, `event_type`, `actor_id`, `actor_role`, `entity_type`, `entity_id`, `payload_json`, `request_id`, and `created_at_utc`.

| Event Type | Producer | Consumer / Effect | Immutability |
| --- | --- | --- | --- |
| `AUTH_ADMIN_CLAIMED` | Identity Service | Locks bootstrap endpoint; records initial admin | Append-only |
| `AUTH_SESSION_CREATED` / `REVOKED` | Identity Service | Audit trail for security console | Append-only |
| `DATA_STALENESS_DETECTED` | Market Data Provider | Blocks live broker order approvals; displays UI warning | Append-only |
| `AI_DEBATE_COMPLETED` | TITAN AI Brain | Persists evidence links, confidence decomposition, agent disagreement | Append-only |
| `RISK_RULE_UPDATED` | Risk Guardian | Records exact before/after thresholds and approver | Append-only |
| `RISK_KILL_SWITCH_TOGGLED` | Risk Guardian | Immediately halts all new order approvals & execution | Append-only |
| `RISK_DECISION_VETOED` | Risk Guardian | Blocks order workflow; records violated control codes | Append-only |
| `ORDER_APPROVAL_ISSUED` | Execution Service | Generates SHA-256 exact-order digest with 120s TTL | Append-only |
| `ORDER_APPROVAL_EXPIRED_OR_MUTATED` | Execution Service | Rejects execution if any order parameter changed | Append-only |
| `PAPER_ORDER_FILLED` | Execution Service | Updates paper portfolio cash, holdings, and tax lots atomically | Append-only |
| `MODEL_PROMOTION_APPROVED` | Quant Lab | Promotes validated model version after walk-forward gates | Append-only |
| `BEHAVIOURAL_RISK_FLAGGED` | Wealth Service | Flags overtrading or revenge-trading clusters in journal | Append-only |
