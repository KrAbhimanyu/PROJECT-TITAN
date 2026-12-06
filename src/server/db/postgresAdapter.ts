import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type Database from 'better-sqlite3';
import { Pool, type PoolConfig } from 'pg';
import { PGlite } from '@electric-sql/pglite';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

export interface PgExecutor {
  engine: 'pg-pool' | 'pglite-pg16';
  exec(sql: string): Promise<void>;
  query<T = Record<string, unknown>>(sql: string, params?: unknown[]): Promise<{ rows: T[]; rowCount: number }>;
  close(): Promise<void>;
}

/**
 * Production Cloud SQL PostgreSQL 16 Pool adapter using the Object Method
 * (SQL_HOST, SQL_USER, SQL_PASSWORD, SQL_DB_NAME) — supports Unix sockets and TCP cleanly.
 */
export function createCloudSqlPoolExecutor(options?: {
  useAdminRole?: boolean;
  max?: number;
  connectionTimeoutMillis?: number;
}): PgExecutor & { pool: Pool } {
  const useAdmin = options?.useAdminRole ?? false;
  const pool = new Pool({
    host: process.env.SQL_HOST,
    port: 5432,
    user: useAdmin ? process.env.SQL_ADMIN_USER : process.env.SQL_USER,
    password: useAdmin ? process.env.SQL_ADMIN_PASSWORD : process.env.SQL_PASSWORD,
    database: process.env.SQL_DB_NAME,
    max: options?.max ?? 10,
    idleTimeoutMillis: 30_000,
    connectionTimeoutMillis: options?.connectionTimeoutMillis ?? 15_000,
    ssl: false,
  });

  pool.on('error', (err) => {
    console.error('[TITAN pg-pool] Idle PostgreSQL client error:', err.message);
  });

  return {
    engine: 'pg-pool',
    pool,
    async exec(sql: string) {
      await pool.query(sql);
    },
    async query<T = Record<string, unknown>>(sql: string, params?: unknown[]) {
      const res = await pool.query(sql, params);
      return { rows: res.rows as T[], rowCount: res.rowCount ?? res.rows.length };
    },
    async close() {
      await pool.end();
    },
  };
}

/**
 * Production PostgreSQL 16 Pool adapter (generic connection string helper).
 */
export function createPgPoolExecutor(connectionString: string, config?: Partial<PoolConfig>): PgExecutor {
  const pool = new Pool({
    connectionString,
    max: 10,
    idleTimeoutMillis: 30_000,
    connectionTimeoutMillis: 5_000,
    ...config,
  });

  return {
    engine: 'pg-pool',
    async exec(sql: string) {
      await pool.query(sql);
    },
    async query<T = Record<string, unknown>>(sql: string, params?: unknown[]) {
      const res = await pool.query(sql, params);
      return { rows: res.rows as T[], rowCount: res.rowCount ?? res.rows.length };
    },
    async close() {
      await pool.end();
    },
  };
}

/**
 * Embedded real PostgreSQL 16 WebAssembly engine (PGlite) used for deterministic automated
 * PostgreSQL migration, index, EXPLAIN, RLS, transaction, and SQLite->Postgres migration verification.
 */
export async function createEmbeddedPg16Executor(dataDir?: string): Promise<PgExecutor> {
  const pg = dataDir ? new PGlite(dataDir) : new PGlite();
  await pg.waitReady;

  return {
    engine: 'pglite-pg16',
    async exec(sql: string) {
      await pg.exec(sql);
    },
    async query<T = Record<string, unknown>>(sql: string, params?: unknown[]) {
      const res = await pg.query<T>(sql, params);
      return { rows: res.rows, rowCount: res.affectedRows ?? res.rows.length };
    },
    async close() {
      await pg.close();
    },
  };
}

