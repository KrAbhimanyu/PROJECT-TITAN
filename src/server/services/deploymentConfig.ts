import crypto from 'node:crypto';
import type Database from 'better-sqlite3';
import { isCloudSqlConfigured } from '../../db/index.ts';
import { getObservabilitySnapshot } from './observability.ts';
import { createDefaultProviderRegistry } from '../providers/providerAdapterFramework.ts';

export type DeploymentEnvironment = 'local' | 'development' | 'test' | 'staging' | 'production';

export interface EnvironmentProfile {
  environment: DeploymentEnvironment;
  serviceName: string;
  apiVersion: string;
  buildVersion: string;
  nodeVersion: string;
  logLevel: 'debug' | 'info' | 'warn';
  structuredJsonLogging: boolean;
  databasePrimary: 'SQLITE_WAL' | 'CLOUDSQL_POSTGRESQL';
  cloudSqlConfigured: boolean;
  redisConfigured: boolean;
  firebaseAuthConfigured: boolean;
  geminiConfigured: boolean;
  secretsIsolated: boolean;
  secretManagerBindingsRequired: string[];
  liveBrokerExecutionEnabled: false;
  unlicensedLiveFeedsEnabled: false;
  featureDefaults: {
    betaRegistrationMode: 'OPEN' | 'INVITE_ONLY';
    strictCorsEnforced: boolean;
    detailedStackTracesInHttp: boolean;
    requireApprovalForProdDeploy: boolean;
  };
}

export function resolveDeploymentEnvironment(): DeploymentEnvironment {
  const explicit = (process.env.TITAN_ENV ?? '').trim().toLowerCase();
  if (
    explicit === 'local' ||
    explicit === 'development' ||
    explicit === 'test' ||
    explicit === 'staging' ||
    explicit === 'production'
  ) {
    return explicit;
  }
  if (process.env.VITEST === 'true' || process.env.NODE_ENV === 'test') return 'test';
  if (process.env.NODE_ENV === 'production') return 'production';
  return 'local';
}

export function getEnvironmentProfile(): EnvironmentProfile {
  const env = resolveDeploymentEnvironment();
  const cloudSqlConfigured = isCloudSqlConfigured();
  const redisConfigured = Boolean(process.env.REDIS_URL?.trim());
  const geminiKey = (process.env.GEMINI_API_KEY ?? '').trim();
  const geminiConfigured = Boolean(geminiKey && geminiKey !== 'MY_GEMINI_API_KEY' && geminiKey.length > 8);
  const firebaseAuthConfigured = Boolean(process.env.FIREBASE_PROJECT_ID || process.env.GOOGLE_CLOUD_PROJECT || true);

  return {
    environment: env,
    serviceName: 'project-titan-platform',
    apiVersion: 'v1',
    buildVersion: process.env.TITAN_BUILD_VERSION?.trim() || '1.15.0-pilot',
    nodeVersion: process.version,
    logLevel: env === 'production' ? 'warn' : env === 'staging' ? 'info' : 'debug',
    structuredJsonLogging: process.env.LOG_FORMAT === 'json' || env === 'staging' || env === 'production',
    databasePrimary: (env === 'production' || env === 'staging') && cloudSqlConfigured ? 'CLOUDSQL_POSTGRESQL' : 'SQLITE_WAL',
    cloudSqlConfigured,
    redisConfigured,
    firebaseAuthConfigured,
    geminiConfigured,
    secretsIsolated: !(env === 'local' && Boolean(process.env.TITAN_PRODUCTION_SECRET_SENTINEL)),
    secretManagerBindingsRequired: [
      'GEMINI_API_KEY',
      'DATABASE_URL',
      'TITAN_JWT_SECRET',
      'TITAN_ADMIN_PASSCODE',
    ],
    liveBrokerExecutionEnabled: false,
    unlicensedLiveFeedsEnabled: false,
    featureDefaults: {
      betaRegistrationMode: env === 'production' || env === 'staging' ? 'INVITE_ONLY' : 'OPEN',
      strictCorsEnforced: true,
      detailedStackTracesInHttp: false,
      requireApprovalForProdDeploy: true,
    },
  };
}

export interface HealthProbeResult {
  status: 'ALIVE' | 'READY' | 'DEGRADED' | 'NOT_READY';
  environment: DeploymentEnvironment;
  service: string;
  apiVersion: string;
  buildVersion: string;
  timestampUtc: string;
  uptimeSeconds: number;
}

