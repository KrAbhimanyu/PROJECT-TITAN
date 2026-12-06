import crypto from 'node:crypto';
import type Database from 'better-sqlite3';
import type { OhlcvBar } from '../../shared/types.ts';

export interface ProviderReadinessRecord {
  providerId: string;
  providerName: string;
  assetClasses: string[];
  exchangeCoverage: string[];
  historicalCoverage: string;
  classification: 'SIMULATED_RESEARCH' | 'DELAYED_PUBLIC' | 'LIVE_LICENSED';
  licensingStatus: 'ACTIVE_INTERNAL_SIM' | 'UNCONFIGURED_REQUIRES_LICENSE' | 'CONFIGURED_API_KEY';
  redistributionPermission: 'INTERNAL_RESEARCH_ONLY' | 'PROHIBITED_WITHOUT_CONTRACT' | 'PUBLIC_CITATION_LINKS';
  typicalLatencyMs: number;
  rateLimits: string;
  estimatedCostModel: string;
  reliabilityPct: number;
  lastSuccessfulUpdateUtc: string;
  liveExecutionPermitted: boolean;
}

export function getProviderReadinessRegistry(): ProviderReadinessRecord[] {
  const now = new Date().toISOString();
  const hasAlphaVantage = Boolean(process.env.ALPHAVANTAGE_API_KEY?.trim());
  const hasFinnhub = Boolean(process.env.FINNHUB_API_KEY?.trim());
  const hasGemini = Boolean(process.env.GEMINI_API_KEY?.trim() && process.env.GEMINI_API_KEY !== 'MY_GEMINI_API_KEY');

  return [
    {
      providerId: 'titan-reference-sim-v1',
      providerName: 'TITAN Deterministic Multi-Asset Research Dataset',
      assetClasses: ['EQUITY', 'FIXED_INCOME', 'FX', 'COMMODITY', 'DERIVATIVE', 'FUND_REAL_ASSET', 'DIGITAL_ASSET'],
      exchangeCoverage: ['NSE', 'BSE', 'NYSE', 'NASDAQ', 'LSE', 'TSE', 'SGX', 'DFM', 'GLOBAL_OTC'],
      historicalCoverage: '180 trading days deterministic point-in-time OHLCV',
      classification: 'SIMULATED_RESEARCH',
      licensingStatus: 'ACTIVE_INTERNAL_SIM',
      redistributionPermission: 'INTERNAL_RESEARCH_ONLY',
      typicalLatencyMs: 2,
      rateLimits: 'Unlimited (local SQLite/PostgreSQL)',
      estimatedCostModel: '$0 / month (internal simulation)',
      reliabilityPct: 100,
      lastSuccessfulUpdateUtc: now,
      liveExecutionPermitted: false,
    },
    {
      providerId: 'nse-bse-official-vendor',
      providerName: 'NSE / BSE Licensed Market Data Feed',
      assetClasses: ['EQUITY', 'DERIVATIVE', 'FIXED_INCOME', 'FUND_REAL_ASSET'],
      exchangeCoverage: ['NSE', 'BSE'],
      historicalCoverage: '10+ years corporate-action adjusted OHLCV (post-contract)',
      classification: 'LIVE_LICENSED',
      licensingStatus: 'UNCONFIGURED_REQUIRES_LICENSE',
      redistributionPermission: 'PROHIBITED_WITHOUT_CONTRACT',
      typicalLatencyMs: 85,
      rateLimits: 'Vendor WebSocket stream / 100 req/s REST',
      estimatedCostModel: '$1,500–$4,500 / month + exchange redistribution fees',
      reliabilityPct: 99.9,
      lastSuccessfulUpdateUtc: 'NEVER_CONNECTED',
      liveExecutionPermitted: false,
    },
    {
      providerId: 'us-equities-sip-adapter',
      providerName: 'US Equities Provider Adapter (Polygon / AlphaVantage / Finnhub)',
      assetClasses: ['EQUITY', 'FUND_REAL_ASSET', 'FX'],
      exchangeCoverage: ['NYSE', 'NASDAQ'],
      historicalCoverage: '5–20 years EOD & intraday (tier dependent)',
      classification: hasAlphaVantage || hasFinnhub ? 'DELAYED_PUBLIC' : 'LIVE_LICENSED',
      licensingStatus: hasAlphaVantage || hasFinnhub ? 'CONFIGURED_API_KEY' : 'UNCONFIGURED_REQUIRES_LICENSE',
      redistributionPermission: 'PROHIBITED_WITHOUT_CONTRACT',
      typicalLatencyMs: 180,
      rateLimits: '5–60 req/min (free) / 300+ req/min (commercial)',
      estimatedCostModel: '$49–$499 / month (commercial display license extra)',
      reliabilityPct: 99.5,
      lastSuccessfulUpdateUtc: hasAlphaVantage || hasFinnhub ? now : 'NEVER_CONNECTED',
      liveExecutionPermitted: false,
    },
    {
      providerId: 'gemini-4-hydrogen-grounding',
      providerName: 'Gemini 4 Hydrogen + Google Search Grounding',
      assetClasses: ['EQUITY', 'FIXED_INCOME', 'FX', 'COMMODITY', 'DERIVATIVE', 'FUND_REAL_ASSET', 'DIGITAL_ASSET'],
      exchangeCoverage: ['GLOBAL_PUBLIC_WEB'],
      historicalCoverage: 'Real-time public web news, filings, and central-bank releases',
      classification: 'DELAYED_PUBLIC',
      licensingStatus: hasGemini ? 'CONFIGURED_API_KEY' : 'UNCONFIGURED_REQUIRES_LICENSE',
      redistributionPermission: 'PUBLIC_CITATION_LINKS',
      typicalLatencyMs: 2400,
      rateLimits: 'API key tier RPM/TPM governed',
      estimatedCostModel: 'Token + grounding metered',
      reliabilityPct: 99.2,
      lastSuccessfulUpdateUtc: hasGemini ? now : 'NEVER_CONNECTED',
      liveExecutionPermitted: false,
    },
  ];
}

