-- PROJECT TITAN — Migration 001: Complete Multi-Asset Relational Schema
-- Compatible with SQLite 3 (WAL + FK) and PostgreSQL 16 parity

PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS schema_migrations (
  version TEXT PRIMARY KEY,
  applied_at_utc TEXT NOT NULL,
  checksum TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  email TEXT UNIQUE NOT NULL,
  display_name TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('ADMIN', 'ANALYST', 'VIEWER')),
  password_hash TEXT NOT NULL,
  password_salt TEXT NOT NULL,
  mfa_enabled INTEGER NOT NULL DEFAULT 0,
  created_at_utc TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role TEXT NOT NULL,
  created_at_utc TEXT NOT NULL,
  expires_at_utc TEXT NOT NULL,
  revoked_at_utc TEXT
);

CREATE TABLE IF NOT EXISTS exchanges (
  code TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  country TEXT NOT NULL,
  region TEXT NOT NULL,
  currency TEXT NOT NULL,
  timezone TEXT NOT NULL,
  open_time_local TEXT NOT NULL,
  close_time_local TEXT NOT NULL,
  tier TEXT NOT NULL CHECK (tier IN ('PRIMARY', 'EXPANSION')),
  coverage_status TEXT NOT NULL,
  holidays_json TEXT NOT NULL DEFAULT '[]'
);

CREATE TABLE IF NOT EXISTS instruments (
  id TEXT PRIMARY KEY,
  symbol TEXT NOT NULL,
  canonical_name TEXT NOT NULL,
  exchange_code TEXT NOT NULL REFERENCES exchanges(code),
  asset_class TEXT NOT NULL CHECK (asset_class IN ('EQUITY','FIXED_INCOME','FX','COMMODITY','DERIVATIVE','FUND_REAL_ASSET','DIGITAL_ASSET')),
  sub_class TEXT NOT NULL,
  sector TEXT NOT NULL,
  currency TEXT NOT NULL,
  country TEXT NOT NULL,
  isin TEXT,
  lot_size INTEGER NOT NULL DEFAULT 1,
  tick_size REAL NOT NULL DEFAULT 0.01,
  last_price REAL NOT NULL,
  prev_close REAL NOT NULL,
  day_high REAL NOT NULL,
  day_low REAL NOT NULL,
  volume_20d_avg REAL NOT NULL,
  market_cap_usd_bn REAL,
  data_mode TEXT NOT NULL CHECK (data_mode IN ('LIVE_LICENSED','DELAYED_PUBLIC','SIMULATED_RESEARCH')),
  provider_id TEXT NOT NULL,
  as_of_utc TEXT NOT NULL,
  metadata_json TEXT NOT NULL DEFAULT '{}'
);

CREATE INDEX IF NOT EXISTS idx_instruments_asset_exchange ON instruments(asset_class, exchange_code);
CREATE INDEX IF NOT EXISTS idx_instruments_symbol ON instruments(symbol);

CREATE TABLE IF NOT EXISTS ohlcv_bars (
  instrument_id TEXT NOT NULL REFERENCES instruments(id) ON DELETE CASCADE,
  bar_date TEXT NOT NULL,
  open REAL NOT NULL,
  high REAL NOT NULL,
  low REAL NOT NULL,
  close REAL NOT NULL,
  volume REAL NOT NULL,
  available_at_utc TEXT NOT NULL,
  data_mode TEXT NOT NULL,
  PRIMARY KEY (instrument_id, bar_date)
);

CREATE INDEX IF NOT EXISTS idx_ohlcv_pit ON ohlcv_bars(instrument_id, bar_date, available_at_utc);

