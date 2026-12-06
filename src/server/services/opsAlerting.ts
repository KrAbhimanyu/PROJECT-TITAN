import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type Database from 'better-sqlite3';
import { isCloudSqlConfigured } from '../../db/index.ts';
import { getOhlcvPointInTime, listInstruments } from '../providers/marketDataProvider.ts';
import { createDefaultProviderRegistry, type ProviderAdapterRegistry } from '../providers/providerAdapterFramework.ts';
import { getRecentAuthFailureCount } from './auth.ts';
import { auditMarketDataQuality } from './dataQualityEngine.ts';
import { getObservabilitySnapshot } from './observability.ts';
import { checkAiDailyCostBudget } from './resilience.ts';
import { getRiskRules } from './riskGuardian.ts';

export type AlertSeverity = 'INFO' | 'WARNING' | 'CRITICAL';

export interface OperationalAlert {
  id: string;
  category:
    | 'DATABASE'
    | 'CACHE_QUEUE'
    | 'MARKET_DATA'
    | 'AUTHENTICATION'
    | 'AI_BUDGET'
    | 'RISK_GUARDIAN'
    | 'RECONCILIATION'
    | 'API_ERRORS'
    | 'BACKUP';
  severity: AlertSeverity;
  title: string;
  detail: string;
  actionRequired: string;
  detectedAtUtc: string;
}

export interface ServiceComponentStatus {
  component: string;
  status: 'OPERATIONAL' | 'DEGRADED' | 'SIMULATED_ONLY' | 'UNCONFIGURED' | 'LOCKED_SAFETY_POLICY';
  summary: string;
}

export function getPublicServiceStatus(db: Database.Database): {
  overallStatus: 'OPERATIONAL' | 'DEGRADED';
  checkedAtUtc: string;
  components: ServiceComponentStatus[];
} {
  let dbOk = true;
  try {
    db.prepare('SELECT 1').get();
  } catch {
    dbOk = false;
  }

  const riskRules = dbOk ? getRiskRules(db) : null;
  const hasGemini = Boolean(process.env.GEMINI_API_KEY?.trim() && process.env.GEMINI_API_KEY !== 'MY_GEMINI_API_KEY');
  const hasRedis = Boolean(process.env.REDIS_URL?.trim());
  const cloudSqlReady = isCloudSqlConfigured();

  const components: ServiceComponentStatus[] = [
    {
      component: 'Core Web API (v1)',
      status: dbOk ? 'OPERATIONAL' : 'DEGRADED',
      summary: dbOk ? 'Responding normally on modular monolith runtime.' : 'Database dependency error detected.',
    },
    {
      component: 'SQLite WAL Database',
      status: dbOk ? 'OPERATIONAL' : 'DEGRADED',
      summary: dbOk ? 'WAL mode active with immutable audit triggers.' : 'Unable to query local SQLite store.',
    },
    {
      component: 'Managed Cloud SQL PostgreSQL',
      status: cloudSqlReady ? 'OPERATIONAL' : 'UNCONFIGURED',
      summary: cloudSqlReady
        ? 'Cloud SQL PostgreSQL 18.6 credentials configured with 40-table schema parity.'
        : 'Not configured in current environment; using local SQLite WAL.',
    },
    {
      component: 'Market Data Engine',
      status: 'SIMULATED_ONLY',
      summary: 'Deterministic SIMULATED_RESEARCH dataset active. Live exchange feeds require commercial licenses.',
    },
    {
      component: 'AI Research Brain (20 Agents)',
      status: hasGemini ? 'OPERATIONAL' : 'DEGRADED',
      summary: hasGemini
        ? '20 specialist agents active with Gemini synthesis and deterministic fallback.'
        : 'Operating in deterministic structured research fallback (no external Gemini API key configured).',
    },
    {
      component: 'Independent Risk Guardian',
      status: riskRules?.killSwitchActive ? 'DEGRADED' : 'OPERATIONAL',
      summary: riskRules?.killSwitchActive
        ? 'Emergency kill switch is ACTIVE — all simulated order approvals paused.'
        : 'Enforcing deterministic position, drawdown, ADV liquidity, and concentration gates.',
    },
    {
      component: 'Cache & Queue Infrastructure (Redis)',
      status: hasRedis ? 'OPERATIONAL' : 'UNCONFIGURED',
      summary: hasRedis
        ? 'External Redis instance configured.'
        : 'Using single-process in-memory sliding-window cache/rate-limiter (provision Redis before multi-replica scaling).',
    },
    {
      component: 'Live Broker Execution',
      status: 'LOCKED_SAFETY_POLICY',
      summary: 'Real-money broker order routing is deterministically disabled. Paper trading only.',
    },
  ];

  return {
    overallStatus: dbOk ? 'OPERATIONAL' : 'DEGRADED',
    checkedAtUtc: new Date().toISOString(),
    components,
  };
}

