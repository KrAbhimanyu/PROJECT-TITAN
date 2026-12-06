import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type Database from 'better-sqlite3';
import { getDb } from '../src/server/db/database.ts';
import {
  createEmbeddedPg16Executor,
  migrateSqliteDataToPostgres,
  rollbackPostgresMigration,
  runPostgresMigrations,
  verifySqlitePostgresSchemaParity,
  type PgExecutor,
} from '../src/server/db/postgresAdapter.ts';

describe('Milestone 10 Task 3 — PostgreSQL 16 Production Migration & Verification', () => {
  let sqlite: Database.Database;
  let pg: PgExecutor;

  beforeAll(async () => {
    sqlite = getDb(':memory:');
    pg = await createEmbeddedPg16Executor();
  }, 30_000);

  afterAll(async () => {
    await pg.close();
    sqlite.close();
  });

  it('connects to genuine PostgreSQL 16+ engine and executes forward migrations idempotently', async () => {
    const firstRun = await runPostgresMigrations(pg);
    expect(firstRun.pgVersion).toMatch(/PostgreSQL (1[6-9]|[2-9]\d)/i);
    expect(firstRun.applied).toContain('001_initial_schema.pg');

    // Second run must be idempotent (zero re-applied migrations)
    const secondRun = await runPostgresMigrations(pg);
    expect(secondRun.applied).toHaveLength(0);
  });

  it('verifies 100% table schema parity between SQLite and PostgreSQL', async () => {
    const parity = await verifySqlitePostgresSchemaParity(sqlite, pg);
    expect(parity.missingInPostgres).toEqual([]);
    expect(parity.extraInPostgres).toEqual([]);
    expect(parity.parityMatch).toBe(true);
    expect(parity.postgresTables.length).toBeGreaterThanOrEqual(28);
  });

  it('verifies indexes and PostgreSQL EXPLAIN query plans on time-series and audit tables', async () => {
    const idxRes = await pg.query<{ indexname: string }>(
      "SELECT indexname FROM pg_indexes WHERE schemaname = 'public' ORDER BY indexname ASC"
    );
    const indexNames = idxRes.rows.map((r) => r.indexname);
    expect(indexNames).toContain('idx_pg_ohlcv_pit');
    expect(indexNames).toContain('idx_pg_audit_logs_created');
    expect(indexNames).toContain('idx_pg_portfolios_user');

    const explain = await pg.query<{ 'QUERY PLAN': string }>(
      "EXPLAIN SELECT * FROM ohlcv_bars WHERE instrument_id = 'inst-nasdaq-msft' ORDER BY bar_date DESC LIMIT 30"
    );
    expect(explain.rows.length).toBeGreaterThan(0);
  });

  it('preserves SQLite user, instrument, portfolio, holding, risk, and audit data during PostgreSQL migration', async () => {
    const { migratedCounts } = await migrateSqliteDataToPostgres(sqlite, pg);
    expect(migratedCounts.exchanges).toBe(9);
    expect(migratedCounts.instruments).toBe(24);
    expect(migratedCounts.portfolios).toBe(1);
    expect(migratedCounts.holdings).toBe(8);
    expect(migratedCounts.risk_rules).toBe(1);
    expect(migratedCounts.audit_logs).toBeGreaterThanOrEqual(1);

    const pgHoldings = await pg.query<{ c: string }>('SELECT COUNT(*)::text as c FROM holdings');
    expect(Number(pgHoldings.rows[0].c)).toBe(8);

    // Re-running migration must preserve data idempotently without duplicating rows
    await migrateSqliteDataToPostgres(sqlite, pg);
    const pgHoldingsAfter = await pg.query<{ c: string }>('SELECT COUNT(*)::text as c FROM holdings');
    expect(Number(pgHoldingsAfter.rows[0].c)).toBe(8);
  });

  it('enforces ACID transaction rollback integrity on financial ledger failure', async () => {
    const before = await pg.query<{ cash_usd: string }>("SELECT cash_usd::text FROM portfolios WHERE id = 'port-global-core'");
    await pg.exec('BEGIN');
    await pg.query("UPDATE portfolios SET cash_usd = cash_usd - 5000 WHERE id = 'port-global-core'");
    await pg.exec('ROLLBACK');
    const after = await pg.query<{ cash_usd: string }>("SELECT cash_usd::text FROM portfolios WHERE id = 'port-global-core'");
    expect(Number(after.rows[0].cash_usd)).toBe(Number(before.rows[0].cash_usd));
  });

  it('enforces database-level audit_logs immutability trigger (blocks UPDATE & DELETE)', async () => {
    await expect(
      pg.query("UPDATE audit_logs SET event_type = 'TAMPERED'")
    ).rejects.toThrow(/AUDIT_LOG_IMMUTABLE/);

    await expect(
      pg.query('DELETE FROM audit_logs')
    ).rejects.toThrow(/AUDIT_LOG_IMMUTABLE/);
  });

  it('verifies PostgreSQL Row-Level Security policy exists on portfolios table', async () => {
    const rls = await pg.query<{ policyname: string }>(
      "SELECT policyname FROM pg_policies WHERE schemaname = 'public' AND tablename = 'portfolios'"
    );
    expect(rls.rows.map((r) => r.policyname)).toContain('portfolios_tenant_isolation');
  });

  it('validates clean migration rollback (.down.sql) and re-application', async () => {
    await rollbackPostgresMigration(pg, '005_milestone15_pilot_security_dr_compliance.pg');
    await rollbackPostgresMigration(pg, '004_milestone14_beta_activation_ai_commercial.pg');
    await rollbackPostgresMigration(pg, '003_milestone13_beta_research_ops.pg');
    await rollbackPostgresMigration(pg, '002_watchlists.pg');
    await rollbackPostgresMigration(pg, '001_initial_schema.pg');
    const tablesAfterDown = await pg.query<{ tablename: string }>(
      "SELECT tablename FROM pg_tables WHERE schemaname = 'public' AND tablename IN ('holdings', 'watchlists', 'research_reports', 'provider_entitlements', 'user_subscriptions', 'security_assessment_findings', 'beta_pilot_cohorts', 'dr_drill_runs', 'legal_compliance_reviews')"
    );
    expect(tablesAfterDown.rows).toHaveLength(0);

    // Re-apply forward migrations cleanly
    const reapplied = await runPostgresMigrations(pg);
    expect(reapplied.applied).toContain('001_initial_schema.pg');
    expect(reapplied.applied).toContain('002_watchlists.pg');
    expect(reapplied.applied).toContain('003_milestone13_beta_research_ops.pg');
    expect(reapplied.applied).toContain('004_milestone14_beta_activation_ai_commercial.pg');
    expect(reapplied.applied).toContain('005_milestone15_pilot_security_dr_compliance.pg');
  });
});