CREATE TABLE IF NOT EXISTS fundamentals (
  id TEXT PRIMARY KEY,
  instrument_id TEXT NOT NULL REFERENCES instruments(id) ON DELETE CASCADE,
  period_end TEXT NOT NULL,
  available_at_utc TEXT NOT NULL,
  revenue_bn REAL,
  net_income_bn REAL,
  eps REAL,
  pe_ratio REAL,
  pb_ratio REAL,
  ev_ebitda REAL,
  roe_pct REAL,
  debt_to_equity REAL,
  dividend_yield_pct REAL,
  free_cash_flow_bn REAL,
  credit_rating TEXT,
  expense_ratio_pct REAL,
  aum_bn REAL,
  tracking_error_pct REAL,
  provenance TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS corporate_actions (
  id TEXT PRIMARY KEY,
  instrument_id TEXT NOT NULL REFERENCES instruments(id) ON DELETE CASCADE,
  action_type TEXT NOT NULL,
  ex_date TEXT NOT NULL,
  description TEXT NOT NULL,
  value REAL,
  currency TEXT NOT NULL,
  source TEXT NOT NULL,
  published_at_utc TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS portfolios (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  name TEXT NOT NULL,
  base_currency TEXT NOT NULL DEFAULT 'USD',
  cash_usd REAL NOT NULL DEFAULT 100000,
  benchmark_symbol TEXT NOT NULL DEFAULT 'SPY',
  created_at_utc TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS holdings (
  id TEXT PRIMARY KEY,
  portfolio_id TEXT NOT NULL REFERENCES portfolios(id) ON DELETE CASCADE,
  instrument_id TEXT NOT NULL REFERENCES instruments(id),
  quantity REAL NOT NULL,
  avg_cost REAL NOT NULL,
  currency TEXT NOT NULL,
  updated_at_utc TEXT NOT NULL,
  UNIQUE(portfolio_id, instrument_id)
);

CREATE TABLE IF NOT EXISTS tax_lots (
  id TEXT PRIMARY KEY,
  portfolio_id TEXT NOT NULL REFERENCES portfolios(id) ON DELETE CASCADE,
  instrument_id TEXT NOT NULL REFERENCES instruments(id),
  acquired_date TEXT NOT NULL,
  quantity REAL NOT NULL,
  cost_basis_per_unit REAL NOT NULL,
  currency TEXT NOT NULL,
  jurisdiction TEXT NOT NULL DEFAULT 'INDIA_FY2025_26',
  status TEXT NOT NULL DEFAULT 'OPEN'
);

CREATE TABLE IF NOT EXISTS risk_rules (
  id TEXT PRIMARY KEY,
  max_trade_risk_pct REAL NOT NULL DEFAULT 1.5,
  daily_loss_limit_pct REAL NOT NULL DEFAULT 3.0,
  max_drawdown_pct REAL NOT NULL DEFAULT 12.0,
  max_position_pct REAL NOT NULL DEFAULT 15.0,
  max_sector_pct REAL NOT NULL DEFAULT 35.0,
  max_asset_class_pct REAL NOT NULL DEFAULT 80.0,
  max_currency_exposure_pct REAL NOT NULL DEFAULT 85.0,
  max_adv_participation_pct REAL NOT NULL DEFAULT 2.0,
  max_data_age_seconds INTEGER NOT NULL DEFAULT 900,
  kill_switch_active INTEGER NOT NULL DEFAULT 0,
  capital_preservation_mode INTEGER NOT NULL DEFAULT 0,
  allow_derivatives_live INTEGER NOT NULL DEFAULT 0,
  updated_by TEXT NOT NULL,
  updated_at_utc TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS risk_decisions (
  id TEXT PRIMARY KEY,
  portfolio_id TEXT NOT NULL,
  instrument_id TEXT NOT NULL,
  approved INTEGER NOT NULL,
  status TEXT NOT NULL,
  recommended_max_qty REAL NOT NULL,
  estimated_order_value_usd REAL NOT NULL,
  estimated_trade_risk_pct REAL NOT NULL,
  checks_json TEXT NOT NULL,
  evaluated_at_utc TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS order_approvals (
  approval_id TEXT PRIMARY KEY,
  idempotency_key TEXT UNIQUE NOT NULL,
  portfolio_id TEXT NOT NULL REFERENCES portfolios(id),
  instrument_id TEXT NOT NULL REFERENCES instruments(id),
  side TEXT NOT NULL CHECK (side IN ('BUY', 'SELL')),
  quantity REAL NOT NULL,
  order_type TEXT NOT NULL CHECK (order_type IN ('MARKET', 'LIMIT')),
  limit_price REAL,
  stop_loss_price REAL,
  currency TEXT NOT NULL,
  execution_mode TEXT NOT NULL CHECK (execution_mode IN ('PAPER_SIMULATED', 'LIVE_BROKER')),
  broker_id TEXT,
  exact_order_hash TEXT NOT NULL,
  estimated_notional REAL NOT NULL,
  estimated_fees REAL NOT NULL,
  estimated_slippage REAL NOT NULL,
  risk_decision_id TEXT NOT NULL REFERENCES risk_decisions(id),
  expires_at_utc TEXT NOT NULL,
  status TEXT NOT NULL,
  created_at_utc TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS paper_orders (
  id TEXT PRIMARY KEY,
  approval_id TEXT NOT NULL REFERENCES order_approvals(approval_id),
  idempotency_key TEXT UNIQUE NOT NULL,
  portfolio_id TEXT NOT NULL REFERENCES portfolios(id),
  instrument_id TEXT NOT NULL REFERENCES instruments(id),
  side TEXT NOT NULL,
  quantity REAL NOT NULL,
  filled_quantity REAL NOT NULL,
  order_type TEXT NOT NULL,
  fill_price REAL NOT NULL,
  fees REAL NOT NULL,
  slippage_cost REAL NOT NULL,
  currency TEXT NOT NULL,
  status TEXT NOT NULL,
  risk_decision_id TEXT NOT NULL REFERENCES risk_decisions(id),
  created_at_utc TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS strategies (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  version INTEGER NOT NULL DEFAULT 1,
  strategy_type TEXT NOT NULL,
  description TEXT NOT NULL,
  params_json TEXT NOT NULL,
  created_by TEXT NOT NULL,
  created_at_utc TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS backtest_runs (
  id TEXT PRIMARY KEY,
  strategy_id TEXT,
  instrument_id TEXT NOT NULL REFERENCES instruments(id),
  config_json TEXT NOT NULL,
  result_json TEXT NOT NULL,
  created_at_utc TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS quant_models (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  family TEXT NOT NULL,
  version TEXT NOT NULL,
  target_horizon TEXT NOT NULL,
  validation_method TEXT NOT NULL,
  mae REAL NOT NULL,
  rmse REAL NOT NULL,
  brier_score REAL NOT NULL,
  calibration_error REAL NOT NULL,
  information_coefficient REAL NOT NULL,
  out_of_sample_sharpe REAL NOT NULL,
  sortino_ratio REAL NOT NULL,
  max_drawdown_pct REAL NOT NULL,
  turnover_annual_pct REAL NOT NULL,
  psi_drift_score REAL NOT NULL,
  drift_status TEXT NOT NULL,
  promotion_status TEXT NOT NULL,
  approved_by TEXT,
  updated_at_utc TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS agent_runs (
  id TEXT PRIMARY KEY,
  instrument_id TEXT NOT NULL REFERENCES instruments(id),
  symbol TEXT NOT NULL,
  status TEXT NOT NULL,
  model_version TEXT NOT NULL,
  prompt_injection_status TEXT NOT NULL,
  summary TEXT NOT NULL,
  debate_json TEXT NOT NULL,
  confidence_json TEXT NOT NULL,
  risk_assessment_json TEXT NOT NULL,
  evidence_json TEXT NOT NULL,
  data_mode TEXT NOT NULL,
  created_at_utc TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS knowledge_graph_entities (
  id TEXT PRIMARY KEY,
  entity_type TEXT NOT NULL,
  name TEXT NOT NULL,
  symbol TEXT,
  attributes_json TEXT NOT NULL DEFAULT '{}',
  source_ref TEXT NOT NULL,
  confidence REAL NOT NULL,
  updated_at_utc TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS knowledge_graph_edges (
  id TEXT PRIMARY KEY,
  source_entity_id TEXT NOT NULL REFERENCES knowledge_graph_entities(id) ON DELETE CASCADE,
  target_entity_id TEXT NOT NULL REFERENCES knowledge_graph_entities(id) ON DELETE CASCADE,
  relationship_type TEXT NOT NULL,
  evidence_summary TEXT NOT NULL,
  source_ref TEXT NOT NULL,
  confidence REAL NOT NULL,
  observed_at_utc TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS financial_goals (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  title TEXT NOT NULL,
  target_amount REAL NOT NULL,
  current_amount REAL NOT NULL,
  monthly_contribution REAL NOT NULL,
  currency TEXT NOT NULL,
  target_year INTEGER NOT NULL,
  expected_return_pct REAL NOT NULL,
  inflation_pct REAL NOT NULL,
  created_at_utc TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS sips (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  instrument_id TEXT NOT NULL REFERENCES instruments(id),
  monthly_amount REAL NOT NULL,
  currency TEXT NOT NULL,
  step_up_pct REAL NOT NULL DEFAULT 10,
  status TEXT NOT NULL CHECK (status IN ('ACTIVE', 'PAUSED')),
  start_date TEXT NOT NULL,
  created_at_utc TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS investment_journal (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  instrument_symbol TEXT NOT NULL,
  thesis TEXT NOT NULL,
  decision_type TEXT NOT NULL,
  emotion_tag TEXT NOT NULL,
  outcome_pnl REAL,
  lessons_learned TEXT NOT NULL,
  created_at_utc TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS alerts (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  instrument_symbol TEXT NOT NULL,
  condition_text TEXT NOT NULL,
  severity TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'ACTIVE',
  created_at_utc TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS economic_events (
  id TEXT PRIMARY KEY,
  event_date_utc TEXT NOT NULL,
  country TEXT NOT NULL,
  exchange_code TEXT,
  category TEXT NOT NULL,
  title TEXT NOT NULL,
  impact TEXT NOT NULL CHECK (impact IN ('HIGH', 'MEDIUM', 'LOW')),
  previous_value TEXT,
  consensus_value TEXT,
  source TEXT NOT NULL,
  published_at_utc TEXT NOT NULL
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
  last_checked_utc TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS entitlements (
  tier_id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  audience TEXT NOT NULL,
  monthly_price_usd REAL NOT NULL,
  ai_runs_per_month INTEGER NOT NULL,
  backtests_per_day INTEGER NOT NULL,
  portfolios_limit INTEGER NOT NULL,
  live_feeds_included INTEGER NOT NULL,
  api_access INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS incidents (
  id TEXT PRIMARY KEY,
  component TEXT NOT NULL,
  severity TEXT NOT NULL,
  status TEXT NOT NULL,
  summary TEXT NOT NULL,
  created_at_utc TEXT NOT NULL,
  resolved_at_utc TEXT
);

CREATE TABLE IF NOT EXISTS audit_logs (
  id TEXT PRIMARY KEY,
  event_type TEXT NOT NULL,
  actor_id TEXT NOT NULL,
  actor_role TEXT NOT NULL,
  entity_type TEXT NOT NULL,
  entity_id TEXT NOT NULL,
  payload_json TEXT NOT NULL,
  request_id TEXT NOT NULL,
  created_at_utc TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_audit_logs_created ON audit_logs(created_at_utc DESC);
