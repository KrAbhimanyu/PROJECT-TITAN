import type Database from 'better-sqlite3';
import type { ExchangeInfo, Instrument, OhlcvBar } from '../../shared/types.ts';
import {
  getCorporateActions,
  getFundamentalsPointInTime,
  getInstrumentById,
  getOhlcvPointInTime,
  listExchanges,
  listInstruments,
} from './marketDataProvider.ts';

export type MarketDataClassification = 'LIVE' | 'DELAYED' | 'HISTORICAL' | 'SIMULATED_RESEARCH' | 'UNAVAILABLE';

export type ProviderErrorCode =
  | 'UNCONFIGURED_REQUIRES_LICENSE'
  | 'ENTITLEMENT_DENIED'
  | 'RATE_LIMITED'
  | 'TIMEOUT'
  | 'PROVIDER_UNAVAILABLE'
  | 'INVALID_REQUEST';

export class NormalizedProviderError extends Error {
  readonly code: ProviderErrorCode;
  readonly providerId: string;
  readonly retryable: boolean;

  constructor(providerId: string, code: ProviderErrorCode, message: string, retryable = false) {
    super(message);
    this.name = 'NormalizedProviderError';
    this.providerId = providerId;
    this.code = code;
    this.retryable = retryable;
  }
}

export interface ProviderProvenanceEnvelope<T> {
  providerId: string;
  providerName: string;
  classification: MarketDataClassification;
  fetchedAtUtc: string;
  dataTimestampUtc: string;
  freshnessSeconds: number;
  latencyMs: number;
  estimatedCostUsd: number;
  entitlementVerified: boolean;
  data: T;
}

export interface ProviderAdapterCapabilities {
  instrumentSearch: boolean;
  instrumentMetadata: boolean;
  historicalOhlcv: boolean;
  quotes: boolean;
  fundamentals: boolean;
  corporateActions: boolean;
  exchangeStatus: boolean;
  marketCalendar: boolean;
  newsMacro: boolean;
  optionsData: boolean;
}

export interface ProviderAdapterConfig {
  providerId: string;
  providerName: string;
  regions: string[];
  exchanges: string[];
  classification: MarketDataClassification;
  licensedForLive: boolean;
  rateLimitPerMinute: number;
  timeoutMs: number;
  maxRetries: number;
  baseBackoffMs: number;
  costPerRequestUsd: number;
  capabilities: ProviderAdapterCapabilities;
}

export interface MarketDataProviderAdapter {
  readonly config: ProviderAdapterConfig;
  isConfigured(): boolean;
  searchInstruments(query: string): Promise<Instrument[]>;
  getInstrumentMetadata(instrumentId: string): Promise<CanonicalInstrumentMetadata | null>;
  getHistoricalOhlcv(instrumentId: string, options?: { asOfDate?: string; limit?: number }): Promise<OhlcvBar[]>;
  getQuote(instrumentId: string): Promise<{
    instrumentId: string;
    symbol: string;
    lastPrice: number;
    prevClose: number;
    currency: string;
    asOfUtc: string;
    classification: MarketDataClassification;
  } | null>;
  getFundamentals(instrumentId: string): Promise<Record<string, unknown> | null>;
  getCorporateActions(instrumentId: string): Promise<Array<Record<string, unknown>>>;
  getExchangeStatus(exchangeCode: string): Promise<{
    exchangeCode: string;
    mic: string;
    timezone: string;
    sessionLocal: string;
    status: 'SIMULATED_SESSION' | 'OPEN' | 'CLOSED' | 'UNAVAILABLE';
    classification: MarketDataClassification;
  }>;
  getMarketCalendar(exchangeCode: string): Promise<{ exchangeCode: string; holidays: string[]; timezone: string }>;
  getNewsAndMacro(symbol?: string): Promise<Array<Record<string, unknown>>>;
  getOptionsSnapshot(instrumentId: string): Promise<{
    instrumentId: string;
    available: boolean;
    classification: MarketDataClassification;
    reason: string;
  }>;
}

