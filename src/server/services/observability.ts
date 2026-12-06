import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import Database from 'better-sqlite3';

interface RuntimeCounters {
  httpRequestsTotal: number;
  httpErrorsTotal: number;
  riskVetoesTotal: number;
  aiCallsTotal: number;
  aiErrorsTotal: number;
  startedAtUtc: string;
}

const counters: RuntimeCounters = {
  httpRequestsTotal: 0,
  httpErrorsTotal: 0,
  riskVetoesTotal: 0,
  aiCallsTotal: 0,
  aiErrorsTotal: 0,
  startedAtUtc: new Date().toISOString(),
};

export function incrementMetric(key: keyof Omit<RuntimeCounters, 'startedAtUtc'>): void {
  counters[key]++;
}

export function recordAiTelemetry(
  db: Database.Database,
  params: {
    agentId: string;
    modelVersion: string;
    latencyMs: number;
    promptTokens?: number;
    completionTokens?: number;
    estimatedCostUsd?: number;
    status: 'SUCCESS' | 'TIMEOUT' | 'PROVIDER_ERROR' | 'INJECTION_SANITIZED' | 'PERMISSION_DENIED';
    requestId: string;
  }
): void {
  counters.aiCallsTotal++;
  if (params.status !== 'SUCCESS' && params.status !== 'INJECTION_SANITIZED') {
    counters.aiErrorsTotal++;
  }
  db.prepare(`
    INSERT INTO ai_telemetry (
      id, agent_id, model_version, latency_ms, prompt_tokens, completion_tokens,
      estimated_cost_usd, status, request_id, created_at_utc
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    crypto.randomUUID(),
    params.agentId,
    params.modelVersion,
    Math.max(0, Math.round(params.latencyMs)),
    params.promptTokens ?? 0,
    params.completionTokens ?? 0,
    params.estimatedCostUsd ?? 0,
    params.status,
    params.requestId,
    new Date().toISOString()
  );
}

export function getObservabilitySnapshot(db: Database.Database) {
  const riskCounts = db
    .prepare('SELECT status, COUNT(*) as count FROM risk_decisions GROUP BY status')
    .all() as Array<{ status: string; count: number }>;

  const aiSummary = db
    .prepare(`
      SELECT
        COUNT(*) as total_calls,
        COALESCE(AVG(latency_ms), 0) as avg_latency_ms,
        COALESCE(SUM(estimated_cost_usd), 0) as total_cost_usd
      FROM ai_telemetry
    `)
    .get() as { total_calls: number; avg_latency_ms: number; total_cost_usd: number };

  const dqEvents = (db.prepare('SELECT COUNT(*) as c FROM data_quality_events').get() as { c: number }).c;
  const reconPending = (
    db
      .prepare("SELECT COUNT(*) as c FROM broker_reconciliation_queue WHERE state = 'TIMEOUT_RECONCILIATION_REQUIRED'")
      .get() as { c: number }
  ).c;

  const driftModels = (
    db.prepare("SELECT COUNT(*) as c FROM quant_models WHERE drift_status = 'DRIFT_ALERT'").get() as { c: number }
  ).c;

  const integrity = db.pragma('integrity_check') as Array<{ integrity_check: string }>;
  const mem = process.memoryUsage();
  const rssMb = Number((mem.rss / (1024 * 1024)).toFixed(2));
  const heapUsedMb = Number((mem.heapUsed / (1024 * 1024)).toFixed(2));
  const heapTotalMb = Number((mem.heapTotal / (1024 * 1024)).toFixed(2));
  const since24h = new Date(Date.now() - 24 * 3600 * 1000).toISOString();
  const ai24hCost = (
    db
      .prepare('SELECT COALESCE(SUM(estimated_cost_usd), 0) as c FROM ai_telemetry WHERE created_at_utc >= ?')
      .get(since24h) as { c: number }
  ).c;
  const dailyCostCapUsd = Number(process.env.AI_DAILY_COST_CAP_USD) > 0 ? Number(process.env.AI_DAILY_COST_CAP_USD) : 5.0;

  return {
    uptimeSeconds: Math.round((Date.now() - new Date(counters.startedAtUtc).getTime()) / 1000),
    startedAtUtc: counters.startedAtUtc,
    counters,
    databaseIntegrity: integrity[0]?.integrity_check ?? 'unknown',
    riskDecisionsByStatus: Object.fromEntries(riskCounts.map((r) => [r.status, r.count])),
    aiTelemetry: {
      totalCalls: aiSummary.total_calls,
      avgLatencyMs: Math.round(aiSummary.avg_latency_ms),
      totalEstimatedCostUsd: Number(aiSummary.total_cost_usd.toFixed(6)),
      spentLast24hUsd: Number(ai24hCost.toFixed(6)),
      dailyCostCapUsd,
      costBudgetExhausted: ai24hCost >= dailyCostCapUsd,
    },
    resources: {
      rssMb,
      heapUsedMb,
      heapTotalMb,
      nodeVersion: process.version,
    },
    alertThresholds: {
      memoryAlertActive: rssMb > 1024,
      reconciliationBacklogAlert: reconPending > 0,
      modelDriftAlertActive: driftModels > 0,
      aiCostBudgetAlert: ai24hCost >= dailyCostCapUsd * 0.85,
    },
    dataQualityEventsCount: dqEvents,
    pendingBrokerReconciliations: reconPending,
    modelsWithDriftAlert: driftModels,
  };
}

/**
 * Atomic online SQLite backup via VACUUM INTO + SHA-256 checksum + independent PRAGMA integrity_check verification.
 */
export function backupAndVerifySqlite(
  db: Database.Database,
  backupFilePath: string
): {
  backupPath: string;
  sizeBytes: number;
  sha256: string;
  integrityCheck: string;
  tableRowCounts: Record<string, number>;
} {
  const resolved = path.resolve(backupFilePath);
  fs.mkdirSync(path.dirname(resolved), { recursive: true });
  if (fs.existsSync(resolved)) fs.unlinkSync(resolved);

  // Escape single quotes strictly inside SQLite literal
  const escaped = resolved.replace(/'/g, "''");
  db.exec(`VACUUM INTO '${escaped}'`);

  const buffer = fs.readFileSync(resolved);
  const sha256 = crypto.createHash('sha256').update(buffer).digest('hex');

  // Independently open backup read-only and verify integrity + key ledger counts
  const verifyDb = new Database(resolved, { readonly: true });
  try {
    const check = verifyDb.pragma('integrity_check') as Array<{ integrity_check: string }>;
    const counts: Record<string, number> = {};
    for (const tbl of ['instruments', 'portfolios', 'holdings', 'risk_decisions', 'audit_logs']) {
      counts[tbl] = (verifyDb.prepare(`SELECT COUNT(*) as c FROM ${tbl}`).get() as { c: number }).c;
    }
    return {
      backupPath: resolved,
      sizeBytes: buffer.length,
      sha256,
      integrityCheck: check[0]?.integrity_check ?? 'failed',
      tableRowCounts: counts,
    };
  } finally {
    verifyDb.close();
  }
}
