#!/usr/bin/env npx tsx
/**
 * PROJECT TITAN — Managed Cloud SQL Read-Only Snapshot & Isolated PostgreSQL Recovery Drill (Milestone 16)
 *
 * Non-destructive, ₹0-cost verification:
 * 1. Connects READ-ONLY to the live Managed Cloud SQL PostgreSQL instance (never modifies or overwrites it).
 * 2. Inspects live server settings (version, ssl, wal_level, archive_mode, max_connections),
 *    51-table schema count, RLS policies, and audit_logs immutability trigger.
 * 3. Extracts a deterministic logical snapshot of core tables (exchanges, instruments, users,
 *    portfolios, holdings, risk_rules, audit_logs) and computes a SHA-256 digest.
 * 4. Provisions a clean, isolated local PostgreSQL instance (PGlite), runs all forward PostgreSQL
 *    migrations, restores the live Cloud SQL snapshot atomically, and validates:
 *    - Exact 51-table schema parity against live Cloud SQL
 *    - Exact restored row-count parity for every snapshotted table
 *    - Tenant isolation RLS policy presence on portfolios
 *    - Audit log immutability trigger rejects UPDATE and DELETE
 * 5. Reports measured recovery duration against RPO (5m) / RTO (60m) targets and explicitly documents
 *    whether managed GCP Cloud SQL PITR clone requires external gcloud/cost approval.
 */
import 'dotenv/config';
import crypto from 'node:crypto';
import {
  createCloudSqlPoolExecutor,
  createEmbeddedPg16Executor,
  runPostgresMigrations,
} from '../src/server/db/postgresAdapter.ts';