export interface CanonicalInstrumentMetadata {
  instrumentId: string;
  symbol: string;
  canonicalName: string;
  exchangeCode: string;
  mic: string;
  isin: string | null;
  figi: string | null;
  figiStatus: 'MAPPED' | 'UNMAPPED_REQUIRES_OPENFIGI_SYNC';
  assetClass: string;
  subClass: string;
  sector: string;
  country: string;
  currency: string;
  contractSpecs: {
    lotSize: number;
    tickSize: number;
    settlementCurrency: string;
    tradingTimezone: string;
    tradingSessionLocal: string;
  };
  dataSourceMapping: {
    primaryProviderId: string;
    classification: MarketDataClassification;
    asOfUtc: string;
    redistributionPermitted: boolean;
  };
}

export const EXCHANGE_MIC_MAP: Record<string, { mic: string; country: string; region: string; timezone: string }> = {
  NSE: { mic: 'XNSE', country: 'India', region: 'APAC', timezone: 'Asia/Kolkata' },
  BSE: { mic: 'XBOM', country: 'India', region: 'APAC', timezone: 'Asia/Kolkata' },
  NYSE: { mic: 'XNYS', country: 'United States', region: 'NORTH_AMERICA', timezone: 'America/New_York' },
  NASDAQ: { mic: 'XNAS', country: 'United States', region: 'NORTH_AMERICA', timezone: 'America/New_York' },
  LSE: { mic: 'XLON', country: 'United Kingdom', region: 'EUROPE', timezone: 'Europe/London' },
  TSE: { mic: 'XTKS', country: 'Japan', region: 'APAC', timezone: 'Asia/Tokyo' },
  SGX: { mic: 'XSES', country: 'Singapore', region: 'APAC', timezone: 'Asia/Singapore' },
  DFM: { mic: 'XDFM', country: 'United Arab Emirates', region: 'MENA', timezone: 'Asia/Dubai' },
  GLOBAL_OTC: { mic: 'XOFF', country: 'Global', region: 'GLOBAL', timezone: 'UTC' },
};

export function enrichInstrumentCanonicalMetadata(
  inst: Instrument,
  exchange?: ExchangeInfo | null
): CanonicalInstrumentMetadata {
  const micEntry = EXCHANGE_MIC_MAP[inst.exchangeCode] ?? {
    mic: 'XOFF',
    country: inst.country,
    region: 'GLOBAL',
    timezone: 'UTC',
  };
  const meta = inst.metadata ?? {};
  const figi = typeof meta.figi === 'string' && meta.figi.trim().length > 0 ? meta.figi.trim() : null;
  const classification: MarketDataClassification =
    inst.dataMode === 'LIVE_LICENSED'
      ? 'LIVE'
      : inst.dataMode === 'DELAYED_PUBLIC'
        ? 'DELAYED'
        : 'SIMULATED_RESEARCH';

  return {
    instrumentId: inst.id,
    symbol: inst.symbol,
    canonicalName: inst.canonicalName,
    exchangeCode: inst.exchangeCode,
    mic: micEntry.mic,
    isin: inst.isin,
    figi,
    figiStatus: figi ? 'MAPPED' : 'UNMAPPED_REQUIRES_OPENFIGI_SYNC',
    assetClass: inst.assetClass,
    subClass: inst.subClass,
    sector: inst.sector,
    country: inst.country,
    currency: inst.currency,
    contractSpecs: {
      lotSize: inst.lotSize,
      tickSize: inst.tickSize,
      settlementCurrency: inst.currency,
      tradingTimezone: exchange?.timezone ?? micEntry.timezone,
      tradingSessionLocal: exchange ? `${exchange.openTimeLocal}–${exchange.closeTimeLocal}` : '09:30–16:00',
    },
    dataSourceMapping: {
      primaryProviderId: inst.providerId,
      classification,
      asOfUtc: inst.asOfUtc,
      redistributionPermitted: false,
    },
  };
}

