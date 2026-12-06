-- PROJECT TITAN — Rollback for Migration 001
PRAGMA foreign_keys = OFF;

DROP TABLE IF EXISTS audit_logs;
DROP TABLE IF EXISTS incidents;
DROP TABLE IF EXISTS entitlements;
DROP TABLE IF EXISTS broker_connections;
DROP TABLE IF EXISTS economic_events;
DROP TABLE IF EXISTS alerts;
DROP TABLE IF EXISTS investment_journal;
DROP TABLE IF EXISTS sips;
DROP TABLE IF EXISTS financial_goals;
DROP TABLE IF EXISTS knowledge_graph_edges;
DROP TABLE IF EXISTS knowledge_graph_entities;
DROP TABLE IF EXISTS agent_runs;
DROP TABLE IF EXISTS quant_models;
DROP TABLE IF EXISTS backtest_runs;
DROP TABLE IF EXISTS strategies;
DROP TABLE IF EXISTS paper_orders;
DROP TABLE IF EXISTS order_approvals;
DROP TABLE IF EXISTS risk_decisions;
DROP TABLE IF EXISTS risk_rules;
DROP TABLE IF EXISTS tax_lots;
DROP TABLE IF EXISTS holdings;
DROP TABLE IF EXISTS portfolios;
DROP TABLE IF EXISTS corporate_actions;
DROP TABLE IF EXISTS fundamentals;
DROP TABLE IF EXISTS ohlcv_bars;
DROP TABLE IF EXISTS instruments;
DROP TABLE IF EXISTS exchanges;
DROP TABLE IF EXISTS sessions;
DROP TABLE IF EXISTS users;

DELETE FROM schema_migrations WHERE version = '001_initial_schema';
PRAGMA foreign_keys = ON;
