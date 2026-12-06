-- PostgreSQL Rollback Migration 003
DROP INDEX IF EXISTS idx_pg_user_profiles_status;
DROP INDEX IF EXISTS idx_pg_research_reports_inst_ver;
DROP INDEX IF EXISTS idx_pg_user_feedback_user_status;
DROP INDEX IF EXISTS idx_pg_beta_invitations_status;
DROP TABLE IF EXISTS research_reports;
DROP TABLE IF EXISTS user_feedback;
DROP TABLE IF EXISTS feature_flags;
DROP TABLE IF EXISTS beta_invitations;
DROP TABLE IF EXISTS beta_config;
DROP TABLE IF EXISTS user_account_profiles;
DELETE FROM schema_migrations WHERE version = '003_milestone13_beta_research_ops.pg';