export class TitanReferenceSimAdapter implements MarketDataProviderAdapter {
  private readonly db: Database.Database;
  readonly config: ProviderAdapterConfig = {
    providerId: 'titan-reference-sim-v1',
    providerName: 'TITAN Deterministic Multi-Asset Research Dataset',
    regions: ['India', 'United States', 'United Kingdom', 'Japan', 'Singapore', 'UAE', 'Global'],
    exchanges: ['NSE', 'BSE', 'NYSE', 'NASDAQ', 'LSE', 'TSE', 'SGX', 'DFM', 'GLOBAL_OTC'],
    classification: 'SIMULATED_RESEARCH',
    licensedForLive: false,
    rateLimitPerMinute: 600,
    timeoutMs: 2500,
    maxRetries: 1,
    baseBackoffMs: 25,
    costPerRequestUsd: 0,
    capabilities: {
      instrumentSearch: true,
      instrumentMetadata: true,
      historicalOhlcv: true,
      quotes: true,
      fundamentals: true,
      corporateActions: true,
      exchangeStatus: true,
      marketCalendar: true,
      newsMacro: true,
      optionsData: false,
    },
  };

  constructor(db: Database.Database) {
    this.db = db;
  }

  isConfigured(): boolean {
    return true;
  }

  async searchInstruments(query: string): Promise<Instrument[]> {
    return listInstruments(this.db, { search: query });
  }

  async getInstrumentMetadata(instrumentId: string): Promise<CanonicalInstrumentMetadata | null> {
    const inst = getInstrumentById(this.db, instrumentId);
    if (!inst) return null;
    const exchanges = listExchanges(this.db);
    const ex = exchanges.find((e) => e.code === inst.exchangeCode) ?? null;
    return enrichInstrumentCanonicalMetadata(inst, ex);
  }

  async getHistoricalOhlcv(instrumentId: string, options?: { asOfDate?: string; limit?: number }): Promise<OhlcvBar[]> {
    return getOhlcvPointInTime(this.db, instrumentId, options);
  }

  async getQuote(instrumentId: string) {
    const inst = getInstrumentById(this.db, instrumentId);
    if (!inst) return null;
    return {
      instrumentId: inst.id,
      symbol: inst.symbol,
      lastPrice: inst.lastPrice,
      prevClose: inst.prevClose,
      currency: inst.currency,
      asOfUtc: inst.asOfUtc,
      classification: 'SIMULATED_RESEARCH' as MarketDataClassification,
    };
  }

  async getFundamentals(instrumentId: string) {
    const row = getFundamentalsPointInTime(this.db, instrumentId);
    return row ? (row as unknown as Record<string, unknown>) : null;
  }

  async getCorporateActions(instrumentId: string) {
    return getCorporateActions(this.db, instrumentId) as unknown as Array<Record<string, unknown>>;
  }

  async getExchangeStatus(exchangeCode: string) {
    const exchanges = listExchanges(this.db);
    const ex = exchanges.find((e) => e.code === exchangeCode.toUpperCase());
    const micEntry = EXCHANGE_MIC_MAP[exchangeCode.toUpperCase()] ?? {
      mic: 'XOFF',
      timezone: 'UTC',
    };
    return {
      exchangeCode: exchangeCode.toUpperCase(),
      mic: micEntry.mic,
      timezone: ex?.timezone ?? micEntry.timezone,
      sessionLocal: ex ? `${ex.openTimeLocal}–${ex.closeTimeLocal}` : 'UNAVAILABLE',
      status: ex ? ('SIMULATED_SESSION' as const) : ('UNAVAILABLE' as const),
      classification: ex ? ('SIMULATED_RESEARCH' as const) : ('UNAVAILABLE' as const),
    };
  }

