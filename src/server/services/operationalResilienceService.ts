import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import Database from 'better-sqlite3';
import { writeAuditLog, type AuthUser } from './auth.ts';

export interface DrDrillRunRecord {
  id: string;
  drillType: 'SQLITE_BACKUP_RESTORE' | 'CLOUDSQL_READINESS' | 'ROLLBACK_SIMULATION';
  backupFile: string;
  backupSha256: string;
  integrityVerified: boolean;
  restoredTableCount: number;
  restoredRowParity: boolean;
  observedRtoSeconds: number;
  targetRtoSeconds: number;
  observedRpoSeconds: number;
  targetRpoSeconds: number;
  passed: boolean;
  operatorEmail: string;
  notes: string;
  executedAtUtc: string;
}

export async function executeLiveBackupRestoreDrill(
  db: Database.Database,
  params: { actor: AuthUser; requestId: string }
): Promise<DrDrillRunRecord> {
  const startedAt = Date.now();
  const id = `dr-${crypto.randomUUID().slice(0, 8)}`;
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const backupDir = path.resolve(process.cwd(), 'data', 'backups');
  fs.mkdirSync(backupDir, { recursive: true });

  const backupPath = path.join(backupDir, `titan-live-drill-${stamp}.sqlite`);
  const restorePath = path.join(os.tmpdir(), `titan-restore-verify-${stamp}.sqlite`);

  const srcTables = Number(
    (db.prepare("SELECT COUNT(*) AS c FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'").get() as { c: number }).c
  );
  const srcPortfolios = Number((db.prepare('SELECT COUNT(*) AS c FROM portfolios').get() as { c: number }).c);
  const srcInstruments = Number((db.prepare('SELECT COUNT(*) AS c FROM instruments').get() as { c: number }).c);

  await db.backup(backupPath);
  const backupSha256 = crypto.createHash('sha256').update(fs.readFileSync(backupPath)).digest('hex');

  fs.copyFileSync(backupPath, restorePath);
  let integrityVerified = false;
  let restoredTableCount = 0;
  let restoredRowParity = false;

  const restored = new Database(restorePath, { readonly: true });
  try {
    const check = restored.pragma('integrity_check') as Array<{ integrity_check: string }>;
    integrityVerified = check[0]?.integrity_check === 'ok';
    restoredTableCount = Number(
      (restored.prepare("SELECT COUNT(*) AS c FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'").get() as { c: number }).c
    );
    const rPortfolios = Number((restored.prepare('SELECT COUNT(*) AS c FROM portfolios').get() as { c: number }).c);
    const rInstruments = Number((restored.prepare('SELECT COUNT(*) AS c FROM instruments').get() as { c: number }).c);
    restoredRowParity =
      restoredTableCount === srcTables && rPortfolios === srcPortfolios && rInstruments === srcInstruments;
  } finally {
    restored.close();
    fs.rmSync(restorePath, { force: true });
  }

  const observedRtoSeconds = Number(((Date.now() - startedAt) / 1000).toFixed(3));
  const observedRpoSeconds = 0; // Online WAL snapshot taken synchronously at drill instant
  const passed = integrityVerified && restoredRowParity;
  const executedAtUtc = new Date().toISOString();
  const relBackup = path.relative(process.cwd(), backupPath);
  const notes = passed
    ? `Live SQLite online backup + SHA-256 + isolated restore verified (${restoredTableCount} tables, parity OK). Cloud SQL PITR remains target until executed on GCP.`
    : 'Restore parity or PRAGMA integrity_check failed.';

  db.prepare(`
    INSERT INTO dr_drill_runs (
      id, drill_type, backup_file, backup_sha256, integrity_verified, restored_table_count,
      restored_row_parity, observed_rto_seconds, target_rto_seconds, observed_rpo_seconds,
      target_rpo_seconds, passed, operator_email, notes, executed_at_utc
    ) VALUES (?, 'SQLITE_BACKUP_RESTORE', ?, ?, ?, ?, ?, ?, 3600, ?, 300, ?, ?, ?, ?)
  `).run(
    id,
    relBackup,
    backupSha256,
    integrityVerified ? 1 : 0,
    restoredTableCount,
    restoredRowParity ? 1 : 0,
    observedRtoSeconds,
    observedRpoSeconds,
    passed ? 1 : 0,
    params.actor.email,
    notes,
    executedAtUtc
  );

  writeAuditLog(db, {
    eventType: passed ? 'DR_RESTORE_DRILL_PASSED' : 'DR_RESTORE_DRILL_FAILED',
    actorId: params.actor.id,
    actorRole: params.actor.role,
    entityType: 'DR_DRILL_RUN',
    entityId: id,
    payload: { observedRtoSeconds, restoredTableCount, backupSha256: backupSha256.slice(0, 16) },
    requestId: params.requestId,
  });

  return {
    id,
    drillType: 'SQLITE_BACKUP_RESTORE',
    backupFile: relBackup,
    backupSha256,
    integrityVerified,
    restoredTableCount,
    restoredRowParity,
    observedRtoSeconds,
    targetRtoSeconds: 3600,
    observedRpoSeconds,
    targetRpoSeconds: 300,
    passed,
    operatorEmail: params.actor.email,
    notes,
    executedAtUtc,
  };
}

