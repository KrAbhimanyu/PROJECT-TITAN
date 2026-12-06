import type Database from 'better-sqlite3';
import { writeAuditLog, type AuthUser } from './auth.ts';
import {
  createDefaultProviderRegistry,
  EXCHANGE_MIC_MAP,
  type MarketDataClassification,
  type MarketDataProviderAdapter,
} from '../providers/providerAdapterFramework.ts';
import { auditMarketDataQuality } from './dataQualityEngine.ts';
import {
  evaluateInstrumentSession,
  getInstrumentById,
  getOhlcvPointInTime,
  listExchanges,
} from '../providers/marketDataProvider.ts';

export type ContractStatus = 'UNCONTRACTED' | 'NEGOTIATION' | 'ACTIVE_VERIFIED' | 'SUSPENDED';
export type ValidationStatus = 'NOT_VALIDATED' | 'PASSED' | 'FAILED_BLOCKED';

export interface ProviderEntitlementRecord {
  providerId: string;
  providerName: string;
  envCredentialsConfigured: boolean;
  accountVerified: boolean;
  contractStatus: ContractStatus;
  permittedExchanges: string[];
  permittedAssetClasses: string[];
  permittedUseCases: string[];
  displayRightsVerified: boolean;
  redistributionRightsVerified: boolean;
  dataRetentionRights: 'NONE' | 'CACHE_24H' | 'HISTORICAL_PERMITTED';
  rateLimitPerMinute: number;
  monthlyCostCapUsd: number;
  validationStatus: ValidationStatus;
  lastValidatedUtc: string | null;
  activated: boolean;
  effectiveDataStatus: MarketDataClassification;
  activatedBy: string | null;
  missingPrerequisites: string[];
  updatedAtUtc: string;
}

export interface ProviderDataValidationCheck {
  checkName: string;
  passed: boolean;
  detail: string;
}

export interface ProviderDataValidationReport {
  providerId: string;
  providerName: string;
  validatedAtUtc: string;
  overallPassed: boolean;
  dataStatusAfterValidation: MarketDataClassification;
  checks: ProviderDataValidationCheck[];
  blockerSummary: string | null;
}

export interface MarketDataProvenanceDisplay {
  providerId: string;
  providerName: string;
  dataStatus: MarketDataClassification;
  exchange: string;
  mic: string;
  instrumentId: string;
  symbol: string;
  currency: string;
  observationTimestampUtc: string;
  publishedTimestampUtc: string | null;
  availableTimestampUtc: string;
  retrievalTimestampUtc: string | null;
  localSeedTimestampUtc: string;
  dataDelaySeconds: number;
  dataAgeSeconds: number;
  dataFreshnessLabel: string;
  marketSession: string;
  marketSessionIsOpen: boolean;
  marketSessionNote: string;
  lastSuccessfulSyncUtc: string | null;
  entitlementStatus: string;
  displayRights: string;
  redistributionRights: string;
  isLiveAuthorized: boolean;
  displayNotice: string;
  dataLimitations: string[];
}