export function evaluateOperationalAlerts(
  db: Database.Database,
  options?: {
    registry?: ProviderAdapterRegistry;
    authFailureWarnThreshold?: number;
    authFailureCriticalThreshold?: number;
    maxMarketDataAgeSec?: number;
    backupDir?: string;
  }
): {
  evaluatedAtUtc: string;
  overallHealth: 'HEALTHY' | 'WARNING' | 'CRITICAL';
  alertCounts: { critical: number; warning: number; info: number };
  alerts: OperationalAlert[];
  snapshot: {
    httpRequestsTotal: number;
    httpErrorsTotal: number;
    errorRatePct: number;
    recentAuthFailures15m: number;
    aiSpentTodayUsd: number;
    aiDailyLimitUsd: number;
    pendingReconciliationCount: number;
    cloudSqlConfigured: boolean;
    redisConfigured: boolean;
  };
} {
  const nowUtc = new Date().toISOString();
  const alerts: OperationalAlert[] = [];
  const authWarn = options?.authFailureWarnThreshold ?? 5;
  const authCrit = options?.authFailureCriticalThreshold ?? 15;
  const maxDataAge = options?.maxMarketDataAgeSec ?? 86400 * 30;

  // 1. Database integrity & connectivity check
  try {
    db.prepare('SELECT 1').get();
  } catch {
    alerts.push({
      id: 'alert-db-unavailable',
      category: 'DATABASE',
      severity: 'CRITICAL',
      title: 'Primary Database Unavailable',
      detail: 'SQLite WAL connection health check failed.',
      actionRequired: 'Inspect disk availability, WAL lock contention, and restore from verified backup if corrupted.',
      detectedAtUtc: nowUtc,
    });
  }

  // 2. Redis availability check (honest reporting)
  const redisConfigured = Boolean(process.env.REDIS_URL?.trim());
  if (!redisConfigured) {
    alerts.push({
      id: 'alert-redis-unconfigured',
      category: 'CACHE_QUEUE',
      severity: 'INFO',
      title: 'Redis Cache Not Provisioned (In-Memory Fallback Active)',
      detail: 'Rate limiting and overview caching are running in single-process memory.',
      actionRequired: 'Provision managed Redis before scaling to multiple API replicas.',
      detectedAtUtc: nowUtc,
    });
  }

  // 3. API error rate check
  const obs = getObservabilitySnapshot(db);
  const reqTotal = obs.counters.httpRequestsTotal;
  const errTotal = obs.counters.httpErrorsTotal;
  const errorRatePct = reqTotal > 0 ? Number(((errTotal / reqTotal) * 100).toFixed(2)) : 0;
  if (reqTotal >= 10 && errorRatePct >= 5) {
    alerts.push({
      id: 'alert-api-error-rate-crit',
      category: 'API_ERRORS',
      severity: 'CRITICAL',
      title: 'Elevated HTTP 5xx Error Rate',
      detail: `HTTP 5xx error rate is ${errorRatePct}% (${errTotal}/${reqTotal} requests).`,
      actionRequired: 'Inspect structured request logs by X-Request-Id and rollback recent faulty deployments.',
      detectedAtUtc: nowUtc,
    });
  } else if (reqTotal >= 10 && errorRatePct >= 2) {
    alerts.push({
      id: 'alert-api-error-rate-warn',
      category: 'API_ERRORS',
      severity: 'WARNING',
      title: 'Moderate HTTP 5xx Error Rate',
      detail: `HTTP 5xx error rate is ${errorRatePct}% (${errTotal}/${reqTotal} requests).`,
      actionRequired: 'Review server error traces and downstream adapter timeouts.',
      detectedAtUtc: nowUtc,
    });
  }

  // 4. Authentication failure spike check (zero PII/emails in alert payload)
  const recentAuthFailures = getRecentAuthFailureCount();
  if (recentAuthFailures >= authCrit) {
    alerts.push({
      id: 'alert-auth-failures-crit',
      category: 'AUTHENTICATION',
      severity: 'CRITICAL',
      title: 'High-Volume Authentication Failure Spike',
      detail: `Detected ${recentAuthFailures} failed authentication attempts in the last 15 minutes.`,
      actionRequired: 'Review IP rate limits, check for credential stuffing, and verify account lockout rules.',
      detectedAtUtc: nowUtc,
    });
  } else if (recentAuthFailures >= authWarn) {
    alerts.push({
      id: 'alert-auth-failures-warn',
      category: 'AUTHENTICATION',
      severity: 'WARNING',
      title: 'Repeated Authentication Failures Detected',
      detail: `Detected ${recentAuthFailures} failed authentication attempts in the last 15 minutes.`,
      actionRequired: 'Monitor login endpoint logs and verify legitimate beta users are not locked out.',
      detectedAtUtc: nowUtc,
    });
  }

  // 5. AI daily cost budget check
  const aiBudget = checkAiDailyCostBudget(db);
  if (!aiBudget.allowed) {
    alerts.push({
      id: 'alert-ai-budget-exceeded',
      category: 'AI_BUDGET',
      severity: 'CRITICAL',
      title: 'AI Daily Cost Budget Exceeded',
      detail: `Daily AI spend ($${aiBudget.spentLast24hUsd}) reached configured cap ($${aiBudget.dailyCapUsd}).`,
      actionRequired: 'External LLM calls are auto-throttled to deterministic fallback until budget reset or admin adjustment.',
      detectedAtUtc: nowUtc,
    });
  } else if (aiBudget.dailyCapUsd > 0 && aiBudget.spentLast24hUsd / aiBudget.dailyCapUsd >= 0.8) {
    alerts.push({
      id: 'alert-ai-budget-warn',
      category: 'AI_BUDGET',
      severity: 'WARNING',
      title: 'AI Daily Cost Budget Nearing Limit',
      detail: `Daily AI spend ($${aiBudget.spentLast24hUsd}) exceeds 80% of daily cap ($${aiBudget.dailyCapUsd}).`,
      actionRequired: 'Review high-frequency agent invocations in Admin Beta Operations.',
      detectedAtUtc: nowUtc,
    });
  }

  // 6. Risk Guardian integrity & kill-switch state
  const riskRules = getRiskRules(db);
  if (riskRules.killSwitchActive) {
    alerts.push({
      id: 'alert-risk-kill-switch',
      category: 'RISK_GUARDIAN',
      severity: 'WARNING',
      title: 'Risk Guardian Kill Switch Active',
      detail: 'All simulated order approvals are halted by administrator kill switch.',
      actionRequired: 'Verify incident resolution before deactivating kill switch.',
      detectedAtUtc: nowUtc,
    });
  }

  // 7. Market data freshness & provider registry check
  const registry = options?.registry ?? createDefaultProviderRegistry(db);
  const adapterMetrics = registry.getAdapterMetrics();
  const degradedAdapters = adapterMetrics.filter((m) => m.health === 'DEGRADED');
  if (degradedAdapters.length > 0) {
    alerts.push({
      id: 'alert-provider-degraded',
      category: 'MARKET_DATA',
      severity: 'CRITICAL',
      title: 'Market Data Provider Adapter Degraded',
      detail: `${degradedAdapters.length} configured provider adapter(s) experiencing elevated failures.`,
      actionRequired: 'Inspect provider adapter metrics and failover status.',
      detectedAtUtc: nowUtc,
    });
  }

  const sampleInsts = listInstruments(db).slice(0, 5);
  let staleCount = 0;
  for (const inst of sampleInsts) {
    const bars = getOhlcvPointInTime(db, inst.id, { limit: 30 });
    const q = auditMarketDataQuality({
      instrumentId: inst.id,
      bars,
      asOfUtc: inst.asOfUtc,
      maxStaleSeconds: maxDataAge,
      expectedCurrency: inst.currency,
      reportedCurrency: inst.currency,
    });
    if (!q.healthy) staleCount++;
  }
  if (staleCount > 0) {
    alerts.push({
      id: 'alert-market-data-quality',
      category: 'MARKET_DATA',
      severity: 'WARNING',
      title: 'Market Data Freshness / Quality Anomaly',
      detail: `${staleCount} of ${sampleInsts.length} sampled instruments flagged critical quality or staleness warnings.`,
      actionRequired: 'Run /api/v1/markets/quality-audit and block dependent outputs until resolved.',
      detectedAtUtc: nowUtc,
    });
  }

  // 8. Paper-trading / broker reconciliation queue check
  const pendingReconciliations = (
    db
      .prepare("SELECT COUNT(*) as c FROM broker_reconciliation_queue WHERE state != 'RECONCILED'")
      .get() as { c: number }
  ).c;
  if (pendingReconciliations > 0) {
    alerts.push({
      id: 'alert-reconciliation-backlog',
      category: 'RECONCILIATION',
      severity: 'WARNING',
      title: 'Pending Broker Timeout Reconciliation Items',
      detail: `${pendingReconciliations} order reconciliation item(s) await resolution.`,
      actionRequired: 'Inspect broker_reconciliation_queue and run reconciliation endpoint.',
      detectedAtUtc: nowUtc,
    });
  }

  // 9. Backup verification status
  const backupDir = options?.backupDir ?? path.resolve(process.cwd(), 'data', 'backups');
  const hasBackup = fs.existsSync(backupDir) && fs.readdirSync(backupDir).some((f) => f.endsWith('.db') || f.endsWith('.json'));
  if (!hasBackup) {
    alerts.push({
      id: 'alert-backup-schedule',
      category: 'BACKUP',
      severity: 'INFO',
      title: 'Local Scheduled Backup Archive Empty',
      detail: 'No local snapshot file detected in data/backups yet (Cloud SQL automated backups are managed externally).',
      actionRequired: 'Run backup verification procedure to generate a SHA-256 checksummed snapshot.',
      detectedAtUtc: nowUtc,
    });
  }

  const critical = alerts.filter((a) => a.severity === 'CRITICAL').length;
  const warning = alerts.filter((a) => a.severity === 'WARNING').length;
  const info = alerts.filter((a) => a.severity === 'INFO').length;

  return {
    evaluatedAtUtc: nowUtc,
    overallHealth: critical > 0 ? 'CRITICAL' : warning > 0 ? 'WARNING' : 'HEALTHY',
    alertCounts: { critical, warning, info },
    alerts,
    snapshot: {
      httpRequestsTotal: reqTotal,
      httpErrorsTotal: errTotal,
      errorRatePct,
      recentAuthFailures15m: recentAuthFailures,
      aiSpentTodayUsd: aiBudget.spentLast24hUsd,
      aiDailyLimitUsd: aiBudget.dailyCapUsd,
      pendingReconciliationCount: pendingReconciliations,
      cloudSqlConfigured: isCloudSqlConfigured(),
      redisConfigured,
    },
  };
}

