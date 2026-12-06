import { drizzle } from 'drizzle-orm/node-postgres';
import { Pool } from 'pg';
import * as schema from './schema.ts';

declare global {
  var _postgresPool: Pool | undefined;
}

export function isCloudSqlConfigured(): boolean {
  return Boolean(
    process.env.SQL_HOST?.trim() &&
      process.env.SQL_USER?.trim() &&
      process.env.SQL_PASSWORD?.trim() &&
      process.env.SQL_DB_NAME?.trim()
  );
}

/**
 * Lazily retrieves or creates the Cloud SQL pg.Pool using the Object Method
 * (never single connection string) so Cloud SQL Unix sockets & passwords work cleanly.
 * No startup probe queries or infinite reconnect loops are executed at module load.
 */
export function getCloudSqlPool(): Pool {
  if (!global._postgresPool) {
    const pool = new Pool({
      host: process.env.SQL_HOST,
      port: 5432,
      user: process.env.SQL_USER,
      password: process.env.SQL_PASSWORD,
      database: process.env.SQL_DB_NAME,
      max: 10,
      idleTimeoutMillis: 30_000,
      connectionTimeoutMillis: 15_000,
      ssl: false,
    });

    pool.on('error', (err) => {
      console.error('[TITAN Cloud SQL] Idle PostgreSQL client error:', err.message);
    });

    global._postgresPool = pool;
  }
  return global._postgresPool;
}

/**
 * Creates a dedicated administrative pg.Pool using SQL_ADMIN_USER / SQL_ADMIN_PASSWORD
 * for schema governance, role-isolation verification, and administrative snapshots.
 */
export function createCloudSqlAdminPool(): Pool {
  const pool = new Pool({
    host: process.env.SQL_HOST,
    port: 5432,
    user: process.env.SQL_ADMIN_USER,
    password: process.env.SQL_ADMIN_PASSWORD,
    database: process.env.SQL_DB_NAME,
    max: 5,
    idleTimeoutMillis: 15_000,
    connectionTimeoutMillis: 15_000,
    ssl: false,
  });

  pool.on('error', (err) => {
    console.error('[TITAN Cloud SQL Admin] Idle PostgreSQL client error:', err.message);
  });

  return pool;
}

export function getCloudSqlDb() {
  return drizzle(getCloudSqlPool(), { schema });
}

export async function closeCloudSqlPool(): Promise<void> {
  if (global._postgresPool) {
    const existing = global._postgresPool;
    global._postgresPool = undefined;
    await existing.end();
  }
}

/**
 * Two-layer error-sanitizing query wrapper for Cloud SQL operations.
 */
export async function withCloudSqlErrorHandling<T>(
  operationName: string,
  fn: () => Promise<T>
): Promise<T> {
  try {
    return await fn();
  } catch (error) {
    console.error(`[TITAN Cloud SQL] ${operationName} failed:`, error);
    throw new Error(`Cloud SQL operation '${operationName}' failed. Please try again later.`, {
      cause: error,
    });
  }
}

export * as schema from './schema.ts';
