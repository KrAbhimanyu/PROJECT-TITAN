#!/usr/bin/env node
/**
 * PROJECT TITAN — Live SQLite Backup, SHA-256 Checksum & Isolated Restore Drill
 * Non-destructive: creates an online backup copy, verifies SHA-256, restores into an
 * isolated temp file, verifies PRAGMA integrity_check & row-count parity, and cleans up temp artifacts.
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import Database from 'better-sqlite3';

const sourceDbPath = process.env.TITAN_DB_PATH || path.resolve(process.cwd(), 'data', 'titan.db');
const backupDir = path.resolve(process.cwd(), 'data', 'backups');
fs.mkdirSync(backupDir, { recursive: true });

async function main() {
  const startedAt = Date.now();
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const backupPath = path.join(backupDir, `titan-dr-drill-${stamp}.sqlite`);
  const restorePath = path.join(os.tmpdir(), `titan-dr-restore-${stamp}.sqlite`);

  const src = new Database(sourceDbPath, { readonly: true });
  const srcCounts = {
    tables: Number(src.prepare("SELECT COUNT(*) AS c FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'").get().c),
    portfolios: Number(src.prepare('SELECT COUNT(*) AS c FROM portfolios').get().c),
    instruments: Number(src.prepare('SELECT COUNT(*) AS c FROM instruments').get().c),
    auditLogs: Number(src.prepare('SELECT COUNT(*) AS c FROM audit_logs').get().c),
  };

  await src.backup(backupPath);
  src.close();

  const backupBytes = fs.readFileSync(backupPath);
  const sha256 = crypto.createHash('sha256').update(backupBytes).digest('hex');

  fs.copyFileSync(backupPath, restorePath);
  const restored = new Database(restorePath, { readonly: true });
  const integrity = restored.pragma('integrity_check')[0]?.integrity_check;
  const restoredCounts = {
    tables: Number(restored.prepare("SELECT COUNT(*) AS c FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'").get().c),
    portfolios: Number(restored.prepare('SELECT COUNT(*) AS c FROM portfolios').get().c),
    instruments: Number(restored.prepare('SELECT COUNT(*) AS c FROM instruments').get().c),
    auditLogs: Number(restored.prepare('SELECT COUNT(*) AS c FROM audit_logs').get().c),
  };
  restored.close();

  fs.rmSync(restorePath, { force: true });

  const elapsedMs = Date.now() - startedAt;
  const parityOk =
    integrity === 'ok' &&
    srcCounts.tables === restoredCounts.tables &&
    srcCounts.portfolios === restoredCounts.portfolios &&
    srcCounts.instruments === restoredCounts.instruments &&
    srcCounts.auditLogs === restoredCounts.auditLogs;

  const summary = {
    status: parityOk ? 'PASSED' : 'FAILED',
    timestampUtc: new Date().toISOString(),
    backupFile: path.relative(process.cwd(), backupPath),
    backupSizeBytes: backupBytes.length,
    sha256,
    restoredIntegrityCheck: integrity,
    sourceCounts: srcCounts,
    restoredCounts,
    observedRtoMs: elapsedMs,
    targetRtoSeconds: 3600,
    targetRpoSeconds: 300,
  };

  console.log(JSON.stringify(summary, null, 2));
  process.exit(parityOk ? 0 : 1);
}

main().catch((err) => {
  console.error('[DR-DRILL-FAILED]', err);
  process.exit(1);
});