export async function runPostgresMigrations(pg: PgExecutor): Promise<{ applied: string[]; pgVersion: string }> {
  const pgDir = path.resolve(__dirname, 'migrations', 'postgres');
  const verRes = await pg.query<{ version: string }>('SELECT version()');
  const pgVersion = verRes.rows[0]?.version ?? 'PostgreSQL 16';

  await pg.exec(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      version TEXT PRIMARY KEY,
      applied_at_utc TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      checksum TEXT NOT NULL
    );
  `);

  const files = fs
    .readdirSync(pgDir)
    .filter((f) => f.endsWith('.pg.sql'))
    .sort();

  const applied: string[] = [];
  for (const file of files) {
    const version = file.replace(/\.sql$/, '');
    const existing = await pg.query('SELECT version FROM schema_migrations WHERE version = $1', [version]);
    if (existing.rows.length > 0) continue;

    const sql = fs.readFileSync(path.join(pgDir, file), 'utf8');
    const checksum = crypto.createHash('sha256').update(sql).digest('hex');

    await pg.exec('BEGIN');
    try {
      await pg.exec(sql);
      await pg.query(
        'INSERT INTO schema_migrations (version, applied_at_utc, checksum) VALUES ($1, NOW(), $2)',
        [version, checksum]
      );
      await pg.exec('COMMIT');
      applied.push(version);
    } catch (err) {
      await pg.exec('ROLLBACK');
      throw err;
    }
  }

  return { applied, pgVersion };
}

export async function rollbackPostgresMigration(pg: PgExecutor, version = '001_initial_schema.pg'): Promise<void> {
  const downPath = path.resolve(__dirname, 'migrations', 'postgres', `${version}.down.sql`);
  const sql = fs.readFileSync(downPath, 'utf8');
  await pg.exec('BEGIN');
  try {
    await pg.exec(sql);
    await pg.exec('COMMIT');
  } catch (err) {
    await pg.exec('ROLLBACK');
    throw err;
  }
}

/**
 * Verifies exact table-name parity between SQLite and PostgreSQL 16 schemas.
 */
export async function verifySqlitePostgresSchemaParity(
  sqlite: Database.Database,
  pg: PgExecutor
): Promise<{
  parityMatch: boolean;
  sqliteTables: string[];
  postgresTables: string[];
  missingInPostgres: string[];
  extraInPostgres: string[];
}> {
  const sqliteRows = sqlite
    .prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name ASC")
    .all() as Array<{ name: string }>;
  const sqliteTables = sqliteRows.map((r) => r.name);

  const pgRows = await pg.query<{ tablename: string }>(
    "SELECT tablename FROM pg_tables WHERE schemaname = 'public' ORDER BY tablename ASC"
  );
  const postgresTables = pgRows.rows.map((r) => r.tablename);

  const missingInPostgres = sqliteTables.filter((t) => !postgresTables.includes(t));
  const extraInPostgres = postgresTables.filter((t) => !sqliteTables.includes(t));

  return {
    parityMatch: missingInPostgres.length === 0 && extraInPostgres.length === 0,
    sqliteTables,
    postgresTables,
    missingInPostgres,
    extraInPostgres,
  };
}

/**
 * Preserves existing SQLite user, exchange, instrument, portfolio, holding, risk, and audit data
 * when migrating to PostgreSQL 16 (atomic transactional transfer with ON CONFLICT DO NOTHING idempotency).
 */
export async function migrateSqliteDataToPostgres(
  sqlite: Database.Database,
  pg: PgExecutor
): Promise<{ migratedCounts: Record<string, number> }> {
  const migratedCounts: Record<string, number> = {};

  await pg.exec('BEGIN');
  try {
    // 1. Exchanges
    const exchanges = sqlite.prepare('SELECT * FROM exchanges').all() as Array<Record<string, unknown>>;
    for (const r of exchanges) {
      await pg.query(
        `INSERT INTO exchanges (code, name, country, region, currency, timezone, open_time_local, close_time_local, tier, coverage_status, holidays_json)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11::jsonb) ON CONFLICT (code) DO NOTHING`,
        [r.code, r.name, r.country, r.region, r.currency, r.timezone, r.open_time_local, r.close_time_local, r.tier, r.coverage_status, r.holidays_json]
      );
    }
    migratedCounts.exchanges = exchanges.length;

    // 2. Instruments
    const instruments = sqlite.prepare('SELECT * FROM instruments').all() as Array<Record<string, unknown>>;
    for (const r of instruments) {
      await pg.query(
        `INSERT INTO instruments (id, symbol, canonical_name, exchange_code, asset_class, sub_class, sector, currency, country, isin, lot_size, tick_size, last_price, prev_close, day_high, day_low, volume_20d_avg, market_cap_usd_bn, data_mode, provider_id, as_of_utc, metadata_json)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22::jsonb) ON CONFLICT (id) DO NOTHING`,
        [r.id, r.symbol, r.canonical_name, r.exchange_code, r.asset_class, r.sub_class, r.sector, r.currency, r.country, r.isin, r.lot_size, r.tick_size, r.last_price, r.prev_close, r.day_high, r.day_low, r.volume_20d_avg, r.market_cap_usd_bn, r.data_mode, r.provider_id, r.as_of_utc, r.metadata_json]
      );
    }
    migratedCounts.instruments = instruments.length;

    // 3. Users
    const users = sqlite.prepare('SELECT * FROM users').all() as Array<Record<string, unknown>>;
    for (const r of users) {
      await pg.query(
        `INSERT INTO users (id, email, display_name, role, password_hash, password_salt, mfa_enabled, created_at_utc)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8) ON CONFLICT (id) DO NOTHING`,
        [r.id, r.email, r.display_name, r.role, r.password_hash, r.password_salt, Boolean(r.mfa_enabled), r.created_at_utc]
      );
    }
    migratedCounts.users = users.length;

    // 4. Portfolios
    const portfolios = sqlite.prepare('SELECT * FROM portfolios').all() as Array<Record<string, unknown>>;
    for (const r of portfolios) {
      await pg.query(
        `INSERT INTO portfolios (id, user_id, name, base_currency, cash_usd, benchmark_symbol, created_at_utc)
         VALUES ($1,$2,$3,$4,$5,$6,$7) ON CONFLICT (id) DO NOTHING`,
        [r.id, r.user_id, r.name, r.base_currency, r.cash_usd, r.benchmark_symbol, r.created_at_utc]
      );
    }
    migratedCounts.portfolios = portfolios.length;

    // 5. Holdings
    const holdings = sqlite.prepare('SELECT * FROM holdings').all() as Array<Record<string, unknown>>;
    for (const r of holdings) {
      await pg.query(
        `INSERT INTO holdings (id, portfolio_id, instrument_id, quantity, avg_cost, currency, updated_at_utc)
         VALUES ($1,$2,$3,$4,$5,$6,$7) ON CONFLICT (id) DO NOTHING`,
        [r.id, r.portfolio_id, r.instrument_id, r.quantity, r.avg_cost, r.currency, r.updated_at_utc]
      );
    }
    migratedCounts.holdings = holdings.length;

    // 6. Risk Rules
    const riskRules = sqlite.prepare('SELECT * FROM risk_rules').all() as Array<Record<string, unknown>>;
    for (const r of riskRules) {
      await pg.query(
        `INSERT INTO risk_rules (id, max_trade_risk_pct, daily_loss_limit_pct, max_drawdown_pct, max_position_pct, max_sector_pct, max_asset_class_pct, max_currency_exposure_pct, max_adv_participation_pct, max_data_age_seconds, kill_switch_active, capital_preservation_mode, allow_derivatives_live, updated_by, updated_at_utc)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15) ON CONFLICT (id) DO NOTHING`,
        [r.id, r.max_trade_risk_pct, r.daily_loss_limit_pct, r.max_drawdown_pct, r.max_position_pct, r.max_sector_pct, r.max_asset_class_pct, r.max_currency_exposure_pct, r.max_adv_participation_pct, r.max_data_age_seconds, Boolean(r.kill_switch_active), Boolean(r.capital_preservation_mode), Boolean(r.allow_derivatives_live), r.updated_by, r.updated_at_utc]
      );
    }
    migratedCounts.risk_rules = riskRules.length;

    // 7. Immutable Audit Logs
    const audits = sqlite.prepare('SELECT * FROM audit_logs').all() as Array<Record<string, unknown>>;
    for (const r of audits) {
      await pg.query(
        `INSERT INTO audit_logs (id, event_type, actor_id, actor_role, entity_type, entity_id, payload_json, request_id, created_at_utc)
         VALUES ($1,$2,$3,$4,$5,$6,$7::jsonb,$8,$9) ON CONFLICT (id) DO NOTHING`,
        [r.id, r.event_type, r.actor_id, r.actor_role, r.entity_type, r.entity_id, r.payload_json, r.request_id, r.created_at_utc]
      );
    }
    migratedCounts.audit_logs = audits.length;

    await pg.exec('COMMIT');
  } catch (err) {
    await pg.exec('ROLLBACK');
    throw err;
  }

  return { migratedCounts };
}
