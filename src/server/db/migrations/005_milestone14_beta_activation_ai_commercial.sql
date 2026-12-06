-- Migration 005: Milestone 14 — Beta Onboarding, Privacy Analytics, Provider Entitlements, AI Quality, Research Feedback & Commercial Readiness
-- Strictly additive & backward-compatible with all existing 40 tables.

CREATE TABLE IF NOT EXISTS beta_user_onboarding (
  user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  preferred_markets_json TEXT NOT NULL DEFAULT '["NSE","NASDAQ"]',
  preferred_currencies_json TEXT NOT NULL DEFAULT '["INR","USD"]',
  walkthrough_completed INTEGER NOT NULL DEFAULT 0,
  watchlist_initialized INTEGER NOT NULL DEFAULT 0,
  email_verified INTEGER NOT NULL DEFAULT 0,
  onboarding_completed_at_utc TEXT,
  updated_at_utc TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS beta_analytics_events (
  id TEXT PRIMARY KEY,
  user_id_hash TEXT NOT NULL,
  event_type TEXT NOT NULL,
  feature_key TEXT NOT NULL,
  latency_ms INTEGER NOT NULL DEFAULT 0,
  status_code INTEGER NOT NULL DEFAULT 200,
  created_at_utc TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_beta_analytics_created ON beta_analytics_events(created_at_utc);
CREATE INDEX IF NOT EXISTS idx_beta_analytics_event_type ON beta_analytics_events(event_type, feature_key);

CREATE TABLE IF NOT EXISTS provider_entitlements (
  provider_id TEXT PRIMARY KEY,
  provider_name TEXT NOT NULL,
  account_verified INTEGER NOT NULL DEFAULT 0,
  contract_status TEXT NOT NULL DEFAULT 'UNCONTRACTED',
  permitted_exchanges_json TEXT NOT NULL DEFAULT '[]',
  permitted_asset_classes_json TEXT NOT NULL DEFAULT '[]',
  permitted_use_cases_json TEXT NOT NULL DEFAULT '[]',
  display_rights_verified INTEGER NOT NULL DEFAULT 0,
  redistribution_rights_verified INTEGER NOT NULL DEFAULT 0,
  data_retention_rights TEXT NOT NULL DEFAULT 'NONE',
  rate_limit_per_minute INTEGER NOT NULL DEFAULT 60,
  monthly_cost_cap_usd REAL NOT NULL DEFAULT 0,
  validation_status TEXT NOT NULL DEFAULT 'NOT_VALIDATED',
  last_validated_utc TEXT,
  activated INTEGER NOT NULL DEFAULT 0,
  activated_by TEXT,
  updated_at_utc TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS ai_eval_runs (
  id TEXT PRIMARY KEY,
  dataset_version TEXT NOT NULL,
  model_version TEXT NOT NULL,
  total_cases INTEGER NOT NULL,
  pass_rate_pct REAL NOT NULL,
  evidence_coverage_pct REAL NOT NULL,
  citation_accuracy_pct REAL NOT NULL,
  numerical_accuracy_pct REAL NOT NULL,
  hallucination_rate_pct REAL NOT NULL,
  uncertainty_handling_pct REAL NOT NULL,
  avg_latency_ms INTEGER NOT NULL,
  estimated_cost_usd REAL NOT NULL,
  summary_json TEXT NOT NULL,
  triggered_by TEXT NOT NULL,
  created_at_utc TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_ai_eval_runs_created ON ai_eval_runs(created_at_utc);

CREATE TABLE IF NOT EXISTS research_feedback (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  report_id TEXT,
  agent_run_id TEXT,
  usefulness_rating INTEGER NOT NULL,
  citation_quality_rating INTEGER NOT NULL,
  clarity_rating INTEGER NOT NULL,
  missing_info_note TEXT NOT NULL DEFAULT '',
  incorrect_statement_note TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'OPEN',
  created_at_utc TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_research_feedback_user ON research_feedback(user_id, created_at_utc);

CREATE TABLE IF NOT EXISTS user_subscriptions (
  user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  tier_id TEXT NOT NULL DEFAULT 'FREE_RESEARCH',
  status TEXT NOT NULL DEFAULT 'BETA_COMPLIMENTARY',
  billing_mode TEXT NOT NULL DEFAULT 'NO_PAYMENT_COLLECTED_BETA',
  grace_period_ends_utc TEXT,
  cancel_at_period_end INTEGER NOT NULL DEFAULT 0,
  cancelled_at_utc TEXT,
  updated_at_utc TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_user_subscriptions_tier_status ON user_subscriptions(tier_id, status);

CREATE TABLE IF NOT EXISTS usage_metering_ledger (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  metric_key TEXT NOT NULL,
  units INTEGER NOT NULL DEFAULT 1,
  estimated_cost_usd REAL NOT NULL DEFAULT 0,
  period_ym TEXT NOT NULL,
  created_at_utc TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_usage_metering_user_period ON usage_metering_ledger(user_id, period_ym, metric_key);