  async getMarketCalendar(exchangeCode: string) {
    const ex = listExchanges(this.db).find((e) => e.code === exchangeCode.toUpperCase());
    return {
      exchangeCode: exchangeCode.toUpperCase(),
      holidays: ex?.holidays ?? [],
      timezone: ex?.timezone ?? 'UTC',
    };
  }

  async getNewsAndMacro(symbol?: string) {
    const rows = this.db
      .prepare('SELECT * FROM economic_events ORDER BY event_date_utc DESC LIMIT 20')
      .all() as Array<Record<string, unknown>>;
    if (!symbol) return rows;
    return rows.filter(
      (r) => String(r.title).toLowerCase().includes(symbol.toLowerCase()) || String(r.category).length > 0
    );
  }

  async getOptionsSnapshot(instrumentId: string) {
    return {
      instrumentId,
      available: false,
      classification: 'UNAVAILABLE' as MarketDataClassification,
      reason: 'Live exchange options chains require licensed NSE/OPRA derivatives feed credentials.',
    };
  }
}

/**
 * Credential-gated commercial provider adapter skeleton.
 * Deterministically fails closed unless authorized commercial API credentials and redistribution licenses are configured.
 */
export class LicensedCommercialAdapterStub implements MarketDataProviderAdapter {
  readonly config: ProviderAdapterConfig;
  private readonly requiredEnvVar: string;

  constructor(config: ProviderAdapterConfig, requiredEnvVar: string) {
    this.config = config;
    this.requiredEnvVar = requiredEnvVar;
  }

  isConfigured(): boolean {
    const val = process.env[this.requiredEnvVar]?.trim();
    return Boolean(val && val.length > 8 && !val.startsWith('MY_'));
  }

  private assertConfigured(): never {
    throw new NormalizedProviderError(
      this.config.providerId,
      'UNCONFIGURED_REQUIRES_LICENSE',
      `Provider ${this.config.providerName} requires licensed credentials (${this.requiredEnvVar}) and an active exchange redistribution agreement before live queries can run.`,
      false
    );
  }

  async searchInstruments(): Promise<Instrument[]> {
    return this.assertConfigured();
  }
  async getInstrumentMetadata(): Promise<CanonicalInstrumentMetadata | null> {
    return this.assertConfigured();
  }
  async getHistoricalOhlcv(): Promise<OhlcvBar[]> {
    return this.assertConfigured();
  }
  async getQuote(): ReturnType<MarketDataProviderAdapter['getQuote']> {
    return this.assertConfigured();
  }
  async getFundamentals(): ReturnType<MarketDataProviderAdapter['getFundamentals']> {
    return this.assertConfigured();
  }
  async getCorporateActions(): ReturnType<MarketDataProviderAdapter['getCorporateActions']> {
    return this.assertConfigured();
  }
  async getExchangeStatus(): ReturnType<MarketDataProviderAdapter['getExchangeStatus']> {
    return this.assertConfigured();
  }
  async getMarketCalendar(): ReturnType<MarketDataProviderAdapter['getMarketCalendar']> {
    return this.assertConfigured();
  }
  async getNewsAndMacro(): ReturnType<MarketDataProviderAdapter['getNewsAndMacro']> {
    return this.assertConfigured();
  }
  async getOptionsSnapshot(): ReturnType<MarketDataProviderAdapter['getOptionsSnapshot']> {
    return this.assertConfigured();
  }
}

export interface ProviderUsageMetrics {
  providerId: string;
  providerName: string;
  classification: MarketDataClassification;
  configured: boolean;
  licensedForLive: boolean;
  health: 'HEALTHY' | 'DEGRADED' | 'UNCONFIGURED_REQUIRES_LICENSE';
  requestsTotal: number;
  failuresTotal: number;
  retriesTotal: number;
  rateLimitedTotal: number;
  estimatedCostUsd: number;
  avgLatencyMs: number;
  lastCallUtc: string | null;
  lastErrorCode: ProviderErrorCode | null;
  regions: string[];
  exchanges: string[];
  capabilities: ProviderAdapterCapabilities;
}

