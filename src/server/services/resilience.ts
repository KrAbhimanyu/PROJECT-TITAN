import type Database from 'better-sqlite3';

/**
 * Exponential-backoff reconnection state machine for market data WebSocket / streaming feeds.
 * Guarantees capped retry delays, deterministic jitter bounds, and fail-closed degradation.
 */
export class StreamReconnectController {
  private attempts = 0;
  private state: 'CONNECTED' | 'DISCONNECTED' | 'RECONNECTING' | 'CIRCUIT_OPEN' = 'DISCONNECTED';
  private lastError: string | null = null;
  private readonly maxAttempts: number;
  private readonly baseDelayMs: number;
  private readonly maxDelayMs: number;

  constructor(options?: { maxAttempts?: number; baseDelayMs?: number; maxDelayMs?: number }) {
    this.maxAttempts = options?.maxAttempts ?? 5;
    this.baseDelayMs = options?.baseDelayMs ?? 500;
    this.maxDelayMs = options?.maxDelayMs ?? 16_000;
  }

  onConnected(): void {
    this.attempts = 0;
    this.state = 'CONNECTED';
    this.lastError = null;
  }

  onDisconnect(reason: string): {
    shouldRetry: boolean;
    nextDelayMs: number | null;
    attemptNumber: number;
    state: 'CONNECTED' | 'DISCONNECTED' | 'RECONNECTING' | 'CIRCUIT_OPEN';
  } {
    this.lastError = reason;
    this.attempts += 1;
    if (this.attempts > this.maxAttempts) {
      this.state = 'CIRCUIT_OPEN';
      return {
        shouldRetry: false,
        nextDelayMs: null,
        attemptNumber: this.attempts,
        state: this.state,
      };
    }
    this.state = 'RECONNECTING';
    const expDelay = Math.min(this.maxDelayMs, this.baseDelayMs * Math.pow(2, this.attempts - 1));
    return {
      shouldRetry: true,
      nextDelayMs: expDelay,
      attemptNumber: this.attempts,
      state: this.state,
    };
  }

  reset(): void {
    this.attempts = 0;
    this.state = 'DISCONNECTED';
    this.lastError = null;
  }

  getStatus() {
    return {
      state: this.state,
      attempts: this.attempts,
      maxAttempts: this.maxAttempts,
      lastError: this.lastError,
    };
  }
}

/**
 * AI Provider Daily Cost-Control Guard.
 * Prevents runaway LLM API expenditure by checking persisted ai_telemetry spend over the last 24h
 * against AI_DAILY_COST_CAP_USD (default $5.00 USD).
 */
export function checkAiDailyCostBudget(
  db: Database.Database,
  overrideCapUsd?: number
): {
  allowed: boolean;
  spentLast24hUsd: number;
  dailyCapUsd: number;
  remainingUsd: number;
} {
  const envCap = Number(process.env.AI_DAILY_COST_CAP_USD);
  const dailyCapUsd =
    overrideCapUsd !== undefined
      ? overrideCapUsd
      : Number.isFinite(envCap) && envCap > 0
        ? envCap
        : 5.0;

  const sinceIso = new Date(Date.now() - 24 * 3600 * 1000).toISOString();
  const row = db
    .prepare('SELECT COALESCE(SUM(estimated_cost_usd), 0) as total FROM ai_telemetry WHERE created_at_utc >= ?')
    .get(sinceIso) as { total: number };

  const spentLast24hUsd = Number((row?.total ?? 0).toFixed(6));
  const remainingUsd = Number(Math.max(0, dailyCapUsd - spentLast24hUsd).toFixed(6));
  return {
    allowed: spentLast24hUsd < dailyCapUsd,
    spentLast24hUsd,
    dailyCapUsd,
    remainingUsd,
  };
}

/**
 * Database Failover Coordinator: executes primary PostgreSQL query with deterministic fallback
 * to SQLite WAL read path (fail-closed for live writes) when primary PG is unreachable.
 */
export async function executeWithDbFailover<T>(params: {
  primaryPgQuery: () => Promise<T>;
  fallbackSqliteQuery: () => T;
  operationType: 'READ' | 'WRITE';
}): Promise<{ source: 'POSTGRES_PRIMARY' | 'SQLITE_FAILOVER_READ'; data: T; failoverTriggered: boolean; errorReason?: string }> {
  try {
    const data = await params.primaryPgQuery();
    return { source: 'POSTGRES_PRIMARY', data, failoverTriggered: false };
  } catch (err) {
    const reason = err instanceof Error ? err.message : 'Primary PostgreSQL unavailable';
    if (params.operationType === 'WRITE') {
      // Fail-closed for financial writes during split-brain/failover to preserve ledger consistency
      throw new Error(`DB_FAILOVER_WRITE_BLOCKED: Primary database unavailable (${reason}). Financial write rejected to prevent split-brain.`);
    }
    const data = params.fallbackSqliteQuery();
    return {
      source: 'SQLITE_FAILOVER_READ',
      data,
      failoverTriggered: true,
      errorReason: reason,
    };
  }
}

/**
 * Provider Disconnection Guard: ensures missing/disconnected external market feeds
 * degrade explicitly to SIMULATED_RESEARCH or fail closed — never fabricating live ticks.
 */
export async function withProviderTimeoutAndFallback<T>(params: {
  providerName: string;
  fetchPrimary: () => Promise<T>;
  timeoutMs: number;
  fallbackResearchData: () => T;
}): Promise<{
  providerStatus: 'LIVE_CONNECTED' | 'DISCONNECTED_FALLBACK_RESEARCH';
  dataMode: 'LIVE_LICENSED' | 'SIMULATED_RESEARCH';
  data: T;
  degradationReason: string | null;
}> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const data = await Promise.race([
      params.fetchPrimary(),
      new Promise<never>((_, reject) => {
        timer = setTimeout(
          () => reject(new Error(`Provider ${params.providerName} timed out after ${params.timeoutMs}ms`)),
          params.timeoutMs
        );
      }),
    ]);
    return {
      providerStatus: 'LIVE_CONNECTED',
      dataMode: 'LIVE_LICENSED',
      data,
      degradationReason: null,
    };
  } catch (err) {
    return {
      providerStatus: 'DISCONNECTED_FALLBACK_RESEARCH',
      dataMode: 'SIMULATED_RESEARCH',
      data: params.fallbackResearchData(),
      degradationReason: err instanceof Error ? err.message : 'Provider disconnected',
    };
  } finally {
    if (timer) clearTimeout(timer);
  }
}
