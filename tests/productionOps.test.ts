import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import express from 'express';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { getDb } from '../src/server/db/database.ts';
import { createApiV1Router } from '../src/server/routes/apiV1.ts';
import {
  backupAndVerifySqlite,
  getObservabilitySnapshot,
  recordAiTelemetry,
} from '../src/server/services/observability.ts';
import {
  checkAiDailyCostBudget,
  executeWithDbFailover,
  StreamReconnectController,
  withProviderTimeoutAndFallback,
} from '../src/server/services/resilience.ts';

describe('Milestone 11 Task 7 — Production Operations, Resilience & Cost Controls', () => {
  it('verifies SQLite online backup, restore, and persistence across application restarts', () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'titan-ops-'));
    const primaryDbPath = path.join(tmpDir, 'titan-primary.db');
    const backupDbPath = path.join(tmpDir, 'titan-backup.db');

    try {
      // Boot 1: write durable financial goal & journal record
      const db1 = getDb(primaryDbPath);
      db1.prepare(`
        INSERT INTO financial_goals (id, user_id, title, target_amount, current_amount, monthly_contribution, currency, target_year, expected_return_pct, inflation_pct, created_at_utc)
        VALUES ('goal-restart-1', 'workspace-default', 'Restart Persistence Corpus', 500000, 50000, 2000, 'USD', 2038, 8.5, 3.0, ?)
      `).run(new Date().toISOString());

      // Take verified online backup before shutdown
      const backup = backupAndVerifySqlite(db1, backupDbPath);
      expect(backup.integrityCheck).toBe('ok');
      expect(backup.sha256).toHaveLength(64);
      db1.close();

      // Simulate restart: reopen primary DB from disk
      const db2 = getDb(primaryDbPath);
      const persisted = db2.prepare("SELECT title FROM financial_goals WHERE id = 'goal-restart-1'").get() as { title: string } | undefined;
      expect(persisted?.title).toBe('Restart Persistence Corpus');
      db2.close();

      // Simulate disaster recovery: delete primary and restore from verified backup
      fs.unlinkSync(primaryDbPath);
      if (fs.existsSync(`${primaryDbPath}-wal`)) fs.unlinkSync(`${primaryDbPath}-wal`);
      if (fs.existsSync(`${primaryDbPath}-shm`)) fs.unlinkSync(`${primaryDbPath}-shm`);
      fs.copyFileSync(backupDbPath, primaryDbPath);

      const dbRestored = getDb(primaryDbPath);
      const restored = dbRestored.prepare("SELECT title FROM financial_goals WHERE id = 'goal-restart-1'").get() as { title: string } | undefined;
      expect(restored?.title).toBe('Restart Persistence Corpus');
      dbRestored.close();
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('handles market data provider disconnection & timeout by failing safely to SIMULATED_RESEARCH (never fabricating live quotes)', async () => {
    const timedOut = await withProviderTimeoutAndFallback<{ price: number }>({
      providerName: 'NSE_MOCK_DISCONNECTED',
      timeoutMs: 30,
      fetchPrimary: () => new Promise<{ price: number }>((resolve) => setTimeout(() => resolve({ price: 999 }), 200)),
      fallbackResearchData: () => ({ price: 2890 }),
    });
    expect(timedOut.providerStatus).toBe('DISCONNECTED_FALLBACK_RESEARCH');
    expect(timedOut.dataMode).toBe('SIMULATED_RESEARCH');
    expect(timedOut.degradationReason).toMatch(/timed out/i);
    expect(timedOut.data.price).toBe(2890);
  });

  it('enforces exponential-backoff WebSocket/stream reconnection and trips CIRCUIT_OPEN after maxAttempts', () => {
    const ctrl = new StreamReconnectController({ maxAttempts: 4, baseDelayMs: 250, maxDelayMs: 2000 });
    ctrl.onConnected();
    expect(ctrl.getStatus().state).toBe('CONNECTED');

    const d1 = ctrl.onDisconnect('TCP reset');
    const d2 = ctrl.onDisconnect('TCP reset');
    const d3 = ctrl.onDisconnect('TCP reset');
    const d4 = ctrl.onDisconnect('TCP reset');
    const d5 = ctrl.onDisconnect('TCP reset');

    expect([d1.nextDelayMs, d2.nextDelayMs, d3.nextDelayMs, d4.nextDelayMs]).toEqual([250, 500, 1000, 2000]);
    expect(d5.shouldRetry).toBe(false);
    expect(d5.state).toBe('CIRCUIT_OPEN');

    ctrl.onConnected();
    expect(ctrl.getStatus().attempts).toBe(0);
    expect(ctrl.getStatus().state).toBe('CONNECTED');
  });

  it('executes safe read-only DB failover on PostgreSQL outage while blocking writes fail-closed to prevent split-brain', async () => {
    const readRes = await executeWithDbFailover({
      operationType: 'READ',
      primaryPgQuery: async () => {
        throw new Error('ECONNREFUSED Cloud SQL unreachable');
      },
      fallbackSqliteQuery: () => [{ symbol: 'MSFT' }],
    });
    expect(readRes.source).toBe('SQLITE_FAILOVER_READ');
    expect(readRes.failoverTriggered).toBe(true);
    expect(readRes.data).toEqual([{ symbol: 'MSFT' }]);

    await expect(
      executeWithDbFailover({
        operationType: 'WRITE',
        primaryPgQuery: async () => {
          throw new Error('ECONNREFUSED Cloud SQL unreachable');
        },
        fallbackSqliteQuery: () => true,
      })
    ).rejects.toThrow(/DB_FAILOVER_WRITE_BLOCKED/);
  });

  it('enforces AI daily cost budget circuit breaker (HTTP 429 AI_COST_BUDGET_EXCEEDED) and exposes resource metrics & alert thresholds', async () => {
    const db = getDb(':memory:');
    try {
      const app = express();
      app.use(express.json());
      app.use('/api/v1', createApiV1Router(db));

      // Before exceeding cap, budget is open
      expect(checkAiDailyCostBudget(db, 1.0).allowed).toBe(true);

      // Record simulated $6.00 AI spend in last 24h (above default $5.00 cap)
      recordAiTelemetry(db, {
        agentId: 'agent-17',
        modelVersion: 'gemini-4-hydrogen',
        latencyMs: 1200,
        promptTokens: 50000,
        completionTokens: 20000,
        estimatedCostUsd: 6.0,
        status: 'SUCCESS',
        requestId: 'req-cost-test',
      });

      const budget = checkAiDailyCostBudget(db);
      expect(budget.allowed).toBe(false);

      const blocked = await request(app).post('/api/v1/ai/research').send({
        instrumentId: 'inst-nasdaq-msft',
      });
      expect(blocked.status).toBe(429);
      expect(blocked.body.error.code).toBe('AI_COST_BUDGET_EXCEEDED');

      // Verify /api/v1/metrics includes memory resources and active alert thresholds
      const metricsRes = await request(app).get('/api/v1/metrics');
      expect(metricsRes.status).toBe(200);
      expect(metricsRes.body.data.resources.rssMb).toBeGreaterThan(0);
      expect(metricsRes.body.data.resources.heapUsedMb).toBeGreaterThan(0);
      expect(metricsRes.body.data.aiTelemetry.costBudgetExhausted).toBe(true);
      expect(metricsRes.body.data.alertThresholds.aiCostBudgetAlert).toBe(true);

      const snap = getObservabilitySnapshot(db);
      expect(snap.databaseIntegrity).toBe('ok');
    } finally {
      db.close();
    }
  });

  it('enforces HTTP 429 RATE_LIMITED protection under burst traffic and protects audit log immutability', async () => {
    const db = getDb(':memory:');
    try {
      // Immutable SQLite audit log protection
      expect(() => db.prepare("DELETE FROM audit_logs").run()).toThrow(/AUDIT_LOG_IMMUTABLE/i);

      const app = express();
      app.use(express.json());
      app.use('/api/v1', createApiV1Router(db));

      // Send 302 fast requests to hit the 300 req/min rate limiter
      let got429 = false;
      for (let i = 0; i < 305; i++) {
        const res = await request(app).get('/api/v1/health');
        if (res.status === 429) {
          expect(res.body.error.code).toBe('RATE_LIMITED');
          got429 = true;
          break;
        }
      }
      expect(got429).toBe(true);
    } finally {
      db.close();
    }
  });
});