export class ProviderAdapterRegistry {
  private readonly adapters = new Map<string, MarketDataProviderAdapter>();
  private readonly usage = new Map<
    string,
    {
      requestsTotal: number;
      failuresTotal: number;
      retriesTotal: number;
      rateLimitedTotal: number;
      estimatedCostUsd: number;
      totalLatencyMs: number;
      lastCallUtc: string | null;
      lastErrorCode: ProviderErrorCode | null;
      windowTimestamps: number[];
    }
  >();

  register(adapter: MarketDataProviderAdapter): void {
    this.adapters.set(adapter.config.providerId, adapter);
    this.usage.set(adapter.config.providerId, {
      requestsTotal: 0,
      failuresTotal: 0,
      retriesTotal: 0,
      rateLimitedTotal: 0,
      estimatedCostUsd: 0,
      totalLatencyMs: 0,
      lastCallUtc: null,
      lastErrorCode: null,
      windowTimestamps: [],
    });
  }

  getAdapter(providerId: string): MarketDataProviderAdapter | undefined {
    return this.adapters.get(providerId);
  }

  async executeWithGuard<T>(
    providerId: string,
    options: { requireLiveEntitlement?: boolean; sleepFn?: (ms: number) => Promise<void> },
    fn: (adapter: MarketDataProviderAdapter) => Promise<T>
  ): Promise<ProviderProvenanceEnvelope<T>> {
    const adapter = this.adapters.get(providerId);
    const stats = this.usage.get(providerId);
    if (!adapter || !stats) {
      throw new NormalizedProviderError(providerId, 'INVALID_REQUEST', `Unknown provider adapter: ${providerId}`, false);
    }

    // 1. Entitlement & license guard
    if (options.requireLiveEntitlement && !adapter.config.licensedForLive) {
      stats.failuresTotal++;
      stats.lastErrorCode = 'ENTITLEMENT_DENIED';
      throw new NormalizedProviderError(
        providerId,
        'ENTITLEMENT_DENIED',
        `Provider ${adapter.config.providerName} is classified as ${adapter.config.classification} and is NOT licensed for LIVE exchange feeds.`,
        false
      );
    }

    if (!adapter.isConfigured()) {
      stats.failuresTotal++;
      stats.lastErrorCode = 'UNCONFIGURED_REQUIRES_LICENSE';
      throw new NormalizedProviderError(
        providerId,
        'UNCONFIGURED_REQUIRES_LICENSE',
        `Provider ${adapter.config.providerName} is not configured with active commercial credentials.`,
        false
      );
    }

    // 2. Per-provider sliding-window rate limiter
    const now = Date.now();
    const oneMinuteAgo = now - 60_000;
    while (stats.windowTimestamps.length > 0 && stats.windowTimestamps[0] < oneMinuteAgo) {
      stats.windowTimestamps.shift();
    }
    if (stats.windowTimestamps.length >= adapter.config.rateLimitPerMinute) {
      stats.rateLimitedTotal++;
      stats.failuresTotal++;
      stats.lastErrorCode = 'RATE_LIMITED';
      throw new NormalizedProviderError(
        providerId,
        'RATE_LIMITED',
        `Provider ${providerId} exceeded ${adapter.config.rateLimitPerMinute} requests/minute budget.`,
        true
      );
    }
    stats.windowTimestamps.push(now);

    // 3. Timeout + retry with exponential backoff
    const sleep = options.sleepFn ?? ((ms: number) => new Promise((r) => setTimeout(r, ms)));
    let attempt = 0;
    const startMs = Date.now();

    while (true) {
      try {
        const result = await Promise.race<T>([
          fn(adapter),
          new Promise<never>((_, reject) =>
            setTimeout(
              () =>
                reject(
                  new NormalizedProviderError(
                    providerId,
                    'TIMEOUT',
                    `Provider ${providerId} timed out after ${adapter.config.timeoutMs}ms.`,
                    true
                  )
                ),
              adapter.config.timeoutMs
            )
          ),
        ]);

        const latencyMs = Math.max(1, Date.now() - startMs);
        stats.requestsTotal++;
        stats.totalLatencyMs += latencyMs;
        stats.estimatedCostUsd = Number((stats.estimatedCostUsd + adapter.config.costPerRequestUsd).toFixed(6));
        stats.lastCallUtc = new Date().toISOString();
        stats.lastErrorCode = null;

        const nowIso = new Date().toISOString();
        return {
          providerId: adapter.config.providerId,
          providerName: adapter.config.providerName,
          classification: adapter.config.classification,
          fetchedAtUtc: nowIso,
          dataTimestampUtc: nowIso,
          freshnessSeconds: 0,
          latencyMs,
          estimatedCostUsd: adapter.config.costPerRequestUsd,
          entitlementVerified: !options.requireLiveEntitlement || adapter.config.licensedForLive,
          data: result,
        };
      } catch (err) {
        const normalized =
          err instanceof NormalizedProviderError
            ? err
            : new NormalizedProviderError(
                providerId,
                'PROVIDER_UNAVAILABLE',
                err instanceof Error ? err.message : 'Provider call failed',
                true
              );

        if (normalized.retryable && attempt < adapter.config.maxRetries) {
          attempt++;
          stats.retriesTotal++;
          const backoffMs = adapter.config.baseBackoffMs * Math.pow(2, attempt - 1);
          await sleep(backoffMs);
          continue;
        }

        stats.failuresTotal++;
        stats.lastCallUtc = new Date().toISOString();
        stats.lastErrorCode = normalized.code;
        throw normalized;
      }
    }
  }

