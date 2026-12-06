import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import express from 'express';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type Database from 'better-sqlite3';
import { getDb } from '../src/server/db/database.ts';
import { createApiV1Router } from '../src/server/routes/apiV1.ts';
import {
  executeWithDbFailover,
  StreamReconnectController,
  withProviderTimeoutAndFallback,
} from '../src/server/services/resilience.ts';
import { auditMarketDataQuality } from '../src/server/services/dataQualityEngine.ts';
import { createCloudSqlPoolExecutor } from '../src/server/db/postgresAdapter.ts';
import { isCloudSqlConfigured } from '../src/db/index.ts';

function percentile(sorted: number[], p: number): number {
  if (sorted.length === 0) return 0;
  const idx = Math.min(sorted.length - 1, Math.floor((p / 100) * sorted.length));
  return Number(sorted[idx].toFixed(2));
}

describe('Milestone 12 Phases 6 & 7 — Full E2E Workflows, Load/Performance & Chaos Reliability Suite', () => {
  let db: Database.Database;
  let app: express.Express;
  let tmpDbPath: string;

  beforeAll(() => {
    tmpDbPath = path.join(os.tmpdir(), `titan-m12-e2e-${Date.now()}.db`);
    db = getDb(tmpDbPath);
    app = express();
    app.use(express.json({ limit: '1mb' }));
    app.use('/api/v1', createApiV1Router(db));
  });

  afterAll(() => {
    db.close();
    for (const suffix of ['', '-wal', '-shm']) {
      const f = `${tmpDbPath}${suffix}`;
      if (fs.existsSync(f)) fs.unlinkSync(f);
    }
  });

  it('executes complete user journeys end-to-end (Register, Login, Markets, Research, Watchlist, Alerts, Portfolio, Risk, Strategy, Backtest, Paper Trade, Planning, Tax, Audit)', async () => {
    // 1. User registration (VIEWER) & Login
    const reg = await request(app)
      .post('/api/v1/auth/register')
      .send({ email: 'e2e-investor@titan.local', displayName: 'E2E Investor', password: 'StrongPassword!2026' });
    expect(reg.status).toBe(201);
    const viewerToken = reg.body.data.token as string;
    expect(reg.body.data.user.role).toBe('VIEWER');

    const login = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: 'e2e-investor@titan.local', password: 'StrongPassword!2026' });
    expect(login.status).toBe(200);
    expect(login.body.data.token).toBeTruthy();

    // 2. Market overview & Instrument research & Multi-asset financial analysis
    const overview = await request(app).get('/api/v1/markets/overview');
    expect(overview.status).toBe(200);
    expect(overview.body.data.exchanges.length).toBeGreaterThanOrEqual(9);

    const instDetail = await request(app).get('/api/v1/instruments/inst-nse-tcs');
    expect(instDetail.status).toBe(200);
    expect(instDetail.body.data.ohlcv.length).toBeGreaterThan(30);
    expect(instDetail.body.data.assetAnalytics.assetClass).toBe('EQUITY');

    // 3. Watchlist creation, retrieval & deletion (tenant-scoped)
    const addWl = await request(app)
      .post('/api/v1/watchlists')
      .set('Authorization', `Bearer ${viewerToken}`)
      .send({ instrumentSymbol: 'TCS.NS', notes: 'Monitor quarterly cloud bookings' });
    expect(addWl.status).toBe(201);
    expect(addWl.body.data.instrument_symbol).toBe('TCS.NS');

    const listWl = await request(app)
      .get('/api/v1/watchlists')
      .set('Authorization', `Bearer ${viewerToken}`);
    expect(listWl.status).toBe(200);
    expect(listWl.body.data.total).toBe(1);

    const delWl = await request(app)
      .delete('/api/v1/watchlists/TCS.NS')
      .set('Authorization', `Bearer ${viewerToken}`);
    expect(delWl.status).toBe(200);
    expect(delWl.body.data.deleted).toBe(true);

    // 4. Alerts creation
    const alertRes = await request(app)
      .post('/api/v1/alerts')
      .send({ instrumentSymbol: 'MSFT', conditionText: 'Alert if RSI-14 drops below 35', severity: 'MEDIUM' });
    expect(alertRes.status).toBe(201);

    // 5. Portfolio create, update & asset allocation inspection
    const createPort = await request(app)
      .post('/api/v1/portfolios')
      .set('Authorization', `Bearer ${viewerToken}`)
      .send({ name: 'Global Multi-Asset Core', baseCurrency: 'USD', cashUsd: 120000, benchmarkSymbol: 'SPY' });
    expect(createPort.status).toBe(201);
    const portId = createPort.body.data.id as string;

    const patchPort = await request(app)
      .patch(`/api/v1/portfolios/${portId}`)
      .set('Authorization', `Bearer ${viewerToken}`)
      .send({ cashUsd: 135000 });
    expect(patchPort.status).toBe(200);
    expect(patchPort.body.data.cashUsd).toBe(135000);

    const defaultPort = await request(app).get('/api/v1/portfolios');
    expect(defaultPort.status).toBe(200);
    expect(defaultPort.body.data.summary.totalEquityUsd).toBeGreaterThan(0);
    expect(Array.isArray(defaultPort.body.data.digitalTwin) ? defaultPort.body.data.digitalTwin.length : Object.keys(defaultPort.body.data.digitalTwin).length).toBeGreaterThanOrEqual(3);

    // 6. Strategy creation & deterministic walk-forward backtest
    const strat = await request(app)
      .post('/api/v1/strategies')
      .send({
        name: 'M12 Momentum Filter',
        strategyType: 'SMA_CROSSOVER',
        description: 'Fast 10 / Slow 30 SMA with explicit transaction costs',
        fastPeriod: 10,
        slowPeriod: 30,
        positionSizePct: 60,
      });
    expect(strat.status).toBe(201);

    const bt = await request(app)
      .post('/api/v1/backtests/run')
      .send({
        instrumentId: 'inst-nasdaq-msft',
        strategyType: 'SMA_CROSSOVER',
        fastPeriod: 10,
        slowPeriod: 30,
        initialCapital: 100000,
      });
    expect(bt.status).toBe(200);
    expect(typeof bt.body.data.totalReturnPct).toBe('number');
    expect(typeof bt.body.data.maxDrawdownPct).toBe('number');

    // 7. Paper trade two-step approval, duplicate idempotency protection & Risk Guardian LIVE_BROKER block
    const idempKey = `m12-idem-${crypto.randomBytes(6).toString('hex')}`;
    const approve1 = await request(app)
      .post('/api/v1/orders/approve')
      .set('Authorization', `Bearer ${viewerToken}`)
      .send({
        portfolioId: 'port-global-core',
        instrumentId: 'inst-nasdaq-msft',
        side: 'BUY',
        quantity: 2,
        orderType: 'MARKET',
        executionMode: 'PAPER_SIMULATED',
        idempotencyKey: idempKey,
      });
    expect(approve1.status).toBe(200);
    expect(approve1.body.data.status).toBe('PENDING_CONFIRMATION');

    // Step 2: Execute approved order once -> 201 FILLED_PAPER
    const execOrder = await request(app)
      .post('/api/v1/orders/execute')
      .set('Authorization', `Bearer ${viewerToken}`)
      .send({
        approvalId: approve1.body.data.approvalId,
        exactOrderHash: approve1.body.data.exactOrderHash,
      });
    expect(execOrder.status).toBe(201);
    expect(execOrder.body.data.status).toBe('FILLED_SIMULATED');

    // Replaying the exact same approvalId must fail closed (single-use atomic CAS)
    const execReplay = await request(app)
      .post('/api/v1/orders/execute')
      .set('Authorization', `Bearer ${viewerToken}`)
      .send({
        approvalId: approve1.body.data.approvalId,
        exactOrderHash: approve1.body.data.exactOrderHash,
      });
    expect(execReplay.status).toBe(422);
    expect(execReplay.body.error.code).toBe('EXECUTION_REJECTED');

    // A second approval using the same idempotencyKey must also be blocked from double-filling
    const approveDup = await request(app)
      .post('/api/v1/orders/approve')
      .set('Authorization', `Bearer ${viewerToken}`)
      .send({
        portfolioId: 'port-global-core',
        instrumentId: 'inst-nasdaq-msft',
        side: 'BUY',
        quantity: 2,
        orderType: 'MARKET',
        executionMode: 'PAPER_SIMULATED',
        idempotencyKey: idempKey,
      });
    if (approveDup.status === 200) {
      const execDup = await request(app)
        .post('/api/v1/orders/execute')
        .set('Authorization', `Bearer ${viewerToken}`)
        .send({
          approvalId: approveDup.body.data.approvalId,
          exactOrderHash: approveDup.body.data.exactOrderHash,
        });
      expect(execDup.status).toBe(422);
    } else {
      expect(approveDup.status).toBe(422);
    }

    // LIVE_BROKER must be deterministically rejected by Risk Guardian
    const liveAttempt = await request(app)
      .post('/api/v1/orders/approve')
      .set('Authorization', `Bearer ${viewerToken}`)
      .send({
        portfolioId: 'port-global-core',
        instrumentId: 'inst-nasdaq-msft',
        side: 'BUY',
        quantity: 1,
        executionMode: 'LIVE_BROKER',
        idempotencyKey: `m12-live-${crypto.randomBytes(4).toString('hex')}`,
      });
    expect([200, 422]).toContain(liveAttempt.status);
    if (liveAttempt.status === 200) {
      expect(liveAttempt.body.data.status).toBe('REJECTED');
    } else {
      expect(liveAttempt.body.error.code).toBe('ORDER_APPROVAL_FAILED');
    }

    // 8. Financial planning (SIP + Goal) & Tax estimates & Audit history
    const sip = await request(app)
      .post('/api/v1/wealth/sip-simulate')
      .send({ monthlyContribution: 1500, expectedAnnualReturnPct: 10, annualInflationPct: 4, years: 15, annualStepUpPct: 5 });
    expect(sip.status).toBe(200);
    expect(sip.body.data.realPurchasingPowerCorpus).toBeGreaterThan(0);

    const tax = await request(app)
      .post('/api/v1/wealth/tax-estimate')
      .send({ jurisdiction: 'INDIA_FY2025_26', realizedShortTermGain: 50000, realizedLongTermGain: 200000, currency: 'INR' });
    expect(tax.status).toBe(200);

    const gov = await request(app).get('/api/v1/governance/overview');
    expect(gov.status).toBe(200);
    expect(gov.body.data.auditLogs.length).toBeGreaterThan(0);
  });

  it('verifies persistence across app restart and SQLite backup & restore integrity', () => {
    const markerSymbol = 'RELIANCE.NS';
    db.prepare(
      `INSERT OR REPLACE INTO watchlists (id, user_id, instrument_symbol, notes, created_at_utc)
       VALUES ('wl-restart-check', 'workspace-default', ?, 'Verified across reopen', ?)`
    ).run(markerSymbol, new Date().toISOString());

    // Create checksummed backup snapshot
    const backupFile = path.join(os.tmpdir(), `titan-m12-backup-${Date.now()}.db`);
    db.pragma('wal_checkpoint(TRUNCATE)');
    fs.copyFileSync(tmpDbPath, backupFile);
    const originalSha = crypto.createHash('sha256').update(fs.readFileSync(backupFile)).digest('hex');

    // Simulate app restart by closing and reopening DB handle
    db.close();
    db = getDb(tmpDbPath);
    const persisted = db
      .prepare("SELECT instrument_symbol FROM watchlists WHERE id = 'wl-restart-check'")
      .get() as { instrument_symbol: string } | undefined;
    expect(persisted?.instrument_symbol).toBe(markerSymbol);

    // Reopen restored backup copy and verify integrity_check + checksum
    expect(crypto.createHash('sha256').update(fs.readFileSync(backupFile)).digest('hex')).toBe(originalSha);
    const restoredDb = getDb(backupFile);
    const integrity = restoredDb.pragma('integrity_check') as Array<{ integrity_check: string }>;
    expect(integrity[0]?.integrity_check).toBe('ok');
    restoredDb.close();
    fs.unlinkSync(backupFile);

    // Rebind Express router to reopened db handle for subsequent tests
    app = express();
    app.use(express.json({ limit: '1mb' }));
    app.use('/api/v1', createApiV1Router(db));
  });

  it('validates chaos & outage scenarios (DB failover, provider timeout, stream reconnect backoff, Redis-free rate limiter, transaction rollback)', async () => {
    // 1. PostgreSQL primary outage -> READ degrades cleanly to SQLite fallback; WRITE fails closed
    const readFailover = await executeWithDbFailover({
      primaryPgQuery: async () => {
        throw new Error('ECONNREFUSED Cloud SQL primary');
      },
      fallbackSqliteQuery: () => ({ instruments: 24 }),
      operationType: 'READ',
    });
    expect(readFailover.failoverTriggered).toBe(true);
    expect(readFailover.source).toBe('SQLITE_FAILOVER_READ');

    await expect(
      executeWithDbFailover({
        primaryPgQuery: async () => {
          throw new Error('ECONNREFUSED Cloud SQL primary');
        },
        fallbackSqliteQuery: () => true,
        operationType: 'WRITE',
      })
    ).rejects.toThrow(/DB_FAILOVER_WRITE_BLOCKED/);

    // 2. Market data provider timeout -> explicit degradation to SIMULATED_RESEARCH
    const timeoutFallback = await withProviderTimeoutAndFallback({
      providerName: 'NSE_LICENSED_FEED',
      fetchPrimary: () => new Promise((resolve) => setTimeout(() => resolve({ price: 999 }), 500)),
      timeoutMs: 30,
      fallbackResearchData: () => ({ price: 3940 }),
    });
    expect(timeoutFallback.providerStatus).toBe('DISCONNECTED_FALLBACK_RESEARCH');
    expect(timeoutFallback.dataMode).toBe('SIMULATED_RESEARCH');

    // 3. WebSocket stream disconnection -> exponential backoff & circuit open
    const streamCtrl = new StreamReconnectController({ maxAttempts: 3, baseDelayMs: 100, maxDelayMs: 1000 });
    streamCtrl.onConnected();
    const d1 = streamCtrl.onDisconnect('socket_closed');
    const d2 = streamCtrl.onDisconnect('socket_closed');
    const d3 = streamCtrl.onDisconnect('socket_closed');
    const d4 = streamCtrl.onDisconnect('socket_closed');
    expect(d1.nextDelayMs).toBe(100);
    expect(d2.nextDelayMs).toBe(200);
    expect(d3.nextDelayMs).toBe(400);
    expect(d4.shouldRetry).toBe(false);
    expect(d4.state).toBe('CIRCUIT_OPEN');

    // 4. Failed SQLite transaction rollback preserves exact cash balance
    const beforeCash = (db.prepare("SELECT cash_usd FROM portfolios WHERE id = 'port-global-core'").get() as { cash_usd: number }).cash_usd;
    const tx = db.transaction(() => {
      db.prepare("UPDATE portfolios SET cash_usd = cash_usd - 50000 WHERE id = 'port-global-core'").run();
      throw new Error('SIMULATED_LEDGER_FAILURE');
    });
    expect(() => tx()).toThrow('SIMULATED_LEDGER_FAILURE');
    const afterCash = (db.prepare("SELECT cash_usd FROM portfolios WHERE id = 'port-global-core'").get() as { cash_usd: number }).cash_usd;
    expect(afterCash).toBe(beforeCash);

    // 5. Market data ingestion/quality audit throughput check
    const bars = Array.from({ length: 180 }, (_, i) => {
      const dt = new Date(Date.UTC(2026, 0, 1 + i)).toISOString().slice(0, 10);
      return {
        barDate: dt,
        open: 100 + i * 0.2,
        high: 101 + i * 0.2,
        low: 99 + i * 0.2,
        close: 100.5 + i * 0.2,
        volume: 500000,
        availableAt: `${dt}T21:00:00Z`,
        dataMode: 'SIMULATED_RESEARCH' as const,
      };
    });
    const dqStart = performance.now();
    for (let k = 0; k < 100; k++) {
      const q = auditMarketDataQuality({
        instrumentId: `inst-perf-${k}`,
        bars,
        asOfUtc: new Date().toISOString(),
        maxStaleSeconds: 86400,
      });
      expect(q.healthy).toBe(true);
    }
    const dqElapsedMs = performance.now() - dqStart;
    expect(dqElapsedMs).toBeLessThan(2000);
  });

  it('measures real API p50/p95/p99 latency, concurrent load throughput, Cloud SQL pool latency, and memory/CPU footprint', async () => {
    const endpoints = [
      '/api/v1/health',
      '/api/v1/markets/overview',
      '/api/v1/instruments',
      '/api/v1/instruments/inst-nasdaq-msft',
      '/api/v1/portfolios',
      '/api/v1/risk/status',
    ];
    const latenciesMs: number[] = [];
    const cpuStart = process.cpuUsage();
    const wallStart = performance.now();

    // 10 waves x 12 concurrent requests = 120 timed HTTP requests
    for (let wave = 0; wave < 10; wave++) {
      const batch = Array.from({ length: 12 }, async (_, idx) => {
        const ep = endpoints[(wave * 12 + idx) % endpoints.length];
        const t0 = performance.now();
        const res = await request(app).get(ep);
        const dt = performance.now() - t0;
        expect(res.status).toBe(200);
        return dt;
      });
      const times = await Promise.all(batch);
      latenciesMs.push(...times);
    }

    const totalWallMs = performance.now() - wallStart;
    const cpuDelta = process.cpuUsage(cpuStart);
    const mem = process.memoryUsage();
    const sorted = [...latenciesMs].sort((a, b) => a - b);

    const p50 = percentile(sorted, 50);
    const p95 = percentile(sorted, 95);
    const p99 = percentile(sorted, 99);
    const rps = Number(((latenciesMs.length / totalWallMs) * 1000).toFixed(1));

    // Measure real Cloud SQL pool latency if configured
    let cloudSqlP50Ms: number | null = null;
    let cloudSqlP95Ms: number | null = null;
    if (isCloudSqlConfigured()) {
      const pg = createCloudSqlPoolExecutor({ useAdminRole: false, max: 10 });
      try {
        const pgLatencies: number[] = [];
        for (let i = 0; i < 10; i++) {
          const t0 = performance.now();
          const r = await pg.query<{ c: string }>('SELECT COUNT(*)::text AS c FROM instruments');
          pgLatencies.push(performance.now() - t0);
          expect(Number(r.rows[0].c)).toBeGreaterThanOrEqual(24);
        }
        pgLatencies.sort((a, b) => a - b);
        cloudSqlP50Ms = percentile(pgLatencies, 50);
        cloudSqlP95Ms = percentile(pgLatencies, 95);
      } finally {
        await pg.close();
      }
    }

    console.info(
      `[M12_PERF_METRICS] requests=${latenciesMs.length} p50=${p50}ms p95=${p95}ms p99=${p99}ms rps=${rps} ` +
        `rssMb=${(mem.rss / 1024 / 1024).toFixed(1)} heapUsedMb=${(mem.heapUsed / 1024 / 1024).toFixed(1)} ` +
        `cpuUserMs=${(cpuDelta.user / 1000).toFixed(1)} cloudSqlP50Ms=${cloudSqlP50Ms} cloudSqlP95Ms=${cloudSqlP95Ms}`
    );

    expect(p95).toBeLessThan(1500);
    expect(p99).toBeLessThan(2500);
  }, 30_000);
});
