-- PostgreSQL Down Migration 004: Rollback Milestone 14 tables
DROP TABLE IF EXISTS usage_metering_ledger CASCADE;
DROP TABLE IF EXISTS user_subscriptions CASCADE;
DROP TABLE IF EXISTS research_feedback CASCADE;
DROP TABLE IF EXISTS ai_eval_runs CASCADE;
DROP TABLE IF EXISTS provider_entitlements CASCADE;
DROP TABLE IF EXISTS beta_analytics_events CASCADE;
DROP TABLE IF EXISTS beta_user_onboarding CASCADE;
DELETE FROM schema_migrations WHERE version = '004_milestone14_beta_activation_ai_commercial.pg';
