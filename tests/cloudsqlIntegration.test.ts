import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import { getDb } from '../src/server/db/database.ts';
import {
  createCloudSqlPoolExecutor,
  migrateSqliteDataToPostgres,
  verifySqlitePostgresSchemaParity,
} from '../src/server/db/postgresAdapter.ts';
import { closeCloudSqlPool, getCloudSqlDb, isCloudSqlConfigured, schema } from '../src/db/index.ts';

const hasRealCloudSql = isCloudSqlConfigured();

describe.skipIf(!hasRealCloudSql)('Real Managed Cloud SQL PostgreSQL Integration Suite (Milestone 11 Task 1)', () => {
  const appPg = createCloudSqlPoolExecutor({ useAdminRole: false, max: 10 });
  const adminPg = createCloudSqlPoolExecutor({ useAdminRole: true, max: 4 });
  const sqlite = getDb(':memory:');

  afterAll(async () => {
    await closeCloudSqlPool();
    await appPg.close();
    await adminPg.close();
    sqlite.close();
  });

  it('connects via real pg.Pool Object Method and reports real PostgreSQL engine version & separate roles', async () => {
    const appInfo = await appPg.query<{ version: string; current_user: string; db: string }>(
      'SELECT version() AS version, current_user, current_database() AS db'
    );
    const adminInfo = await adminPg.query<{ current_user: string }>('SELECT current_user');

    expect(appInfo.rows[0].version).toMatch(/^PostgreSQL (16|17|18)\./);
    expect(appInfo.rows[0].db).toBe(process.env.SQL_DB_NAME);
    expect(appInfo.rows[0].current_user).toBe(process.env.SQL_USER);
    expect(adminInfo.rows[0].current_user).toBe(process.env.SQL_ADMIN_USER);
    expect(appInfo.rows[0].current_user).not.toBe(adminInfo.rows[0].current_user);
  });

  it('achieves exact 51-table schema parity between SQLite WAL and live Cloud SQL PostgreSQL', async () => {
    const parity = await verifySqlitePostgresSchemaParity(sqlite, appPg);
    expect(parity.missingInPostgres).toEqual([]);
    expect(parity.extraInPostgres).toEqual([]);
    expect(parity.parityMatch).toBe(true);
    expect(parity.postgresTables.length).toBe(51);
  });

  it('enforces real separate-role privilege boundaries (SQL_USER blocked from DDL; SQL_ADMIN_USER permitted)', async () => {
    // Non-admin app role must NOT be allowed to alter schema structure
    await expect(
      appPg.query('ALTER TABLE portfolios ADD COLUMN IF NOT EXISTS unauthorized_col TEXT')
    ).rejects.toThrow();

    // Admin role can configure RLS policies and immutability triggers on existing Drizzle tables
    await adminPg.exec(`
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

      ALTER TABLE portfolios ENABLE ROW LEVEL SECURITY;
      DROP POLICY IF EXISTS portfolios_tenant_isolation ON portfolios;
      CREATE POLICY portfolios_tenant_isolation ON portfolios
        USING (
          current_setting('app.current_tenant_id', true) IS NULL
          OR current_setting('app.current_tenant_id', true) = ''
          OR user_id = current_setting('app.current_tenant_id', true)
        );
    `);

    const rlsCheck = await adminPg.query<{ relrowsecurity: boolean }>(
      "SELECT relrowsecurity FROM pg_class WHERE relname = 'portfolios'"
    );
    expect(rlsCheck.rows[0]?.relrowsecurity).toBe(true);
  });

  it('migrates SQLite reference data atomically into Cloud SQL without modifying SQLite and reads via Drizzle ORM', async () => {
    const sqliteInstBefore = (sqlite.prepare('SELECT COUNT(*) as c FROM instruments').get() as { c: number }).c;
    const { migratedCounts } = await migrateSqliteDataToPostgres(sqlite, appPg);

    expect(migratedCounts.exchanges).toBeGreaterThanOrEqual(9);
    expect(migratedCounts.instruments).toBeGreaterThanOrEqual(24);
    expect(migratedCounts.portfolios).toBeGreaterThanOrEqual(1);
    expect(migratedCounts.holdings).toBeGreaterThanOrEqual(8);

    // Verify Drizzle ORM typed query against real Cloud SQL pool
    const drizzleDb = getCloudSqlDb();
    const nseInstruments = await drizzleDb
      .select()
      .from(schema.instruments)
      .where(eq(schema.instruments.exchangeCode, 'NSE'));
    expect(nseInstruments.length).toBeGreaterThanOrEqual(4);

    // SQLite untouched
    const sqliteInstAfter = (sqlite.prepare('SELECT COUNT(*) as c FROM instruments').get() as { c: number }).c;
    expect(sqliteInstAfter).toBe(sqliteInstBefore);
  });

  it('enforces real multi-tenant Row-Level Security (RLS) on portfolios using non-owner SQL_USER role', async () => {
    const suffix = crypto.randomBytes(4).toString('hex');
    const tenantA = `tenant-a-${suffix}`;
    const tenantB = `tenant-b-${suffix}`;
    const portA = `port-rls-a-${suffix}`;
    const portB = `port-rls-b-${suffix}`;

    await adminPg.query(
      `INSERT INTO portfolios (id, user_id, name, base_currency, cash_usd, benchmark_symbol, created_at_utc)
       VALUES ($1, $2, 'Tenant A Alpha Book', 'USD', 50000, 'SPY', NOW()),
              ($3, $4, 'Tenant B Beta Book', 'INR', 75000, 'NIFTYBEES.NS', NOW())`,
      [portA, tenantA, portB, tenantB]
    );

    const client = await appPg.pool.connect();
    try {
      await client.query('BEGIN');
      await client.query("SELECT set_config('app.current_tenant_id', $1, true)", [tenantA]);
      const visibleToA = await client.query<{ id: string; user_id: string }>(
        'SELECT id, user_id FROM portfolios WHERE id IN ($1, $2)',
        [portA, portB]
      );
      expect(visibleToA.rows.map((r) => r.id)).toEqual([portA]);

      await client.query("SELECT set_config('app.current_tenant_id', $1, true)", [tenantB]);
      const visibleToB = await client.query<{ id: string; user_id: string }>(
        'SELECT id, user_id FROM portfolios WHERE id IN ($1, $2)',
        [portA, portB]
      );
      expect(visibleToB.rows.map((r) => r.id)).toEqual([portB]);
      await client.query('COMMIT');
    } finally {
      client.release();
      await adminPg.query('DELETE FROM portfolios WHERE id IN ($1, $2)', [portA, portB]);
    }
  });

  it('enforces immutable audit_logs trigger and ACID transactional rollback on financial balances', async () => {
    const auditId = `aud-immut-${crypto.randomBytes(4).toString('hex')}`;
    await appPg.query(
      `INSERT INTO audit_logs (id, event_type, actor_id, actor_role, entity_type, entity_id, payload_json, request_id, created_at_utc)
       VALUES ($1, 'CLOUDSQL_INTEGRITY_CHECK', 'SYSTEM', 'ADMIN', 'TEST', $1, '{}'::jsonb, 'req-m11', NOW())`,
      [auditId]
    );

    await expect(
      appPg.query("UPDATE audit_logs SET event_type = 'TAMPERED' WHERE id = $1", [auditId])
    ).rejects.toThrow(/AUDIT_LOG_IMMUTABLE/);

    await expect(appPg.query('DELETE FROM audit_logs WHERE id = $1', [auditId])).rejects.toThrow(
      /AUDIT_LOG_IMMUTABLE/
    );

    // Transactional rollback preserves exact portfolio cash balance
    const portId = `port-tx-${crypto.randomBytes(4).toString('hex')}`;
    await appPg.query(
      `INSERT INTO portfolios (id, user_id, name, base_currency, cash_usd, benchmark_symbol, created_at_utc)
       VALUES ($1, 'tx-user', 'ACID Rollback Verification', 'USD', 100000.0000, 'SPY', NOW())`,
      [portId]
    );

    const client = await appPg.pool.connect();
    try {
      await client.query('BEGIN');
      await client.query('UPDATE portfolios SET cash_usd = cash_usd - 25000.2500 WHERE id = $1', [portId]);
      await client.query('ROLLBACK');
    } finally {
      client.release();
    }

    const afterRollback = await appPg.query<{ cash_usd: string }>(
      'SELECT cash_usd FROM portfolios WHERE id = $1',
      [portId]
    );
    expect(Number(afterRollback.rows[0].cash_usd)).toBeCloseTo(100000, 4);

    // Clean up test portfolio row
    await adminPg.query('DELETE FROM portfolios WHERE id = $1', [portId]);
  });

  it('handles 5 concurrent pooled financial debit transactions atomically with zero lost updates', async () => {
    const portId = `port-conc-${crypto.randomBytes(4).toString('hex')}`;
    await appPg.query(
      `INSERT INTO portfolios (id, user_id, name, base_currency, cash_usd, benchmark_symbol, created_at_utc)
       VALUES ($1, 'conc-user', 'Concurrency Ledger', 'USD', 10000.0000, 'SPY', NOW())`,
      [portId]
    );

    try {
      await Promise.all(
        Array.from({ length: 5 }, async () => {
          const client = await appPg.pool.connect();
          try {
            await client.query('BEGIN');
            await client.query('SELECT cash_usd FROM portfolios WHERE id = $1 FOR UPDATE', [portId]);
            await client.query('UPDATE portfolios SET cash_usd = cash_usd - 500.0000 WHERE id = $1', [portId]);
            await client.query('COMMIT');
          } catch (e) {
            await client.query('ROLLBACK');
            throw e;
          } finally {
            client.release();
          }
        })
      );

      const finalRow = await appPg.query<{ cash_usd: string }>(
        'SELECT cash_usd FROM portfolios WHERE id = $1',
        [portId]
      );
      expect(Number(finalRow.rows[0].cash_usd)).toBeCloseTo(7500, 4);
      expect(appPg.pool.totalCount).toBeGreaterThanOrEqual(1);
    } finally {
      await adminPg.query('DELETE FROM portfolios WHERE id = $1', [portId]);
    }
  });

  it('verifies logical snapshot backup & restore integrity on real Cloud SQL PostgreSQL', async () => {
    const tmpFile = path.join(os.tmpdir(), `titan-cloudsql-backup-${Date.now()}.json`);
    const snapId = `port-bak-${crypto.randomBytes(4).toString('hex')}`;

    await appPg.query(
      `INSERT INTO portfolios (id, user_id, name, base_currency, cash_usd, benchmark_symbol, created_at_utc)
       VALUES ($1, 'backup-user', 'Snapshot Test Portfolio', 'USD', 88123.4500, 'SPY', NOW())`,
      [snapId]
    );

    try {
      const exported = await appPg.query<Record<string, unknown>>(
        'SELECT id, user_id, name, base_currency, cash_usd, benchmark_symbol, created_at_utc FROM portfolios WHERE id = $1',
        [snapId]
      );
      const payload = JSON.stringify({ exportedAtUtc: new Date().toISOString(), portfolios: exported.rows });
      const checksum = crypto.createHash('sha256').update(payload).digest('hex');
      fs.writeFileSync(tmpFile, payload, 'utf8');

      // Delete row and restore from verified checksummed snapshot
      await adminPg.query('DELETE FROM portfolios WHERE id = $1', [snapId]);
      const gone = await appPg.query('SELECT id FROM portfolios WHERE id = $1', [snapId]);
      expect(gone.rows.length).toBe(0);

      const restoredRaw = fs.readFileSync(tmpFile, 'utf8');
      expect(crypto.createHash('sha256').update(restoredRaw).digest('hex')).toBe(checksum);
      const parsed = JSON.parse(restoredRaw) as { portfolios: Array<Record<string, unknown>> };
      for (const p of parsed.portfolios) {
        await appPg.query(
          `INSERT INTO portfolios (id, user_id, name, base_currency, cash_usd, benchmark_symbol, created_at_utc)
           VALUES ($1, $2, $3, $4, $5, $6, $7)`,
          [p.id, p.user_id, p.name, p.base_currency, p.cash_usd, p.benchmark_symbol, p.created_at_utc]
        );
      }

      const restoredRow = await appPg.query<{ cash_usd: string; name: string }>(
        'SELECT cash_usd, name FROM portfolios WHERE id = $1',
        [snapId]
      );
      expect(restoredRow.rows[0].name).toBe('Snapshot Test Portfolio');
      expect(Number(restoredRow.rows[0].cash_usd)).toBeCloseTo(88123.45, 4);
    } finally {
      await adminPg.query('DELETE FROM portfolios WHERE id = $1', [snapId]);
      if (fs.existsSync(tmpFile)) fs.unlinkSync(tmpFile);
    }
  });
});
