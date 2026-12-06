-- PROJECT TITAN — Migration 002: Hardening, Audit Immutability, Data Quality, AI Telemetry & Broker Reconciliation
PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS data_quality_events (
  id TEXT PRIMARY KEY,
  instrument_id TEXT REFERENCES instruments(id) ON DELETE CASCADE,
  provider_id TEXT NOT NULL,
  issue_type TEXT NOT NULL CHECK (issue_type IN ('STALE_DATA','MISSING_CANDLES','DUPLICATE_CANDLES','PRICE_ANOMALY','SOURCE_CONFLICT')),
  severity TEXT NOT NULL CHECK (severity IN ('INFO','WARNING','CRITICAL')),
  detail_json TEXT NOT NULL,
  detected_at_utc TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_dq_events_instrument ON data_quality_events(instrument_id, detected_at_utc DESC);

CREATE TABLE IF NOT EXISTS ai_telemetry (
  id TEXT PRIMARY KEY,
  agent_id TEXT NOT NULL,
  model_version TEXT NOT NULL,
  latency_ms INTEGER NOT NULL,
  prompt_tokens INTEGER NOT NULL DEFAULT 0,
  completion_tokens INTEGER NOT NULL DEFAULT 0,
  estimated_cost_usd REAL NOT NULL DEFAULT 0,
  status TEXT NOT NULL CHECK (status IN ('SUCCESS','TIMEOUT','PROVIDER_ERROR','INJECTION_SANITIZED','PERMISSION_DENIED')),
  request_id TEXT NOT NULL,
  created_at_utc TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_ai_telemetry_created ON ai_telemetry(created_at_utc DESC);

CREATE TABLE IF NOT EXISTS broker_reconciliation_queue (
  id TEXT PRIMARY KEY,
  approval_id TEXT NOT NULL REFERENCES order_approvals(approval_id),
  idempotency_key TEXT UNIQUE NOT NULL,
  broker_id TEXT NOT NULL,
  broker_order_ref TEXT,
  state TEXT NOT NULL CHECK (state IN ('TIMEOUT_RECONCILIATION_REQUIRED','RECONCILED_FILLED','RECONCILED_REJECTED','RECONCILED_NOT_FOUND')),
  attempts INTEGER NOT NULL DEFAULT 0,
  last_error TEXT,
  created_at_utc TEXT NOT NULL,
  updated_at_utc TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_portfolios_user ON portfolios(user_id);
CREATE INDEX IF NOT EXISTS idx_goals_user ON financial_goals(user_id);
CREATE INDEX IF NOT EXISTS idx_journal_user ON investment_journal(user_id);

-- Enforce strict immutability of audit_logs at the database engine level
CREATE TRIGGER IF NOT EXISTS prevent_audit_log_update
BEFORE UPDATE ON audit_logs
BEGIN
  SELECT RAISE(ABORT, 'AUDIT_LOG_IMMUTABLE: audit_logs records cannot be updated.');
END;

CREATE TRIGGER IF NOT EXISTS prevent_audit_log_delete
BEFORE DELETE ON audit_logs
BEGIN
  SELECT RAISE(ABORT, 'AUDIT_LOG_IMMUTABLE: audit_logs records cannot be deleted.');
END;