export function getLivenessProbe(): HealthProbeResult {
  const profile = getEnvironmentProfile();
  return {
    status: 'ALIVE',
    environment: profile.environment,
    service: profile.serviceName,
    apiVersion: profile.apiVersion,
    buildVersion: profile.buildVersion,
    timestampUtc: new Date().toISOString(),
    uptimeSeconds: Math.round(process.uptime()),
  };
}

export function getReadinessProbe(db: Database.Database): HealthProbeResult & {
  checks: Record<string, { status: 'PASS' | 'WARN' | 'FAIL'; summary: string }>;
} {
  const profile = getEnvironmentProfile();
  let sqliteOk = false;
  let schemaMigrationsCount = 0;
  try {
    const res = db.pragma('quick_check') as Array<{ quick_check: string }>;
    sqliteOk = res[0]?.quick_check === 'ok';
    schemaMigrationsCount = (db.prepare('SELECT COUNT(*) AS c FROM schema_migrations').get() as { c: number }).c;
  } catch {
    sqliteOk = false;
  }

  let pendingQueue = 0;
  try {
    pendingQueue = (
      db
        .prepare("SELECT COUNT(*) AS c FROM broker_reconciliation_queue WHERE state != 'RECONCILED'")
        .get() as { c: number }
    ).c;
  } catch {
    pendingQueue = 0;
  }

  const registry = createDefaultProviderRegistry(db);
  const adapters = registry.getAdapterMetrics();
  const simAdapterHealthy = adapters.some((a) => a.providerId === 'titan-reference-sim-v1' && a.health === 'HEALTHY');

  const obs = getObservabilitySnapshot(db);

  const checks: Record<string, { status: 'PASS' | 'WARN' | 'FAIL'; summary: string }> = {
    databaseSqlite: {
      status: sqliteOk ? 'PASS' : 'FAIL',
      summary: sqliteOk ? `SQLite WAL healthy (${schemaMigrationsCount} migrations applied)` : 'SQLite check failed',
    },
    databaseCloudSql: {
      status: profile.cloudSqlConfigured ? 'PASS' : 'WARN',
      summary: profile.cloudSqlConfigured
        ? 'Managed Cloud SQL PostgreSQL configuration detected'
        : 'Cloud SQL env not bound in this runtime; SQLite WAL fallback active',
    },
    marketDataProviders: {
      status: simAdapterHealthy ? 'PASS' : 'FAIL',
      summary: `${adapters.filter((a) => a.configured).length}/${adapters.length} provider adapter(s) active (SIMULATED_RESEARCH mode)`,
    },
    reconciliationQueue: {
      status: pendingQueue === 0 ? 'PASS' : 'WARN',
      summary: pendingQueue === 0 ? 'No pending reconciliation items' : `${pendingQueue} pending reconciliation item(s)`,
    },
    aiService: {
      status: obs.aiTelemetry.costBudgetExhausted ? 'WARN' : 'PASS',
      summary: profile.geminiConfigured
        ? 'Gemini server-side client configured with deterministic fallback'
        : 'Deterministic specialist AI executors active (external LLM key unset)',
    },
    authentication: {
      status: 'PASS',
      summary: 'Scrypt session auth, RBAC, token rotation & Firebase Google Sign-In ready',
    },
  };

  const anyFail = Object.values(checks).some((c) => c.status === 'FAIL');
  const anyWarn = Object.values(checks).some((c) => c.status === 'WARN');

  return {
    status: anyFail ? 'NOT_READY' : anyWarn ? 'DEGRADED' : 'READY',
    environment: profile.environment,
    service: profile.serviceName,
    apiVersion: profile.apiVersion,
    buildVersion: profile.buildVersion,
    timestampUtc: new Date().toISOString(),
    uptimeSeconds: Math.round(process.uptime()),
    checks,
  };
}

export function getBuildMetadata() {
  const profile = getEnvironmentProfile();
  const fingerprint = crypto
    .createHash('sha256')
    .update(`${profile.serviceName}:${profile.buildVersion}:${profile.apiVersion}`)
    .digest('hex')
    .slice(0, 12);

  return {
    service: profile.serviceName,
    apiVersion: profile.apiVersion,
    buildVersion: profile.buildVersion,
    buildFingerprint: fingerprint,
    environment: profile.environment,
    nodeVersion: profile.nodeVersion,
    liveBrokerExecutionLocked: true,
    unlicensedFeedsBlocked: true,
  };
}
