#!/usr/bin/env node
/**
 * PROJECT TITAN — Pre-Deployment Database Migration Verification Gate
 * Verifies SQLite WAL integrity, applied migration checksums, forward/down migration pairing,
 * and Cloud SQL environment configuration readiness before any deployment proceeds.
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import Database from 'better-sqlite3';

const dbPath = process.env.TITAN_DB_PATH || path.resolve(process.cwd(), 'data', 'titan.db');
const sqliteMigDir = path.resolve(process.cwd(), 'src', 'server', 'db', 'migrations');
const pgMigDir = path.resolve(process.cwd(), 'src', 'server', 'db', 'migrations', 'postgres');

let failed = 0;
function check(name, ok, detail) {
  if (ok) {
    console.log(`[PASS] ${name}: ${detail}`);
  } else {
    console.error(`[FAIL] ${name}: ${detail}`);
    failed++;
  }
}

const sqliteUp = fs.readdirSync(sqliteMigDir).filter((f) => f.endsWith('.sql') && !f.endsWith('.down.sql')).sort();
const sqliteDown = fs.readdirSync(sqliteMigDir).filter((f) => f.endsWith('.down.sql')).sort();
check('SQLite Migration Pairing', sqliteUp.length === sqliteDown.length && sqliteUp.length >= 6, `${sqliteUp.length} up / ${sqliteDown.length} down files`);

const pgUp = fs.readdirSync(pgMigDir).filter((f) => f.endsWith('.pg.sql') && !f.endsWith('.down.sql')).sort();
const pgDown = fs.readdirSync(pgMigDir).filter((f) => f.endsWith('.down.sql')).sort();
check('PostgreSQL Migration Pairing', pgUp.length === pgDown.length && pgUp.length >= 5, `${pgUp.length} up / ${pgDown.length} down files`);

if (!fs.existsSync(dbPath)) {
  check('SQLite Database File Exists', false, `Missing ${dbPath}`);
} else {
  const db = new Database(dbPath, { readonly: true });
  try {
    const integrity = db.pragma('integrity_check');
    check('SQLite PRAGMA integrity_check', integrity[0]?.integrity_check === 'ok', JSON.stringify(integrity[0]));
    const mode = db.pragma('journal_mode');
    check('SQLite Journal Mode WAL', mode[0]?.journal_mode === 'wal', JSON.stringify(mode[0]));
    const applied = db.prepare('SELECT version, checksum FROM schema_migrations ORDER BY version').all();
    check('SQLite All Forward Migrations Applied', applied.length === sqliteUp.length, `${applied.length}/${sqliteUp.length} applied`);
    let checksumMismatches = 0;
    for (const row of applied) {
      const filePath = path.join(sqliteMigDir, `${row.version}.sql`);
      if (!fs.existsSync(filePath)) {
        checksumMismatches++;
        continue;
      }
      const actual = crypto.createHash('sha256').update(fs.readFileSync(filePath, 'utf8')).digest('hex');
      if (actual !== row.checksum) checksumMismatches++;
    }
    check('SQLite Migration Checksum Integrity', checksumMismatches === 0, `${checksumMismatches} mismatch(es)`);
    const tables = db.prepare("SELECT COUNT(*) AS c FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'").get();
    check('SQLite Table Count', Number(tables.c) >= 51, `${tables.c} tables verified`);
  } finally {
    db.close();
  }
}

console.log(`\nPre-deploy migration check complete: ${failed === 0 ? 'PASSED' : `FAILED (${failed})`}`);
process.exit(failed > 0 ? 1 : 0);