  getAdapterMetrics(): ProviderUsageMetrics[] {
    const out: ProviderUsageMetrics[] = [];
    for (const [id, adapter] of this.adapters.entries()) {
      const s = this.usage.get(id)!;
      const configured = adapter.isConfigured();
      const health: ProviderUsageMetrics['health'] = !configured
        ? 'UNCONFIGURED_REQUIRES_LICENSE'
        : s.lastErrorCode && s.failuresTotal > s.requestsTotal
          ? 'DEGRADED'
          : 'HEALTHY';

      out.push({
        providerId: id,
        providerName: adapter.config.providerName,
        classification: adapter.config.classification,
        configured,
        licensedForLive: adapter.config.licensedForLive,
        health,
        requestsTotal: s.requestsTotal,
        failuresTotal: s.failuresTotal,
        retriesTotal: s.retriesTotal,
        rateLimitedTotal: s.rateLimitedTotal,
        estimatedCostUsd: s.estimatedCostUsd,
        avgLatencyMs: s.requestsTotal > 0 ? Math.round(s.totalLatencyMs / s.requestsTotal) : 0,
        lastCallUtc: s.lastCallUtc,
        lastErrorCode: s.lastErrorCode,
        regions: adapter.config.regions,
        exchanges: adapter.config.exchanges,
        capabilities: adapter.config.capabilities,
      });
    }
    return out;
  }
}