async function main() {
  const startedAt = Date.now();
  const timestampUtc = new Date().toISOString();

  if (!process.env.SQL_HOST || !process.env.SQL_DB_NAME || !process.env.SQL_USER || !process.env.SQL_PASSWORD) {
    console.error(
      JSON.stringify(
        {
          status: 'BLOCKED_EXTERNAL',
          timestampUtc,
          reason: 'Missing SQL_HOST/SQL_DB_NAME/SQL_USER/SQL_PASSWORD environment variables for live Cloud SQL read-only snapshot.',
        },
        null,
        2
      )
    );
    process.exit(1);
  }

  const cloudSql = createCloudSqlPoolExecutor({ useAdminRole: false, max: 4 });
  const isolatedPg = await createEmbeddedPg16Executor();

  try {
    // 1. Live Cloud SQL read-only inspection
    const verRes = await cloudSql.query('SELECT version()');
    const settingsRes = await cloudSql.query(
      `SELECT name, setting FROM pg_settings WHERE name IN ('ssl', 'wal_level', 'archive_mode', 'max_connections', 'server_version') ORDER BY name`
    );
    const settings = {};
    for (const row of settingsRes.rows) {
      settings[String(row.name)] = String(row.setting);
    }

    const liveTablesRes = await cloudSql.query(
      `SELECT tablename FROM pg_tables WHERE schemaname = 'public' ORDER BY tablename ASC`
    );
    const liveTables = liveTablesRes.rows.map((r) => String(r.tablename));

    const liveRlsRes = await cloudSql.query(
      `SELECT policyname, tablename FROM pg_policies WHERE schemaname = 'public' ORDER BY tablename, policyname`
    );
    const liveAuditTriggersRes = await cloudSql.query(
      `SELECT tgname FROM pg_trigger WHERE tgrelid = 'public.audit_logs'::regclass AND NOT tgisinternal ORDER BY tgname`
    );

    // 2. Read-only logical snapshot of core tables from live Cloud SQL
    const snapshotStartedAt = Date.now();
    const exchanges = (await cloudSql.query('SELECT * FROM exchanges ORDER BY code ASC')).rows;
    const instruments = (await cloudSql.query('SELECT * FROM instruments ORDER BY id ASC')).rows;
    const users = (await cloudSql.query('SELECT * FROM users ORDER BY id ASC')).rows;
    const portfolios = (await cloudSql.query('SELECT * FROM portfolios ORDER BY id ASC')).rows;
    const holdings = (await cloudSql.query('SELECT * FROM holdings ORDER BY id ASC')).rows;
    const riskRules = (await cloudSql.query('SELECT * FROM risk_rules ORDER BY id ASC')).rows;
    const auditLogs = (await cloudSql.query('SELECT * FROM audit_logs ORDER BY id ASC')).rows;
    const snapshotMs = Date.now() - snapshotStartedAt;

    const liveCounts = {
      tables: liveTables.length,
      exchanges: exchanges.length,
      instruments: instruments.length,
      users: users.length,
      portfolios: portfolios.length,
      holdings: holdings.length,
      risk_rules: riskRules.length,
      audit_logs: auditLogs.length,
    };

    const snapshotPayload = JSON.stringify({
      liveCounts,
      exchanges: exchanges.map((r) => r.code),
      instruments: instruments.map((r) => r.id),
      users: users.map((r) => r.id),
      portfolios: portfolios.map((r) => r.id),
      holdings: holdings.map((r) => r.id),
      risk_rules: riskRules.map((r) => r.id),
      audit_logs: auditLogs.map((r) => r.id),
    });
    const snapshotSha256 = crypto.createHash('sha256').update(snapshotPayload).digest('hex');

    // 3. Isolated PostgreSQL schema bootstrap + atomic restore
    const restoreStartedAt = Date.now();
    const migrationResult = await runPostgresMigrations(isolatedPg);

    await isolatedPg.exec('BEGIN');
    try {
      for (const r of exchanges) {
        await isolatedPg.query(
          `INSERT INTO exchanges (code, name, country, region, currency, timezone, open_time_local, close_time_local, tier, coverage_status, holidays_json)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11::jsonb) ON CONFLICT (code) DO NOTHING`,
          [
            r.code,
            r.name,
            r.country,
            r.region,
            r.currency,
            r.timezone,
            r.open_time_local,
            r.close_time_local,
            r.tier,
            r.coverage_status,
            typeof r.holidays_json === 'string' ? r.holidays_json : JSON.stringify(r.holidays_json ?? []),
          ]
        );
      }

      for (const r of instruments) {
        await isolatedPg.query(
          `INSERT INTO instruments (id, symbol, canonical_name, exchange_code, asset_class, sub_class, sector, currency, country, isin, lot_size, tick_size, last_price, prev_close, day_high, day_low, volume_20d_avg, market_cap_usd_bn, data_mode, provider_id, as_of_utc, metadata_json)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22::jsonb) ON CONFLICT (id) DO NOTHING`,
          [
            r.id,
            r.symbol,
            r.canonical_name,
            r.exchange_code,
            r.asset_class,
            r.sub_class,
            r.sector,
            r.currency,
            r.country,
            r.isin,
            r.lot_size,
            r.tick_size,
            r.last_price,
            r.prev_close,
            r.day_high,
            r.day_low,
            r.volume_20d_avg,
            r.market_cap_usd_bn,
            r.data_mode,
            r.provider_id,
            r.as_of_utc,
            typeof r.metadata_json === 'string' ? r.metadata_json : JSON.stringify(r.metadata_json ?? {}),
          ]
        );
      }

      for (const r of users) {
        await isolatedPg.query(
          `INSERT INTO users (id, email, display_name, role, password_hash, password_salt, mfa_enabled, created_at_utc)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8) ON CONFLICT (id) DO NOTHING`,
          [r.id, r.email, r.display_name, r.role, r.password_hash, r.password_salt, Boolean(r.mfa_enabled), r.created_at_utc]
        );
      }

      for (const r of portfolios) {
        await isolatedPg.query(
          `INSERT INTO portfolios (id, user_id, name, base_currency, cash_usd, benchmark_symbol, created_at_utc)
           VALUES ($1,$2,$3,$4,$5,$6,$7) ON CONFLICT (id) DO NOTHING`,
          [r.id, r.user_id, r.name, r.base_currency, r.cash_usd, r.benchmark_symbol, r.created_at_utc]
        );
      }

      for (const r of holdings) {
        await isolatedPg.query(
          `INSERT INTO holdings (id, portfolio_id, instrument_id, quantity, avg_cost, currency, updated_at_utc)
           VALUES ($1,$2,$3,$4,$5,$6,$7) ON CONFLICT (id) DO NOTHING`,
          [r.id, r.portfolio_id, r.instrument_id, r.quantity, r.avg_cost, r.currency, r.updated_at_utc]
        );
      }

      for (const r of riskRules) {
        await isolatedPg.query(
          `INSERT INTO risk_rules (id, max_trade_risk_pct, daily_loss_limit_pct, max_drawdown_pct, max_position_pct, max_sector_pct, max_asset_class_pct, max_currency_exposure_pct, max_adv_participation_pct, max_data_age_seconds, kill_switch_active, capital_preservation_mode, allow_derivatives_live, updated_by, updated_at_utc)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15) ON CONFLICT (id) DO NOTHING`,
          [
            r.id,
            r.max_trade_risk_pct,
            r.daily_loss_limit_pct,
            r.max_drawdown_pct,
            r.max_position_pct,
            r.max_sector_pct,
            r.max_asset_class_pct,
            r.max_currency_exposure_pct,
            r.max_adv_participation_pct,
            r.max_data_age_seconds,
            Boolean(r.kill_switch_active),
            Boolean(r.capital_preservation_mode),
            Boolean(r.allow_derivatives_live),
            r.updated_by,
            r.updated_at_utc,
          ]
        );
      }

      for (const r of auditLogs) {
        await isolatedPg.query(
          `INSERT INTO audit_logs (id, event_type, actor_id, actor_role, entity_type, entity_id, payload_json, request_id, created_at_utc)
           VALUES ($1,$2,$3,$4,$5,$6,$7::jsonb,$8,$9) ON CONFLICT (id) DO NOTHING`,
          [
            r.id,
            r.event_type,
            r.actor_id,
            r.actor_role,
            r.entity_type,
            r.entity_id,
            typeof r.payload_json === 'string' ? r.payload_json : JSON.stringify(r.payload_json ?? {}),
            r.request_id,
            r.created_at_utc,
          ]
        );
      }

      await isolatedPg.exec('COMMIT');
    } catch (err) {
      await isolatedPg.exec('ROLLBACK');
      throw err;
    }
    const restoreMs = Date.now() - restoreStartedAt;

    // 4. Verify restored isolated PostgreSQL instance
    const isolatedTablesRes = await isolatedPg.query(
      `SELECT tablename FROM pg_tables WHERE schemaname = 'public' ORDER BY tablename ASC`
    );
    const isolatedTables = isolatedTablesRes.rows.map((r) => String(r.tablename));
    const missingInRestored = liveTables.filter((t) => !isolatedTables.includes(t));
    const extraInRestored = isolatedTables.filter((t) => !liveTables.includes(t));

    const restoredCounts = {
      tables: isolatedTables.length,
      exchanges: Number((await isolatedPg.query('SELECT COUNT(*) AS c FROM exchanges')).rows[0]?.c ?? 0),
      instruments: Number((await isolatedPg.query('SELECT COUNT(*) AS c FROM instruments')).rows[0]?.c ?? 0),
      users: Number((await isolatedPg.query('SELECT COUNT(*) AS c FROM users')).rows[0]?.c ?? 0),
      portfolios: Number((await isolatedPg.query('SELECT COUNT(*) AS c FROM portfolios')).rows[0]?.c ?? 0),
      holdings: Number((await isolatedPg.query('SELECT COUNT(*) AS c FROM holdings')).rows[0]?.c ?? 0),
      risk_rules: Number((await isolatedPg.query('SELECT COUNT(*) AS c FROM risk_rules')).rows[0]?.c ?? 0),
      audit_logs: Number((await isolatedPg.query('SELECT COUNT(*) AS c FROM audit_logs')).rows[0]?.c ?? 0),
    };

    const isolatedRlsRes = await isolatedPg.query(
      `SELECT policyname, tablename FROM pg_policies WHERE schemaname = 'public' ORDER BY tablename, policyname`
    );

    // Verify audit_logs immutability trigger on restored instance
    let auditUpdateBlocked = false;
    let auditDeleteBlocked = false;
    if (auditLogs.length > 0) {
      const sampleId = String(auditLogs[0].id);
      try {
        await isolatedPg.query(`UPDATE audit_logs SET event_type = 'TAMPERED' WHERE id = $1`, [sampleId]);
      } catch {
        auditUpdateBlocked = true;
      }
      try {
        await isolatedPg.query(`DELETE FROM audit_logs WHERE id = $1`, [sampleId]);
      } catch {
        auditDeleteBlocked = true;
      }
    }

    const rowParityMatch =
      liveCounts.tables === restoredCounts.tables &&
      liveCounts.exchanges === restoredCounts.exchanges &&
      liveCounts.instruments === restoredCounts.instruments &&
      liveCounts.users === restoredCounts.users &&
      liveCounts.portfolios === restoredCounts.portfolios &&
      liveCounts.holdings === restoredCounts.holdings &&
      liveCounts.risk_rules === restoredCounts.risk_rules &&
      liveCounts.audit_logs === restoredCounts.audit_logs;

    const schemaParityMatch = missingInRestored.length === 0 && extraInRestored.length === 0;
    const rlsVerified =
      liveRlsRes.rows.some((r) => r.policyname === 'portfolios_tenant_isolation') &&
      isolatedRlsRes.rows.some((r) => r.policyname === 'portfolios_tenant_isolation');
    const immutabilityVerified = auditUpdateBlocked && auditDeleteBlocked;

    const allPassed = rowParityMatch && schemaParityMatch && rlsVerified && immutabilityVerified;
    const totalMs = Date.now() - startedAt;

    const report = {
      status: allPassed ? 'VERIFIED' : 'FAILED',
      timestampUtc,
      costUsd: 0,
      liveCloudSql: {
        databaseName: process.env.SQL_DB_NAME,
        serverVersion: settings.server_version ?? verRes.rows[0]?.version,
        ssl: settings.ssl ?? 'unknown',
        walLevel: settings.wal_level ?? 'unknown',
        archiveMode: settings.archive_mode ?? 'unknown',
        maxConnections: settings.max_connections ?? 'unknown',
        pitrEnabledOnLiveInstance: settings.archive_mode === 'on',
        rlsPolicies: liveRlsRes.rows,
        auditTriggers: liveAuditTriggersRes.rows.map((r) => r.tgname),
        mutatedByDrill: false,
      },
      isolatedRecovery: {
        engine: isolatedPg.engine,
        pgVersion: migrationResult.pgVersion,
        migrationsApplied: migrationResult.applied,
        snapshotSha256,
        liveCounts,
        restoredCounts,
        schemaParityMatch,
        missingInRestored,
        extraInRestored,
        rowParityMatch,
        rlsVerified,
        auditUpdateBlocked,
        auditDeleteBlocked,
        immutabilityVerified,
      },
      timings: {
        snapshotMs,
        restoreMs,
        totalDrillMs: totalMs,
        targetRpoSeconds: 300,
        targetRtoSeconds: 3600,
        meetsRtoTargetForLogicalRestore: totalMs < 3_600_000,
      },
      managedPitrCloneStatus: {
        status: 'BLOCKED_EXTERNAL',
        reason:
          'Live Cloud SQL Developer instance has archive_mode=off and gcloud CLI / billable clone approval are unavailable in this ₹0 sandbox. Managed GCP PITR clone must be executed with user cost approval after enabling automated backups + PITR on staging Cloud SQL.',
      },
    };

    console.log(JSON.stringify(report, null, 2));
    process.exit(allPassed ? 0 : 1);
  } finally {
    await cloudSql.close();
    await isolatedPg.close();
  }
}

main().catch((err) => {
  console.error('[CLOUDSQL-RECOVERY-DRILL-FAILED]', err instanceof Error ? err.message : String(err));
  process.exit(1);
});