export interface DataQualityReport {
  instrumentId: string;
  healthy: boolean;
  liveExecutionEligible: boolean;
  issues: Array<{
    issueType: 'STALE_DATA' | 'MISSING_CANDLES' | 'DUPLICATE_CANDLES' | 'PRICE_ANOMALY' | 'SOURCE_CONFLICT';
    severity: 'INFO' | 'WARNING' | 'CRITICAL';
    message: string;
  }>;
}

/**
 * Deterministic Data Quality & Cross-Source Reconciliation Engine.
 */
export function auditMarketDataQuality(params: {
  instrumentId: string;
  bars: OhlcvBar[];
  asOfUtc: string;
  maxStaleSeconds: number;
  nowUtc?: Date;
  secondaryReferencePrice?: number | null;
  knownCorporateActionDates?: string[];
}): DataQualityReport {
  const issues: DataQualityReport['issues'] = [];
  const nowMs = (params.nowUtc ?? new Date()).getTime();
  const asOfMs = new Date(params.asOfUtc).getTime();
  const ageSec = Math.round((nowMs - asOfMs) / 1000);

  // 1. Stale data check
  if (Number.isNaN(asOfMs) || ageSec > params.maxStaleSeconds) {
    issues.push({
      issueType: 'STALE_DATA',
      severity: 'CRITICAL',
      message: `Data age (${ageSec}s) exceeds maximum allowed freshness (${params.maxStaleSeconds}s).`,
    });
  }

  // 2. Empty / missing bars check
  if (params.bars.length === 0) {
    issues.push({
      issueType: 'MISSING_CANDLES',
      severity: 'CRITICAL',
      message: 'No OHLCV bars present for instrument.',
    });
    return { instrumentId: params.instrumentId, healthy: false, liveExecutionEligible: false, issues };
  }

  // 3. Duplicate candle dates & structural candle validation
  const seenDates = new Set<string>();
  let duplicates = 0;
  let anomalies = 0;
  let missingGaps = 0;
  const corpDates = new Set(params.knownCorporateActionDates ?? []);

  for (let i = 0; i < params.bars.length; i++) {
    const b = params.bars[i];
    if (seenDates.has(b.barDate)) duplicates++;
    seenDates.add(b.barDate);

    if (b.close <= 0 || b.open <= 0 || b.high < b.low || b.high < Math.max(b.open, b.close) || b.low > Math.min(b.open, b.close)) {
      anomalies++;
    }

    if (i > 0) {
      const prev = params.bars[i - 1];
      const dayGap = (new Date(`${b.barDate}T00:00:00Z`).getTime() - new Date(`${prev.barDate}T00:00:00Z`).getTime()) / 86400_000;
      if (dayGap > 5) {
        missingGaps++;
      }
      const pctMove = prev.close > 0 ? Math.abs((b.close - prev.close) / prev.close) : 0;
      if (pctMove > 0.35 && !corpDates.has(b.barDate)) {
        anomalies++;
      }
    }
  }

  if (duplicates > 0) {
    issues.push({
      issueType: 'DUPLICATE_CANDLES',
      severity: 'CRITICAL',
      message: `Detected ${duplicates} duplicate candle date(s).`,
    });
  }
  if (missingGaps > 0) {
    issues.push({
      issueType: 'MISSING_CANDLES',
      severity: 'WARNING',
      message: `Detected ${missingGaps} multi-day calendar gap(s) exceeding 5 calendar days.`,
    });
  }
  if (anomalies > 0) {
    issues.push({
      issueType: 'PRICE_ANOMALY',
      severity: 'CRITICAL',
      message: `Detected ${anomalies} OHLCV structural or >35% unadjusted price spike anomaly(ies).`,
    });
  }

  // 4. Cross-source reconciliation conflict (>0.50% divergence blocks live execution)
  const latestClose = params.bars[params.bars.length - 1].close;
  if (params.secondaryReferencePrice !== undefined && params.secondaryReferencePrice !== null && params.secondaryReferencePrice > 0) {
    const divergencePct = Math.abs((latestClose - params.secondaryReferencePrice) / params.secondaryReferencePrice) * 100;
    if (divergencePct > 0.5) {
      issues.push({
        issueType: 'SOURCE_CONFLICT',
        severity: 'CRITICAL',
        message: `Cross-source divergence of ${divergencePct.toFixed(2)}% between primary (${latestClose}) and secondary (${params.secondaryReferencePrice}).`,
      });
    }
  }

  const hasCritical = issues.some((i) => i.severity === 'CRITICAL');
  const isLiveLicensed = params.bars[params.bars.length - 1].dataMode === 'LIVE_LICENSED';

  return {
    instrumentId: params.instrumentId,
    healthy: !hasCritical,
    liveExecutionEligible: !hasCritical && isLiveLicensed,
    issues,
  };
}

export function logDataQualityEvent(
  db: Database.Database,
  params: {
    instrumentId: string | null;
    providerId: string;
    issueType: 'STALE_DATA' | 'MISSING_CANDLES' | 'DUPLICATE_CANDLES' | 'PRICE_ANOMALY' | 'SOURCE_CONFLICT';
    severity: 'INFO' | 'WARNING' | 'CRITICAL';
    detail: Record<string, unknown>;
  }
): void {
  db.prepare(`
    INSERT INTO data_quality_events (id, instrument_id, provider_id, issue_type, severity, detail_json, detected_at_utc)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `).run(
    crypto.randomUUID(),
    params.instrumentId,
    params.providerId,
    params.issueType,
    params.severity,
    JSON.stringify(params.detail),
    new Date().toISOString()
  );
}
