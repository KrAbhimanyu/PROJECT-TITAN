-- Down Migration 005: Rollback Milestone 14 tables
DROP TABLE IF EXISTS usage_metering_ledger;
DROP TABLE IF EXISTS user_subscriptions;
DROP TABLE IF EXISTS research_feedback;
DROP TABLE IF EXISTS ai_eval_runs;
DROP TABLE IF EXISTS provider_entitlements;
DROP TABLE IF EXISTS beta_analytics_events;
DROP TABLE IF EXISTS beta_user_onboarding;
DELETE FROM schema_migrations WHERE version = '005_milestone14_beta_activation_ai_commercial';
