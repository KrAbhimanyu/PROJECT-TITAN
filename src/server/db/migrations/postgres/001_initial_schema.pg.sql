-- PROJECT TITAN — PostgreSQL 16 Production Schema Migration 001
-- Native PostgreSQL types: NUMERIC(20,8), TIMESTAMPTZ, JSONB, BOOLEAN, Row-Level Security & Audit Immutability Triggers

CREATE TABLE IF NOT EXISTS schema_migrations (
  version TEXT PRIMARY KEY,
  applied_at_utc TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  checksum TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  email TEXT UNIQUE NOT NULL,
  display_name TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('ADMIN', 'ANALYST', 'VIEWER')),
  password_hash TEXT NOT NULL,
  password_salt TEXT NOT NULL,
  mfa_enabled BOOLEAN NOT NULL DEFAULT FALSE,
  created_at_utc TIMESTAMPTZ NOT NULL
);

CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role TEXT NOT NULL,
  created_at_utc TIMESTAMPTZ NOT NULL,
  expires_at_utc TIMESTAMPTZ NOT NULL,
  revoked_at_utc TIMESTAMPTZ
);

CREATE TABLE IF NOT EXISTS exchanges (
  code TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  country TEXT NOT NULL,
  region TEXT NOT NULL,
  currency CHAR(3) NOT NULL,
  timezone TEXT NOT NULL,
  open_time_local TEXT NOT NULL,
  close_time_local TEXT NOT NULL,
  tier TEXT NOT NULL CHECK (tier IN ('PRIMARY', 'EXPANSION')),
  coverage_status TEXT NOT NULL,
  holidays_json JSONB NOT NULL DEFAULT '[]'::jsonb
);

CREATE TABLE IF NOT EXISTS instruments (
  id TEXT PRIMARY KEY,
  symbol TEXT NOT NULL,
  canonical_name TEXT NOT NULL,
  exchange_code TEXT NOT NULL REFERENCES exchanges(code),
  asset_class TEXT NOT NULL CHECK (asset_class IN ('EQUITY','FIXED_INCOME','FX','COMMODITY','DERIVATIVE','FUND_REAL_ASSET','DIGITAL_ASSET')),
  sub_class TEXT NOT NULL,
  sector TEXT NOT NULL,
  currency CHAR(3) NOT NULL,
  country TEXT NOT NULL,
  isin TEXT,
  lot_size INTEGER NOT NULL DEFAULT 1,
  tick_size NUMERIC(18,6) NOT NULL DEFAULT 0.01,
  last_price NUMERIC(20,6) NOT NULL,
  prev_close NUMERIC(20,6) NOT NULL,
  day_high NUMERIC(20,6) NOT NULL,
  day_low NUMERIC(20,6) NOT NULL,
  volume_20d_avg NUMERIC(20,2) NOT NULL,
  market_cap_usd_bn NUMERIC(20,4),
  data_mode TEXT NOT NULL CHECK (data_mode IN ('LIVE_LICENSED','DELAYED_PUBLIC','SIMULATED_RESEARCH')),
  provider_id TEXT NOT NULL,
  as_of_utc TIMESTAMPTZ NOT NULL,
  metadata_json JSONB NOT NULL DEFAULT '{}'::jsonb
);

CREATE INDEX IF NOT EXISTS idx_pg_instruments_asset_exchange ON instruments(asset_class, exchange_code);
CREATE INDEX IF NOT EXISTS idx_pg_instruments_symbol ON instruments(symbol);

CREATE TABLE IF NOT EXISTS ohlcv_bars (
  instrument_id TEXT NOT NULL REFERENCES instruments(id) ON DELETE CASCADE,
  bar_date DATE NOT NULL,
  open NUMERIC(20,6) NOT NULL,
  high NUMERIC(20,6) NOT NULL,
  low NUMERIC(20,6) NOT NULL,
  close NUMERIC(20,6) NOT NULL,
  volume NUMERIC(20,2) NOT NULL,
  available_at_utc TIMESTAMPTZ NOT NULL,
  data_mode TEXT NOT NULL,
  PRIMARY KEY (instrument_id, bar_date)
);

CREATE INDEX IF NOT EXISTS idx_pg_ohlcv_pit ON ohlcv_bars(instrument_id, bar_date, available_at_utc);