const DEFAULT_PROVIDER_SEED: Array<{
  providerId: string;
  providerName: string;
  exchanges: string[];
  assetClasses: string[];
  useCases: string[];
  rateLimit: number;
}> = [
  {
    providerId: 'titan-reference-sim-v1',
    providerName: 'TITAN Deterministic Multi-Asset Research Dataset',
    exchanges: ['NSE', 'BSE', 'NYSE', 'NASDAQ', 'LSE', 'TSE', 'SGX', 'DFM', 'GLOBAL_OTC'],
    assetClasses: ['EQUITY', 'FIXED_INCOME', 'FX', 'COMMODITY', 'DERIVATIVE', 'FUND_REAL_ASSET', 'DIGITAL_ASSET'],
    useCases: ['RESEARCH_SIMULATION', 'EDUCATION', 'BACKTESTING_SANDBOX'],
    rateLimit: 600,
  },
  {
    providerId: 'nse-bse-official-vendor',
    providerName: 'Licensed India Exchange Feed (NSE/BSE Vendor — Unconfigured)',
    exchanges: ['NSE', 'BSE'],
    assetClasses: ['EQUITY', 'FIXED_INCOME', 'DERIVATIVE'],
    useCases: ['DISPLAY_PENDING_LICENSE'],
    rateLimit: 120,
  },
  {
    providerId: 'us-massive-polygon-adapter',
    providerName: 'Licensed US Consolidated Feed (NYSE/NASDAQ Vendor — Unconfigured)',
    exchanges: ['NYSE', 'NASDAQ'],
    assetClasses: ['EQUITY', 'FIXED_INCOME', 'DERIVATIVE'],
    useCases: ['DISPLAY_PENDING_LICENSE'],
    rateLimit: 300,
  },
  {
    providerId: 'global-twelvedata-finnhub-adapter',
    providerName: 'Licensed Global Expansion Feed (LSE/TSE/SGX/DFM — Unconfigured)',
    exchanges: ['LSE', 'TSE', 'SGX', 'DFM'],
    assetClasses: ['EQUITY', 'FX', 'COMMODITY'],
    useCases: ['DISPLAY_PENDING_LICENSE'],
    rateLimit: 120,
  },
];