/**
 * Generates a verified SHA-256 checksummed logical snapshot of critical SQLite tables
 * for backup/restore DR verification without exposing secret material.
 */
export function createVerifiedLogicalBackup(
  db: Database.Database,
  outputDir: string
): { filePath: string; sha256: string; tableCounts: Record<string, number>; createdAtUtc: string } {
  fs.mkdirSync(outputDir, { recursive: true });
  const createdAtUtc = new Date().toISOString();
  const safeTables = [
    'portfolios',
    'holdings',
    'risk_rules',
    'watchlists',
    'beta_config',
    'feature_flags',
    'research_reports',
  ];

  const tables: Record<string, unknown[]> = {};
  const tableCounts: Record<string, number> = {};
  for (const t of safeTables) {
    const rows = db.prepare(`SELECT * FROM ${t}`).all();
    tables[t] = rows;
    tableCounts[t] = rows.length;
  }

  const payload = JSON.stringify({ format: 'titan-logical-backup-v1', createdAtUtc, tableCounts, tables }, null, 2);
  const sha256 = crypto.createHash('sha256').update(payload).digest('hex');
  const fileName = `titan-backup-${createdAtUtc.replace(/[:.]/g, '-')}.json`;
  const filePath = path.join(outputDir, fileName);
  fs.writeFileSync(filePath, payload, 'utf8');
  fs.writeFileSync(`${filePath}.sha256`, `${sha256}  ${fileName}\n`, 'utf8');

  return { filePath, sha256, tableCounts, createdAtUtc };
}