export function createDefaultProviderRegistry(db: Database.Database): ProviderAdapterRegistry {
  const registry = new ProviderAdapterRegistry();
  registry.register(new TitanReferenceSimAdapter(db));

  registry.register(
    new LicensedCommercialAdapterStub(
      {
        providerId: 'nse-bse-official-vendor',
        providerName: 'NSE Data & Analytics / BSE Licensed Feed',
        regions: ['India'],
        exchanges: ['NSE', 'BSE'],
        classification: 'UNAVAILABLE',
        licensedForLive: false,
        rateLimitPerMinute: 120,
        timeoutMs: 4000,
        maxRetries: 2,
        baseBackoffMs: 150,
        costPerRequestUsd: 0.002,
        capabilities: {
          instrumentSearch: true,
          instrumentMetadata: true,
          historicalOhlcv: true,
          quotes: true,
          fundamentals: false,
          corporateActions: true,
          exchangeStatus: true,
          marketCalendar: true,
          newsMacro: false,
          optionsData: true,
        },
      },
      'TITAN_NSE_LICENSED_API_KEY'
    )
  );

  registry.register(
    new LicensedCommercialAdapterStub(
      {
        providerId: 'us-massive-polygon-adapter',
        providerName: 'Massive (formerly Polygon.io) US Equities & Options Adapter',
        regions: ['United States'],
        exchanges: ['NYSE', 'NASDAQ'],
        classification: 'UNAVAILABLE',
        licensedForLive: false,
        rateLimitPerMinute: 180,
        timeoutMs: 3500,
        maxRetries: 2,
        baseBackoffMs: 150,
        costPerRequestUsd: 0.0005,
        capabilities: {
          instrumentSearch: true,
          instrumentMetadata: true,
          historicalOhlcv: true,
          quotes: true,
          fundamentals: true,
          corporateActions: true,
          exchangeStatus: true,
          marketCalendar: true,
          newsMacro: true,
          optionsData: true,
        },
      },
      'TITAN_MASSIVE_API_KEY'
    )
  );

  registry.register(
    new LicensedCommercialAdapterStub(
      {
        providerId: 'global-twelvedata-finnhub-adapter',
        providerName: 'Global Multi-Region Delayed/EOD Adapter (Twelve Data / Finnhub)',
        regions: ['United Kingdom', 'Japan', 'Singapore', 'UAE', 'United States'],
        exchanges: ['LSE', 'TSE', 'SGX', 'DFM', 'NYSE', 'NASDAQ'],
        classification: 'UNAVAILABLE',
        licensedForLive: false,
        rateLimitPerMinute: 60,
        timeoutMs: 4000,
        maxRetries: 2,
        baseBackoffMs: 200,
        costPerRequestUsd: 0.0008,
        capabilities: {
          instrumentSearch: true,
          instrumentMetadata: true,
          historicalOhlcv: true,
          quotes: true,
          fundamentals: true,
          corporateActions: true,
          exchangeStatus: true,
          marketCalendar: true,
          newsMacro: true,
          optionsData: false,
        },
      },
      'FINNHUB_API_KEY'
    )
  );

  return registry;
}

export function getProgressiveGlobalCoverageMatrix(db: Database.Database) {
  const exchanges = listExchanges(db);
  const instruments = listInstruments(db);

  return exchanges.map((ex) => {
    const count = instruments.filter((i) => i.exchangeCode === ex.code).length;
    const micInfo = EXCHANGE_MIC_MAP[ex.code] ?? { mic: 'XOFF', country: ex.country, region: ex.region, timezone: ex.timezone };
    const phase =
      ex.code === 'NSE' || ex.code === 'BSE'
        ? 'PHASE_1_INDIA_CORE'
        : ex.code === 'NYSE' || ex.code === 'NASDAQ'
          ? 'PHASE_2_US_CORE'
          : 'PHASE_3_GLOBAL_EXPANSION';

    return {
      exchangeCode: ex.code,
      mic: micInfo.mic,
      name: ex.name,
      country: ex.country,
      region: ex.region,
      currency: ex.currency,
      timezone: ex.timezone,
      rolloutPhase: phase,
      referenceInstrumentCount: count,
      // Strict honesty: never label a market LIVE until licensed real data is active
      activeDataClassification: 'SIMULATED_RESEARCH' as MarketDataClassification,
      liveFeedReadiness: 'BLOCKED_REQUIRES_COMMERCIAL_LICENSE',
    };
  });
}