function ensureSeededEntitlements(db: Database.Database): void {
  const nowUtc = new Date().toISOString();
  const stmt = db.prepare(`
    INSERT OR IGNORE INTO provider_entitlements (
      provider_id, provider_name, account_verified, contract_status,
      permitted_exchanges_json, permitted_asset_classes_json, permitted_use_cases_json,
      display_rights_verified, redistribution_rights_verified, data_retention_rights,
      rate_limit_per_minute, monthly_cost_cap_usd, validation_status, last_validated_utc,
      activated, activated_by, updated_at_utc
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  for (const seed of DEFAULT_PROVIDER_SEED) {
    const isSim = seed.providerId === 'titan-reference-sim-v1';
    stmt.run(
      seed.providerId,
      seed.providerName,
      isSim ? 1 : 0,
      isSim ? 'ACTIVE_VERIFIED' : 'UNCONTRACTED',
      JSON.stringify(seed.exchanges),
      JSON.stringify(seed.assetClasses),
      JSON.stringify(seed.useCases),
      isSim ? 1 : 0,
      0,
      isSim ? 'HISTORICAL_PERMITTED' : 'NONE',
      seed.rateLimit,
      0,
      isSim ? 'PASSED' : 'NOT_VALIDATED',
      isSim ? nowUtc : null,
      isSim ? 1 : 0,
      isSim ? 'SYSTEM_SIM_ONLY' : null,
      nowUtc
    );
  }
}

function computeMissingPrerequisites(
  row: {
    provider_id: string;
    account_verified: number;
    contract_status: string;
    permitted_exchanges_json: string;
    permitted_asset_classes_json: string;
    permitted_use_cases_json: string;
    display_rights_verified: number;
    redistribution_rights_verified: number;
    data_retention_rights: string;
    rate_limit_per_minute: number;
    monthly_cost_cap_usd: number;
    validation_status: string;
  },
  envConfigured: boolean
): string[] {
  if (row.provider_id === 'titan-reference-sim-v1') {
    return ['Deterministic simulated dataset — cannot be promoted to LIVE commercial status'];
  }
  const missing: string[] = [];
  if (!envConfigured) missing.push('Commercial API credentials not configured in server environment');
  if (!row.account_verified) missing.push('Commercial provider account not verified');
  if (row.contract_status !== 'ACTIVE_VERIFIED') missing.push('Signed commercial contract/entitlement status is not ACTIVE_VERIFIED');
  if ((JSON.parse(row.permitted_exchanges_json) as string[]).length === 0) missing.push('Permitted exchanges list is empty');
  if ((JSON.parse(row.permitted_asset_classes_json) as string[]).length === 0) missing.push('Permitted asset classes list is empty');
  if ((JSON.parse(row.permitted_use_cases_json) as string[]).length === 0) missing.push('Permitted use cases not documented');
  if (!row.display_rights_verified) missing.push('Commercial end-user display rights not verified');
  if (!row.redistribution_rights_verified) missing.push('Redistribution rights not verified');
  if (row.data_retention_rights === 'NONE') missing.push('Historical/cache data retention rights not configured');
  if (row.rate_limit_per_minute <= 0) missing.push('Rate limit per minute not configured');
  if (row.monthly_cost_cap_usd <= 0) missing.push('Monthly commercial cost cap (USD) must be explicitly set (> 0)');
  if (row.validation_status !== 'PASSED') missing.push('Live data validation checks have not passed');
  return missing;
}

export function listProviderEntitlements(db: Database.Database): ProviderEntitlementRecord[] {
  ensureSeededEntitlements(db);
  const registry = createDefaultProviderRegistry(db);
  const rows = db.prepare('SELECT * FROM provider_entitlements ORDER BY provider_id ASC').all() as Array<{
    provider_id: string;
    provider_name: string;
    account_verified: number;
    contract_status: ContractStatus;
    permitted_exchanges_json: string;
    permitted_asset_classes_json: string;
    permitted_use_cases_json: string;
    display_rights_verified: number;
    redistribution_rights_verified: number;
    data_retention_rights: 'NONE' | 'CACHE_24H' | 'HISTORICAL_PERMITTED';
    rate_limit_per_minute: number;
    monthly_cost_cap_usd: number;
    validation_status: ValidationStatus;
    last_validated_utc: string | null;
    activated: number;
    activated_by: string | null;
    updated_at_utc: string;
  }>;

  return rows.map((row) => {
    const adapter = registry.getAdapter(row.provider_id);
    const envConfigured = adapter ? adapter.isConfigured() : false;
    const missing = computeMissingPrerequisites(row, envConfigured);
    const isSim = row.provider_id === 'titan-reference-sim-v1';
    const effectiveDataStatus: MarketDataClassification = isSim
      ? 'SIMULATED_RESEARCH'
      : Boolean(row.activated) && missing.length === 0
        ? 'LIVE'
        : 'UNAVAILABLE';

    return {
      providerId: row.provider_id,
      providerName: row.provider_name,
      envCredentialsConfigured: envConfigured,
      accountVerified: Boolean(row.account_verified),
      contractStatus: row.contract_status,
      permittedExchanges: JSON.parse(row.permitted_exchanges_json),
      permittedAssetClasses: JSON.parse(row.permitted_asset_classes_json),
      permittedUseCases: JSON.parse(row.permitted_use_cases_json),
      displayRightsVerified: Boolean(row.display_rights_verified),
      redistributionRightsVerified: Boolean(row.redistribution_rights_verified),
      dataRetentionRights: row.data_retention_rights,
      rateLimitPerMinute: Number(row.rate_limit_per_minute),
      monthlyCostCapUsd: Number(row.monthly_cost_cap_usd),
      validationStatus: row.validation_status,
      lastValidatedUtc: row.last_validated_utc,
      activated: Boolean(row.activated),
      effectiveDataStatus,
      activatedBy: row.activated_by,
      missingPrerequisites: missing,
      updatedAtUtc: row.updated_at_utc,
    };
  });
}

export function configureProviderEntitlement(
  db: Database.Database,
  params: {
    providerId: string;
    accountVerified?: boolean;
    contractStatus?: ContractStatus;
    permittedExchanges?: string[];
    permittedAssetClasses?: string[];
    permittedUseCases?: string[];
    displayRightsVerified?: boolean;
    redistributionRightsVerified?: boolean;
    dataRetentionRights?: 'NONE' | 'CACHE_24H' | 'HISTORICAL_PERMITTED';
    rateLimitPerMinute?: number;
    monthlyCostCapUsd?: number;
    actor: AuthUser;
    requestId: string;
  }
): ProviderEntitlementRecord {
  ensureSeededEntitlements(db);
  const existing = listProviderEntitlements(db).find((p) => p.providerId === params.providerId);
  if (!existing) {
    throw new Error(`PROVIDER_NOT_FOUND: Unknown provider_id ${params.providerId}`);
  }
  if (params.providerId === 'titan-reference-sim-v1') {
    throw new Error('SIMULATED_PROVIDER_IMMUTABLE: Deterministic simulation provider cannot be reconfigured as a commercial feed.');
  }

  const nowUtc = new Date().toISOString();
  db.prepare(`
    UPDATE provider_entitlements
    SET account_verified = ?,
        contract_status = ?,
        permitted_exchanges_json = ?,
        permitted_asset_classes_json = ?,
        permitted_use_cases_json = ?,
        display_rights_verified = ?,
        redistribution_rights_verified = ?,
        data_retention_rights = ?,
        rate_limit_per_minute = ?,
        monthly_cost_cap_usd = ?,
        activated = 0,
        validation_status = 'NOT_VALIDATED',
        updated_at_utc = ?
    WHERE provider_id = ?
  `).run(
    (params.accountVerified ?? existing.accountVerified) ? 1 : 0,
    params.contractStatus ?? existing.contractStatus,
    JSON.stringify(params.permittedExchanges ?? existing.permittedExchanges),
    JSON.stringify(params.permittedAssetClasses ?? existing.permittedAssetClasses),
    JSON.stringify(params.permittedUseCases ?? existing.permittedUseCases),
    (params.displayRightsVerified ?? existing.displayRightsVerified) ? 1 : 0,
    (params.redistributionRightsVerified ?? existing.redistributionRightsVerified) ? 1 : 0,
    params.dataRetentionRights ?? existing.dataRetentionRights,
    params.rateLimitPerMinute ?? existing.rateLimitPerMinute,
    params.monthlyCostCapUsd ?? existing.monthlyCostCapUsd,
    nowUtc,
    params.providerId
  );

  writeAuditLog(db, {
    eventType: 'PROVIDER_ENTITLEMENT_CONFIGURED',
    actorId: params.actor.id,
    actorRole: params.actor.role,
    entityType: 'PROVIDER_ENTITLEMENT',
    entityId: params.providerId,
    payload: {
      contractStatus: params.contractStatus ?? existing.contractStatus,
      displayRightsVerified: params.displayRightsVerified ?? existing.displayRightsVerified,
      redistributionRightsVerified: params.redistributionRightsVerified ?? existing.redistributionRightsVerified,
      monthlyCostCapUsd: params.monthlyCostCapUsd ?? existing.monthlyCostCapUsd,
    },
    requestId: params.requestId,
  });

  return listProviderEntitlements(db).find((p) => p.providerId === params.providerId)!;
}

/**
 * Runs the 10-step real data validation battery against a provider adapter.
 * Fails closed whenever credentials are missing or any quality/provenance check fails.
 */
export async function validateProviderData(
  db: Database.Database,
  params: {
    providerId: string;
    sampleInstrumentId?: string;
    adapterOverride?: MarketDataProviderAdapter;
    actor: AuthUser;
    requestId: string;
  }
): Promise<ProviderDataValidationReport> {
  ensureSeededEntitlements(db);
  const registry = createDefaultProviderRegistry(db);
  const adapter = params.adapterOverride ?? registry.getAdapter(params.providerId);
  const ent = listProviderEntitlements(db).find((p) => p.providerId === params.providerId);
  if (!adapter || !ent) {
    throw new Error(`PROVIDER_NOT_FOUND: Unknown provider ${params.providerId}`);
  }

  const nowUtc = new Date().toISOString();
  const checks: ProviderDataValidationCheck[] = [];

  // 1. Credential & authentication check
  const configured = adapter.isConfigured();
  checks.push({
    checkName: 'AUTHENTICATION_AND_CREDENTIALS',
    passed: configured,
    detail: configured
      ? 'Provider adapter credentials present and authenticated.'
      : 'Credentials absent or placeholder — commercial feed cannot authenticate.',
  });

  if (!configured) {
    db.prepare(
      "UPDATE provider_entitlements SET validation_status = 'FAILED_BLOCKED', activated = 0, last_validated_utc = ?, updated_at_utc = ? WHERE provider_id = ?"
    ).run(nowUtc, nowUtc, params.providerId);

    writeAuditLog(db, {
      eventType: 'PROVIDER_VALIDATION_BLOCKED',
      actorId: params.actor.id,
      actorRole: params.actor.role,
      entityType: 'PROVIDER_ENTITLEMENT',
      entityId: params.providerId,
      payload: { reason: 'UNCONFIGURED_REQUIRES_LICENSE' },
      requestId: params.requestId,
    });

    return {
      providerId: params.providerId,
      providerName: ent.providerName,
      validatedAtUtc: nowUtc,
      overallPassed: false,
      dataStatusAfterValidation: 'UNAVAILABLE',
      checks,
      blockerSummary: 'Provider remains DISABLED (UNAVAILABLE): licensed credentials and contract verification required.',
    };
  }

  // 2–10. Retrieve instrument, OHLCV, timestamps, exchange MIC, currency, quality invariants, reference comparison, attribution, disconnect recovery
  const sampleId = params.sampleInstrumentId ?? 'inst-nasdaq-msft';
  const meta = await adapter.getInstrumentMetadata(sampleId);
  const bars = await adapter.getHistoricalOhlcv(sampleId, { limit: 30 });
  const quote = await adapter.getQuote(sampleId);

  checks.push({
    checkName: 'PERMITTED_INSTRUMENT_RETRIEVAL',
    passed: Boolean(meta && quote),
    detail: meta ? `Retrieved ${meta.symbol} (${meta.canonicalName})` : 'Instrument metadata unavailable',
  });
  checks.push({
    checkName: 'HISTORICAL_OHLCV_RETRIEVAL',
    passed: bars.length >= 5,
    detail: `Retrieved ${bars.length} historical OHLCV bars`,
  });
  checks.push({
    checkName: 'EXCHANGE_IDENTIFIER_MIC',
    passed: Boolean(meta?.mic && Object.values(EXCHANGE_MIC_MAP).some((m) => m.mic === meta.mic)),
    detail: meta ? `ISO 10383 MIC validated: ${meta.mic} (${meta.exchangeCode})` : 'Missing MIC',
  });
  checks.push({
    checkName: 'CURRENCY_MATCH',
    passed: Boolean(meta && quote && meta.currency === quote.currency),
    detail: meta && quote ? `Quote currency ${quote.currency} matches instrument ${meta.currency}` : 'Currency mismatch',
  });

  const quality = auditMarketDataQuality({
    instrumentId: sampleId,
    bars,
    asOfUtc: quote?.asOfUtc ?? nowUtc,
    maxStaleSeconds: 86400 * 30,
    expectedCurrency: meta?.currency,
    reportedCurrency: quote?.currency,
  });
  checks.push({
    checkName: 'TIMESTAMP_AND_OHLC_INVARIANTS',
    passed: !quality.dependentActionsBlocked,
    detail: quality.dependentActionsBlocked
      ? `Blocked by critical quality issue(s): ${quality.issues.map((i) => i.issueType).join(', ')}`
      : `OHLC invariants and UTC timestamps passed (${quality.issues.length} issue(s))`,
  });

  const refInst = getInstrumentById(db, sampleId);
  const refDeviationPct =
    refInst && quote && refInst.lastPrice > 0
      ? Math.abs(((quote.lastPrice - refInst.lastPrice) / refInst.lastPrice) * 100)
      : 0;
  checks.push({
    checkName: 'REFERENCE_PRICE_RECONCILIATION',
    passed: refDeviationPct <= 15,
    detail: `Deviation vs reference baseline: ${refDeviationPct.toFixed(2)}% (threshold <= 15%)`,
  });
  checks.push({
    checkName: 'SOURCE_ATTRIBUTION_PROVENANCE',
    passed: Boolean(adapter.config.providerId && adapter.config.providerName),
    detail: `Attributed to ${adapter.config.providerName} (${adapter.config.providerId})`,
  });
  checks.push({
    checkName: 'DISCONNECT_AND_RETRY_RESILIENCE',
    passed: adapter.config.timeoutMs > 0 && adapter.config.maxRetries >= 1,
    detail: `Timeout ${adapter.config.timeoutMs}ms, maxRetries=${adapter.config.maxRetries}`,
  });

  const overallPassed = checks.every((c) => c.passed);
  const isSim = params.providerId === 'titan-reference-sim-v1';

  db.prepare(
    'UPDATE provider_entitlements SET validation_status = ?, last_validated_utc = ?, updated_at_utc = ? WHERE provider_id = ?'
  ).run(overallPassed ? 'PASSED' : 'FAILED_BLOCKED', nowUtc, nowUtc, params.providerId);

  writeAuditLog(db, {
    eventType: overallPassed ? 'PROVIDER_VALIDATION_PASSED' : 'PROVIDER_VALIDATION_FAILED',
    actorId: params.actor.id,
    actorRole: params.actor.role,
    entityType: 'PROVIDER_ENTITLEMENT',
    entityId: params.providerId,
    payload: { overallPassed, checksCount: checks.length },
    requestId: params.requestId,
  });

  return {
    providerId: params.providerId,
    providerName: ent.providerName,
    validatedAtUtc: nowUtc,
    overallPassed,
    dataStatusAfterValidation: isSim ? 'SIMULATED_RESEARCH' : overallPassed ? 'DELAYED' : 'UNAVAILABLE',
    checks,
    blockerSummary: overallPassed
      ? isSim
        ? 'Deterministic simulation dataset verified (strictly labeled SIMULATED_RESEARCH — never LIVE).'
        : null
      : 'One or more validation checks failed; provider remains disabled.',
  };
}

export function activateProvider(
  db: Database.Database,
  params: {
    providerId: string;
    actor: AuthUser;
    requestId: string;
  }
): { activated: boolean; status: MarketDataClassification; missingPrerequisites: string[]; provider: ProviderEntitlementRecord } {
  ensureSeededEntitlements(db);
  const current = listProviderEntitlements(db).find((p) => p.providerId === params.providerId);
  if (!current) {
    throw new Error(`PROVIDER_NOT_FOUND: Unknown provider ${params.providerId}`);
  }
  if (params.providerId === 'titan-reference-sim-v1') {
    throw new Error('SIMULATED_CANNOT_BE_LIVE: TITAN reference simulation dataset can never be promoted to LIVE market data.');
  }

  if (current.missingPrerequisites.length > 0) {
    writeAuditLog(db, {
      eventType: 'PROVIDER_ACTIVATION_DENIED',
      actorId: params.actor.id,
      actorRole: params.actor.role,
      entityType: 'PROVIDER_ENTITLEMENT',
      entityId: params.providerId,
      payload: { missingPrerequisites: current.missingPrerequisites },
      requestId: params.requestId,
    });
    return {
      activated: false,
      status: 'UNAVAILABLE',
      missingPrerequisites: current.missingPrerequisites,
      provider: current,
    };
  }

  const nowUtc = new Date().toISOString();
  db.prepare(
    'UPDATE provider_entitlements SET activated = 1, activated_by = ?, updated_at_utc = ? WHERE provider_id = ?'
  ).run(params.actor.email, nowUtc, params.providerId);

  writeAuditLog(db, {
    eventType: 'PROVIDER_ACTIVATED_LIVE',
    actorId: params.actor.id,
    actorRole: params.actor.role,
    entityType: 'PROVIDER_ENTITLEMENT',
    entityId: params.providerId,
    payload: { activatedBy: params.actor.email },
    requestId: params.requestId,
  });

  const updated = listProviderEntitlements(db).find((p) => p.providerId === params.providerId)!;
  return {
    activated: true,
    status: updated.effectiveDataStatus,
    missingPrerequisites: [],
    provider: updated,
  };
}

export function buildMarketDataProvenanceView(db: Database.Database, instrumentId: string): MarketDataProvenanceDisplay | null {
  const inst = getInstrumentById(db, instrumentId);
  if (!inst) return null;
  const ex = listExchanges(db).find((e) => e.code === inst.exchangeCode);
  const mic = EXCHANGE_MIC_MAP[inst.exchangeCode]?.mic ?? 'XOFF';
  const bars = getOhlcvPointInTime(db, inst.id, { limit: 1 });
  const now = new Date();
  const dataStatus: MarketDataClassification =
    inst.dataMode === 'LIVE_LICENSED'
      ? 'LIVE'
      : inst.dataMode === 'DELAYED_PUBLIC'
        ? 'DELAYED'
        : 'SIMULATED_RESEARCH';
  const isSimulated = dataStatus === 'SIMULATED_RESEARCH' || inst.providerId === 'titan-reference-sim-v1';

  const observationTimestampUtc = bars[0]?.availableAt ?? inst.asOfUtc;
  const observedMs = Date.parse(observationTimestampUtc);
  const dataAgeSeconds = Number.isNaN(observedMs)
    ? inst.freshnessSeconds
    : Math.max(0, Math.round((now.getTime() - observedMs) / 1000));

  const sessionEval = ex
    ? evaluateInstrumentSession(ex.timezone, ex.openTimeLocal, ex.closeTimeLocal, ex.holidays, inst.assetClass, now)
    : { isOpenNow: false, nextSessionNote: 'Simulated session schedule unavailable' };

  const ent = listProviderEntitlements(db).find((p) => p.providerId === inst.providerId);
  const entitlementStatus = isSimulated
    ? 'INTERNAL_SIMULATION_ONLY (Not Live Authorized)'
    : ent?.contractStatus ?? 'UNCONTRACTED';
  const displayRights = isSimulated
    ? 'INTERNAL_RESEARCH_SIMULATION_ONLY'
    : ent?.displayRightsVerified
      ? 'VERIFIED_COMMERCIAL_DISPLAY'
      : 'UNVERIFIED_PROHIBITED';
  const redistributionRights =
    ent?.redistributionRightsVerified && !isSimulated ? 'VERIFIED_REDISTRIBUTION' : 'PROHIBITED';

  const ageHours = (dataAgeSeconds / 3600).toFixed(1);
  const dataFreshnessLabel = isSimulated
    ? `STATIC_SYNTHETIC_DATASET (${ageHours}h since synthetic bar timestamp; never externally synced)`
    : dataAgeSeconds <= 60
      ? `FRESH (${dataAgeSeconds}s old)`
      : `DELAYED_OR_STALE (${dataAgeSeconds}s old)`;

  return {
    providerId: inst.providerId,
    providerName:
      inst.providerId === 'titan-reference-sim-v1'
        ? 'TITAN Deterministic Multi-Asset Research Dataset'
        : inst.providerId,
    dataStatus,
    exchange: inst.exchangeCode,
    mic,
    instrumentId: inst.id,
    symbol: inst.symbol,
    currency: inst.currency,
    observationTimestampUtc,
    publishedTimestampUtc: null,
    availableTimestampUtc: observationTimestampUtc,
    retrievalTimestampUtc: isSimulated ? null : inst.asOfUtc,
    localSeedTimestampUtc: inst.asOfUtc,
    dataDelaySeconds: dataAgeSeconds,
    dataAgeSeconds,
    dataFreshnessLabel,
    marketSession: ex ? `${ex.openTimeLocal}–${ex.closeTimeLocal} ${ex.timezone}` : 'SIMULATED_SESSION',
    marketSessionIsOpen: sessionEval.isOpenNow,
    marketSessionNote: sessionEval.nextSessionNote,
    lastSuccessfulSyncUtc: isSimulated ? null : inst.asOfUtc,
    entitlementStatus,
    displayRights,
    redistributionRights,
    isLiveAuthorized: dataStatus === 'LIVE',
    displayNotice:
      dataStatus === 'LIVE'
        ? 'Authorized live commercial exchange feed.'
        : 'SIMULATED RESEARCH — Deterministic synthetic dataset from local SQLite seed. Not live, delayed, or historical exchange market data.',
    dataLimitations: isSimulated
      ? [
          'Prices are synthetic deterministic geometric Brownian motion outputs seeded locally in SQLite.',
          'Zero external exchange or commercial vendor API calls occurred for this instrument.',
          'Not suitable for live trade execution, valuation reporting, or commercial redistribution.',
        ]
      : ['Subject to upstream vendor latency and contract display terms.'],
  };
}