export function listDrDrillRuns(db: Database.Database, limit = 15): DrDrillRunRecord[] {
  const rows = db
    .prepare('SELECT * FROM dr_drill_runs ORDER BY executed_at_utc DESC LIMIT ?')
    .all(Math.min(limit, 50)) as Array<Record<string, unknown>>;

  return rows.map((r) => ({
    id: String(r.id),
    drillType: String(r.drill_type) as DrDrillRunRecord['drillType'],
    backupFile: String(r.backup_file),
    backupSha256: String(r.backup_sha256),
    integrityVerified: Boolean(r.integrity_verified),
    restoredTableCount: Number(r.restored_table_count),
    restoredRowParity: Boolean(r.restored_row_parity),
    observedRtoSeconds: Number(r.observed_rto_seconds),
    targetRtoSeconds: Number(r.target_rto_seconds),
    observedRpoSeconds: Number(r.observed_rpo_seconds),
    targetRpoSeconds: Number(r.target_rpo_seconds),
    passed: Boolean(r.passed),
    operatorEmail: String(r.operator_email),
    notes: String(r.notes ?? ''),
    executedAtUtc: String(r.executed_at_utc),
  }));
}

export function getOperationalResilienceCatalog(db: Database.Database) {
  return {
    recoveryObjectives: {
      targetRpoMinutes: 5,
      targetRtoMinutes: 60,
      statusNote:
        'RPO 5m / RTO 60m are proposed targets. Local SQLite restore drill is verified below; Cloud SQL PITR restore must be drilled on GCP staging.',
    },
    architectureDiscipline: 'MODULAR_MONOLITH_NO_UNNECESSARY_KAFKA_OR_K8S',
    incidentSeverityLevels: [
      { level: 'SEV-1', description: 'Security breach, data corruption, Risk Guardian failure, or full service outage', responseSlaMinutes: 15, owner: 'Incident Commander + Security Lead' },
      { level: 'SEV-2', description: 'Elevated 5xx (>1%), database degradation, or provider/AI outage affecting research', responseSlaMinutes: 30, owner: 'Backend / SRE On-Call' },
      { level: 'SEV-3', description: 'Non-critical feature error, single provider rate limit, or AI cost cap warning', responseSlaMinutes: 240, owner: 'Platform Engineering' },
      { level: 'SEV-4', description: 'UI defect, documentation discrepancy, or cosmetic beta feedback', responseSlaMinutes: 1440, owner: 'Product Engineering' },
    ],
    runbooks: [
      { id: 'rb-01', scenario: 'Database Backups (SQLite WAL)', severity: 'SEV-3', command: 'node deploy/dr-restore-drill.mjs', owner: 'SRE Lead' },
      { id: 'rb-02', scenario: 'Backup Integrity Verification', severity: 'SEV-2', command: 'node deploy/verify-migrations.mjs', owner: 'Database Lead' },
      { id: 'rb-03', scenario: 'Isolated Restore Drill', severity: 'SEV-2', command: 'POST /api/v1/admin/ops/dr-drill', owner: 'SRE Lead' },
      { id: 'rb-04', scenario: 'Cloud SQL PITR Recovery', severity: 'SEV-1', command: 'gcloud sql instances clone <SRC> <RESTORE> --point-in-time=<RFC3339>', owner: 'Database Lead' },
      { id: 'rb-05', scenario: 'Cloud Run Application Rollback', severity: 'SEV-1', command: './deploy/rollback-cloudrun.sh <SVC> <PROJECT> asia-southeast1 <REV> <URL>', owner: 'Release Manager' },
      { id: 'rb-06', scenario: 'Market-Data Provider Outage', severity: 'SEV-2', command: 'Fail-closed to UNAVAILABLE/STALE banner; suspend affected pilot views', owner: 'Data Engineering' },
      { id: 'rb-07', scenario: 'AI Provider (Gemini) Outage', severity: 'SEV-2', command: 'Automatic fallback to deterministic specialist executors; alert SRE', owner: 'AI Systems Lead' },
      { id: 'rb-08', scenario: 'Redis / Cache Queue Outage', severity: 'SEV-3', command: 'Degrade gracefully to single-node memory/SQLite state', owner: 'Backend Lead' },
      { id: 'rb-09', scenario: 'WebSocket Disconnection Storm', severity: 'SEV-3', command: 'Client exponential backoff + REST polling fallback', owner: 'Frontend Lead' },
      { id: 'rb-10', scenario: 'Broker Timeout Reconciliation', severity: 'SEV-2', command: 'Inspect broker_reconciliation_queue; LIVE_BROKER remains hard-locked', owner: 'Risk & Execution Lead' },
      { id: 'rb-11', scenario: 'Emergency Credential Rotation', severity: 'SEV-1', command: 'Rotate Secret Manager latest version + deploy new Cloud Run revision + revoke sessions', owner: 'Security Lead' },
      { id: 'rb-12', scenario: 'Security Incident & Pilot Stop', severity: 'SEV-1', command: 'POST /api/v1/admin/pilot/incident-stop + engage Risk Guardian kill switch', owner: 'Incident Commander' },
      { id: 'rb-13', scenario: 'Data Corruption Detection', severity: 'SEV-1', command: 'Halt writes, verify PRAGMA integrity_check, restore last SHA-256 verified snapshot', owner: 'Database Lead' },
      { id: 'rb-14', scenario: 'Unexpected AI / Cloud Cost Spike', severity: 'SEV-2', command: 'Lower AI_DAILY_COST_CAP_USD, throttle Cloud Run maxScale, inspect usage_metering_ledger', owner: 'FinOps / SRE Lead' },
    ],
    recentDrills: listDrDrillRuns(db, 10),
  };
}