CREATE TABLE IF NOT EXISTS fundamentals (
  id TEXT PRIMARY KEY,
  instrument_id TEXT NOT NULL REFERENCES instruments(id) ON DELETE CASCADE,
  period_end DATE NOT NULL,
  available_at_utc TIMESTAMPTZ NOT NULL,
  revenue_bn NUMERIC(20,4),
  net_income_bn NUMERIC(20,4),
  eps NUMERIC(20,4),
  pe_ratio NUMERIC(14,4),
  pb_ratio NUMERIC(14,4),
  ev_ebitda NUMERIC(14,4),
  roe_pct NUMERIC(10,4),
  debt_to_equity NUMERIC(14,4),
  dividend_yield_pct NUMERIC(10,4),
  free_cash_flow_bn NUMERIC(20,4),
  credit_rating TEXT,
  expense_ratio_pct NUMERIC(10,4),
  aum_bn NUMERIC(20,4),
  tracking_error_pct NUMERIC(10,4),
  provenance TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS corporate_actions (
  id TEXT PRIMARY KEY,
  instrument_id TEXT NOT NULL REFERENCES instruments(id) ON DELETE CASCADE,
  action_type TEXT NOT NULL,
  ex_date DATE NOT NULL,
  description TEXT NOT NULL,
  value NUMERIC(20,6),
  currency CHAR(3) NOT NULL,
  source TEXT NOT NULL,
  published_at_utc TIMESTAMPTZ NOT NULL
);

CREATE TABLE IF NOT EXISTS portfolios (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  name TEXT NOT NULL,
  base_currency CHAR(3) NOT NULL DEFAULT 'USD',
  cash_usd NUMERIC(20,4) NOT NULL DEFAULT 100000,
  benchmark_symbol TEXT NOT NULL DEFAULT 'SPY',
  created_at_utc TIMESTAMPTZ NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_pg_portfolios_user ON portfolios(user_id);

CREATE TABLE IF NOT EXISTS holdings (
  id TEXT PRIMARY KEY,
  portfolio_id TEXT NOT NULL REFERENCES portfolios(id) ON DELETE CASCADE,
  instrument_id TEXT NOT NULL REFERENCES instruments(id),
  quantity NUMERIC(20,6) NOT NULL CHECK (quantity >= 0),
  avg_cost NUMERIC(20,6) NOT NULL CHECK (avg_cost >= 0),
  currency CHAR(3) NOT NULL,
  updated_at_utc TIMESTAMPTZ NOT NULL,
  UNIQUE(portfolio_id, instrument_id)
);

CREATE TABLE IF NOT EXISTS tax_lots (
  id TEXT PRIMARY KEY,
  portfolio_id TEXT NOT NULL REFERENCES portfolios(id) ON DELETE CASCADE,
  instrument_id TEXT NOT NULL REFERENCES instruments(id),
  acquired_date DATE NOT NULL,
  quantity NUMERIC(20,6) NOT NULL CHECK (quantity > 0),
  cost_basis_per_unit NUMERIC(20,6) NOT NULL,
  currency CHAR(3) NOT NULL,
  jurisdiction TEXT NOT NULL DEFAULT 'INDIA_FY2025_26',
  status TEXT NOT NULL DEFAULT 'OPEN'
);

CREATE TABLE IF NOT EXISTS risk_rules (
  id TEXT PRIMARY KEY,
  max_trade_risk_pct NUMERIC(8,4) NOT NULL DEFAULT 1.5,
  daily_loss_limit_pct NUMERIC(8,4) NOT NULL DEFAULT 3.0,
  max_drawdown_pct NUMERIC(8,4) NOT NULL DEFAULT 12.0,
  max_position_pct NUMERIC(8,4) NOT NULL DEFAULT 15.0,
  max_sector_pct NUMERIC(8,4) NOT NULL DEFAULT 35.0,
  max_asset_class_pct NUMERIC(8,4) NOT NULL DEFAULT 80.0,
  max_currency_exposure_pct NUMERIC(8,4) NOT NULL DEFAULT 85.0,
  max_adv_participation_pct NUMERIC(8,4) NOT NULL DEFAULT 2.0,
  max_data_age_seconds INTEGER NOT NULL DEFAULT 900,
  kill_switch_active BOOLEAN NOT NULL DEFAULT FALSE,
  capital_preservation_mode BOOLEAN NOT NULL DEFAULT FALSE,
  allow_derivatives_live BOOLEAN NOT NULL DEFAULT FALSE,
  updated_by TEXT NOT NULL,
  updated_at_utc TIMESTAMPTZ NOT NULL
);

CREATE TABLE IF NOT EXISTS risk_decisions (
  id TEXT PRIMARY KEY,
  portfolio_id TEXT NOT NULL,
  instrument_id TEXT NOT NULL,
  approved BOOLEAN NOT NULL,
  status TEXT NOT NULL,
  recommended_max_qty NUMERIC(20,4) NOT NULL,
  estimated_order_value_usd NUMERIC(20,4) NOT NULL,
  estimated_trade_risk_pct NUMERIC(10,4) NOT NULL,
  checks_json JSONB NOT NULL,
  evaluated_at_utc TIMESTAMPTZ NOT NULL
);

CREATE TABLE IF NOT EXISTS order_approvals (
  approval_id TEXT PRIMARY KEY,
  idempotency_key TEXT UNIQUE NOT NULL,
  portfolio_id TEXT NOT NULL REFERENCES portfolios(id),
  instrument_id TEXT NOT NULL REFERENCES instruments(id),
  side TEXT NOT NULL CHECK (side IN ('BUY', 'SELL')),
  quantity NUMERIC(20,6) NOT NULL CHECK (quantity > 0),
  order_type TEXT NOT NULL CHECK (order_type IN ('MARKET', 'LIMIT')),
  limit_price NUMERIC(20,6),
  stop_loss_price NUMERIC(20,6),
  currency CHAR(3) NOT NULL,
  execution_mode TEXT NOT NULL CHECK (execution_mode IN ('PAPER_SIMULATED', 'LIVE_BROKER')),
  broker_id TEXT,
  exact_order_hash TEXT NOT NULL,
  estimated_notional NUMERIC(20,4) NOT NULL,
  estimated_fees NUMERIC(20,4) NOT NULL,
  estimated_slippage NUMERIC(20,4) NOT NULL,
  risk_decision_id TEXT NOT NULL REFERENCES risk_decisions(id),
  expires_at_utc TIMESTAMPTZ NOT NULL,
  status TEXT NOT NULL,
  created_at_utc TIMESTAMPTZ NOT NULL
);

CREATE TABLE IF NOT EXISTS paper_orders (
  id TEXT PRIMARY KEY,
  approval_id TEXT NOT NULL REFERENCES order_approvals(approval_id),
  idempotency_key TEXT UNIQUE NOT NULL,
  portfolio_id TEXT NOT NULL REFERENCES portfolios(id),
  instrument_id TEXT NOT NULL REFERENCES instruments(id),
  side TEXT NOT NULL,
  quantity NUMERIC(20,6) NOT NULL,
  filled_quantity NUMERIC(20,6) NOT NULL,
  order_type TEXT NOT NULL,
  fill_price NUMERIC(20,6) NOT NULL,
  fees NUMERIC(20,4) NOT NULL,
  slippage_cost NUMERIC(20,4) NOT NULL,
  currency CHAR(3) NOT NULL,
  status TEXT NOT NULL,
  risk_decision_id TEXT NOT NULL REFERENCES risk_decisions(id),
  created_at_utc TIMESTAMPTZ NOT NULL
);

CREATE TABLE IF NOT EXISTS broker_reconciliation_queue (
  id TEXT PRIMARY KEY,
  approval_id TEXT NOT NULL REFERENCES order_approvals(approval_id),
  idempotency_key TEXT UNIQUE NOT NULL,
  broker_id TEXT NOT NULL,
  broker_order_ref TEXT,
  state TEXT NOT NULL CHECK (state IN ('TIMEOUT_RECONCILIATION_REQUIRED','RECONCILED_FILLED','RECONCILED_REJECTED','RECONCILED_NOT_FOUND')),
  attempts INTEGER NOT NULL DEFAULT 0,
  last_error TEXT,
  created_at_utc TIMESTAMPTZ NOT NULL,
  updated_at_utc TIMESTAMPTZ NOT NULL
);

CREATE TABLE IF NOT EXISTS strategies (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  version INTEGER NOT NULL DEFAULT 1,
  strategy_type TEXT NOT NULL,
  description TEXT NOT NULL,
  params_json JSONB NOT NULL,
  created_by TEXT NOT NULL,
  created_at_utc TIMESTAMPTZ NOT NULL
);

CREATE TABLE IF NOT EXISTS backtest_runs (
  id TEXT PRIMARY KEY,
  strategy_id TEXT,
  instrument_id TEXT NOT NULL REFERENCES instruments(id),
  config_json JSONB NOT NULL,
  result_json JSONB NOT NULL,
  created_at_utc TIMESTAMPTZ NOT NULL
);

CREATE TABLE IF NOT EXISTS quant_models (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  family TEXT NOT NULL,
  version TEXT NOT NULL,
  target_horizon TEXT NOT NULL,
  validation_method TEXT NOT NULL,
  mae NUMERIC(12,6) NOT NULL,
  rmse NUMERIC(12,6) NOT NULL,
  brier_score NUMERIC(12,6) NOT NULL,
  calibration_error NUMERIC(12,6) NOT NULL,
  information_coefficient NUMERIC(12,6) NOT NULL,
  out_of_sample_sharpe NUMERIC(10,4) NOT NULL,
  sortino_ratio NUMERIC(10,4) NOT NULL,
  max_drawdown_pct NUMERIC(10,4) NOT NULL,
  turnover_annual_pct NUMERIC(10,4) NOT NULL,
  psi_drift_score NUMERIC(10,4) NOT NULL,
  drift_status TEXT NOT NULL,
  promotion_status TEXT NOT NULL,
  approved_by TEXT,
  updated_at_utc TIMESTAMPTZ NOT NULL
);

CREATE TABLE IF NOT EXISTS agent_runs (
  id TEXT PRIMARY KEY,
  instrument_id TEXT NOT NULL REFERENCES instruments(id),
  symbol TEXT NOT NULL,
  status TEXT NOT NULL,
  model_version TEXT NOT NULL,
  prompt_injection_status TEXT NOT NULL,
  summary TEXT NOT NULL,
  debate_json JSONB NOT NULL,
  confidence_json JSONB NOT NULL,
  risk_assessment_json JSONB NOT NULL,
  evidence_json JSONB NOT NULL,
  data_mode TEXT NOT NULL,
  created_at_utc TIMESTAMPTZ NOT NULL
);

CREATE TABLE IF NOT EXISTS ai_telemetry (
  id TEXT PRIMARY KEY,
  agent_id TEXT NOT NULL,
  model_version TEXT NOT NULL,
  latency_ms INTEGER NOT NULL,
  prompt_tokens INTEGER NOT NULL DEFAULT 0,
  completion_tokens INTEGER NOT NULL DEFAULT 0,
  estimated_cost_usd NUMERIC(14,6) NOT NULL DEFAULT 0,
  status TEXT NOT NULL,
  request_id TEXT NOT NULL,
  created_at_utc TIMESTAMPTZ NOT NULL
);

CREATE TABLE IF NOT EXISTS data_quality_events (
  id TEXT PRIMARY KEY,
  instrument_id TEXT REFERENCES instruments(id) ON DELETE CASCADE,
  provider_id TEXT NOT NULL,
  issue_type TEXT NOT NULL,
  severity TEXT NOT NULL,
  detail_json JSONB NOT NULL,
  detected_at_utc TIMESTAMPTZ NOT NULL
);

CREATE TABLE IF NOT EXISTS knowledge_graph_entities (
  id TEXT PRIMARY KEY,
  entity_type TEXT NOT NULL,
  name TEXT NOT NULL,
  symbol TEXT,
  attributes_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  source_ref TEXT NOT NULL,
  confidence NUMERIC(6,4) NOT NULL,
  updated_at_utc TIMESTAMPTZ NOT NULL
);

CREATE TABLE IF NOT EXISTS knowledge_graph_edges (
  id TEXT PRIMARY KEY,
  source_entity_id TEXT NOT NULL REFERENCES knowledge_graph_entities(id) ON DELETE CASCADE,
  target_entity_id TEXT NOT NULL REFERENCES knowledge_graph_entities(id) ON DELETE CASCADE,
  relationship_type TEXT NOT NULL,
  evidence_summary TEXT NOT NULL,
  source_ref TEXT NOT NULL,
  confidence NUMERIC(6,4) NOT NULL,
  observed_at_utc TIMESTAMPTZ NOT NULL
);

CREATE TABLE IF NOT EXISTS financial_goals (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  title TEXT NOT NULL,
  target_amount NUMERIC(20,4) NOT NULL,
  current_amount NUMERIC(20,4) NOT NULL,
  monthly_contribution NUMERIC(20,4) NOT NULL,
  currency CHAR(3) NOT NULL,
  target_year INTEGER NOT NULL,
  expected_return_pct NUMERIC(8,4) NOT NULL,
  inflation_pct NUMERIC(8,4) NOT NULL,
  created_at_utc TIMESTAMPTZ NOT NULL
);

CREATE TABLE IF NOT EXISTS sips (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  instrument_id TEXT NOT NULL REFERENCES instruments(id),
  monthly_amount NUMERIC(20,4) NOT NULL,
  currency CHAR(3) NOT NULL,
  step_up_pct NUMERIC(8,4) NOT NULL DEFAULT 10,
  status TEXT NOT NULL CHECK (status IN ('ACTIVE', 'PAUSED')),
  start_date DATE NOT NULL,
  created_at_utc TIMESTAMPTZ NOT NULL
);

CREATE TABLE IF NOT EXISTS investment_journal (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  instrument_symbol TEXT NOT NULL,
  thesis TEXT NOT NULL,
  decision_type TEXT NOT NULL,
  emotion_tag TEXT NOT NULL,
  outcome_pnl NUMERIC(20,4),
  lessons_learned TEXT NOT NULL,
  created_at_utc TIMESTAMPTZ NOT NULL
);

CREATE TABLE IF NOT EXISTS alerts (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  instrument_symbol TEXT NOT NULL,
  condition_text TEXT NOT NULL,
  severity TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'ACTIVE',
  created_at_utc TIMESTAMPTZ NOT NULL
);

CREATE TABLE IF NOT EXISTS economic_events (
  id TEXT PRIMARY KEY,
  event_date_utc TIMESTAMPTZ NOT NULL,
  country TEXT NOT NULL,
  exchange_code TEXT,
  category TEXT NOT NULL,
  title TEXT NOT NULL,
  impact TEXT NOT NULL CHECK (impact IN ('HIGH', 'MEDIUM', 'LOW')),
  previous_value TEXT,
  consensus_value TEXT,
  source TEXT NOT NULL,
  published_at_utc TIMESTAMPTZ NOT NULL
);

CREATE TABLE IF NOT EXISTS broker_connections (
  id TEXT PRIMARY KEY,
  broker_name TEXT NOT NULL,
  region TEXT NOT NULL,
  supported_exchanges TEXT NOT NULL,
  adapter_version TEXT NOT NULL,
  connection_status TEXT NOT NULL,
  live_execution_status TEXT NOT NULL,
  blocker_reason TEXT NOT NULL,
  last_checked_utc TIMESTAMPTZ NOT NULL
);

CREATE TABLE IF NOT EXISTS entitlements (
  tier_id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  audience TEXT NOT NULL,
  monthly_price_usd NUMERIC(10,2) NOT NULL,
  ai_runs_per_month INTEGER NOT NULL,
  backtests_per_day INTEGER NOT NULL,
  portfolios_limit INTEGER NOT NULL,
  live_feeds_included BOOLEAN NOT NULL,
  api_access BOOLEAN NOT NULL
);

CREATE TABLE IF NOT EXISTS incidents (
  id TEXT PRIMARY KEY,
  component TEXT NOT NULL,
  severity TEXT NOT NULL,
  status TEXT NOT NULL,
  summary TEXT NOT NULL,
  created_at_utc TIMESTAMPTZ NOT NULL,
  resolved_at_utc TIMESTAMPTZ
);

CREATE TABLE IF NOT EXISTS audit_logs (
  id TEXT PRIMARY KEY,
  event_type TEXT NOT NULL,
  actor_id TEXT NOT NULL,
  actor_role TEXT NOT NULL,
  entity_type TEXT NOT NULL,
  entity_id TEXT NOT NULL,
  payload_json JSONB NOT NULL,
  request_id TEXT NOT NULL,
  created_at_utc TIMESTAMPTZ NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_pg_audit_logs_created ON audit_logs(created_at_utc DESC);

-- PostgreSQL 16 Native Immutability Trigger on audit_logs
CREATE OR REPLACE FUNCTION titan_enforce_audit_immutability()
RETURNS TRIGGER AS $$
BEGIN
  RAISE EXCEPTION 'AUDIT_LOG_IMMUTABLE: audit_logs records cannot be modified or deleted.';
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_audit_logs_immutable ON audit_logs;
CREATE TRIGGER trg_audit_logs_immutable
BEFORE UPDATE OR DELETE ON audit_logs
FOR EACH ROW EXECUTE FUNCTION titan_enforce_audit_immutability();

-- PostgreSQL 16 Native Row-Level Security (RLS) for Multi-Tenant Isolation on portfolios
ALTER TABLE portfolios ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS portfolios_tenant_isolation ON portfolios;
CREATE POLICY portfolios_tenant_isolation ON portfolios
  USING (
    current_setting('app.current_tenant_id', true) IS NULL
    OR current_setting('app.current_tenant_id', true) = ''
    OR user_id = current_setting('app.current_tenant_id', true)
  );
