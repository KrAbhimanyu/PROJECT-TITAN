-- PROJECT TITAN — Rollback for Migration 002
DROP TRIGGER IF EXISTS prevent_audit_log_delete;
DROP TRIGGER IF EXISTS prevent_audit_log_update;
DROP INDEX IF EXISTS idx_journal_user;
DROP INDEX IF EXISTS idx_goals_user;
DROP INDEX IF EXISTS idx_portfolios_user;
DROP TABLE IF EXISTS broker_reconciliation_queue;
DROP TABLE IF EXISTS ai_telemetry;
DROP TABLE IF EXISTS data_quality_events;
DELETE FROM schema_migrations WHERE version = '002_hardening_and_audit_immutability';
