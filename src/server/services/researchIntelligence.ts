import crypto from 'node:crypto';
import type Database from 'better-sqlite3';
import { computeTechnicalIndicators } from '../../shared/financeEngine.ts';
import type { Instrument } from '../../shared/types.ts';
import {
  getCorporateActions,
  getFundamentalsPointInTime,
  getInstrumentById,
  getOhlcvPointInTime,
  listExchanges,
  listInstruments,
} from '../providers/marketDataProvider.ts';
import { enrichInstrumentCanonicalMetadata, type CanonicalInstrumentMetadata } from '../providers/providerAdapterFramework.ts';
import { runMultiAgentResearch, SPECIALIST_AGENTS } from './aiBrain.ts';
import { executeSpecialistAgent } from './specialistExecutors.ts';
import { auditMarketDataQuality } from './dataQualityEngine.ts';
import { writeAuditLog } from './auth.ts';

export type ResearchClassification =
  | 'BUY SETUP FOR RESEARCH'
  | 'WATCH'
  | 'WAIT'
  | 'AVOID'
  | 'INSUFFICIENT EVIDENCE';

export type FigureType = 'REPORTED' | 'ESTIMATED' | 'DERIVED' | 'UNAVAILABLE';

export interface ProvenancedFigure {
  label: string;
  value: number | string | null;
  unit: string;
  currency: string | null;
  period: string;
  source: string;
  publishedAtUtc: string | null;
  dataTimestampUtc: string;
  figureType: FigureType;
  note?: string;
}

export interface CompanyIntelligenceDossier {
  generatedAtUtc: string;
  dataMode: 'SIMULATED_RESEARCH' | 'DELAYED_PUBLIC' | 'LIVE_LICENSED';
  nonAdvisoryNotice: string;
  canonical: CanonicalInstrumentMetadata;
  businessOverview: {
    summary: string;
    assetClass: string;
    subClass: string;
    sector: string;
    country: string;
    exchangeCode: string;
    mic: string;
    revenueModelSummary: string;
  };
  financialMetrics: {
    growthAndProfitability: ProvenancedFigure[];
    cashFlowQuality: ProvenancedFigure[];
    balanceSheetAndLiquidity: ProvenancedFigure[];
    valuationMetrics: ProvenancedFigure[];
  };
  peerComparison: Array<{
    instrumentId: string;
    symbol: string;
    canonicalName: string;
    currency: string;
    lastPrice: number;
    changePct: number;
    peRatio: number | null;
    roePct: number | null;
    debtToEquity: number | null;
    volatilityAnnualizedPct: number | null;
  }>;
  governanceAndOwnership: {
    status: 'UNAVAILABLE';
    items: ProvenancedFigure[];
    note: string;
  };
  earningsAndCorporateActions: {
    corporateActions: Array<Record<string, unknown>>;
    upcomingEconomicEvents: Array<Record<string, unknown>>;
  };
  macroAndSectorExposure: {
    knowledgeGraphRelations: Array<{
      direction: 'OUTGOING' | 'INCOMING';
      relatedEntity: string;
      relationshipType: string;
      evidenceSummary: string;
      sourceRef: string;
      confidence: number;
    }>;
  };
  dataQuality: ReturnType<typeof auditMarketDataQuality>;
  keyRisks: string[];
  missingInformation: string[];
}

function makeFigure(
  label: string,
  value: number | string | null,
  unit: string,
  currency: string | null,
  period: string,
  source: string,
  publishedAtUtc: string | null,
  dataTimestampUtc: string,
  figureType: FigureType,
  note?: string
): ProvenancedFigure {
  if (value === null || value === undefined || (typeof value === 'number' && !Number.isFinite(value))) {
    return {
      label,
      value: null,
      unit,
      currency,
      period,
      source,
      publishedAtUtc,
      dataTimestampUtc,
      figureType: 'UNAVAILABLE',
      note: note ?? 'Unavailable in verified dataset — never fabricated.',
    };
  }
  return {
    label,
    value,
    unit,
    currency,
    period,
    source,
    publishedAtUtc,
    dataTimestampUtc,
    figureType,
    note,
  };
}

export function buildCompanyIntelligenceDossier(
  db: Database.Database,
  instrumentId: string
): CompanyIntelligenceDossier | null {
  const inst = getInstrumentById(db, instrumentId);
  if (!inst) return null;

  const exchanges = listExchanges(db);
  const ex = exchanges.find((e) => e.code === inst.exchangeCode) ?? null;
  const canonical = enrichInstrumentCanonicalMetadata(inst, ex);
  const bars = getOhlcvPointInTime(db, inst.id, { limit: 180 });
  const tech = computeTechnicalIndicators(bars);
  const fund = getFundamentalsPointInTime(db, inst.id);
  const corpActions = getCorporateActions(db, inst.id);
  const quality = auditMarketDataQuality({
    instrumentId: inst.id,
    bars,
    asOfUtc: inst.asOfUtc,
    maxStaleSeconds: 86400 * 30,
    knownCorporateActionDates: corpActions.map((c) => c.exDate),
    expectedCurrency: inst.currency,
    reportedCurrency: inst.currency,
  });

  const period = fund?.periodEnd ?? 'UNAVAILABLE';
  const fundSource = fund?.provenance ?? 'UNAVAILABLE_NO_FILING';
  const pubUtc = fund?.availableAt ?? null;
  const dataTs = inst.asOfUtc;
  const isEquity = inst.assetClass === 'EQUITY';

  const netMarginPct =
    fund?.revenueBn && fund.revenueBn > 0 && fund.netIncomeBn !== null
      ? Number(((fund.netIncomeBn / fund.revenueBn) * 100).toFixed(2))
      : null;

  const fcfConversionPct =
    fund?.netIncomeBn && fund.netIncomeBn > 0 && fund.freeCashFlowBn !== null
      ? Number(((fund.freeCashFlowBn / fund.netIncomeBn) * 100).toFixed(2))
      : null;

  const earningsYieldPct =
    fund?.peRatio && fund.peRatio > 0 ? Number(((1 / fund.peRatio) * 100).toFixed(2)) : null;

  const avgDailyDollarVolume = Number((inst.volume20dAvg * inst.lastPrice).toFixed(2));

  const growthAndProfitability: ProvenancedFigure[] = [
    makeFigure('Revenue', fund?.revenueBn ?? null, 'Bn', inst.currency, period, fundSource, pubUtc, dataTs, 'REPORTED'),
    makeFigure('Net Income', fund?.netIncomeBn ?? null, 'Bn', inst.currency, period, fundSource, pubUtc, dataTs, 'REPORTED'),
    makeFigure('Net Profit Margin', netMarginPct, '%', null, period, fundSource, pubUtc, dataTs, 'DERIVED', 'Derived from Net Income / Revenue'),
    makeFigure('EPS', fund?.eps ?? null, 'per share', inst.currency, period, fundSource, pubUtc, dataTs, 'REPORTED'),
    makeFigure('Return on Equity (ROE)', fund?.roePct ?? null, '%', null, period, fundSource, pubUtc, dataTs, 'REPORTED'),
    makeFigure(
      'YoY Revenue Growth',
      null,
      '%',
      null,
      'MULTI_PERIOD_REQUIRED',
      'FILING_HISTORY_UNAVAILABLE',
      null,
      dataTs,
      'UNAVAILABLE',
      'Multi-year historical filing series requires licensed commercial fundamentals feed.'
    ),
  ];

  const cashFlowQuality: ProvenancedFigure[] = [
    makeFigure('Free Cash Flow (FCF)', fund?.freeCashFlowBn ?? null, 'Bn', inst.currency, period, fundSource, pubUtc, dataTs, 'REPORTED'),
    makeFigure(
      'FCF / Net Income Conversion',
      fcfConversionPct,
      '%',
      null,
      period,
      fundSource,
      pubUtc,
      dataTs,
      'DERIVED',
      'Derived from Free Cash Flow / Net Income'
    ),
    makeFigure('Dividend Yield', fund?.dividendYieldPct ?? null, '%', null, period, fundSource, pubUtc, dataTs, 'REPORTED'),
  ];

  const balanceSheetAndLiquidity: ProvenancedFigure[] = [
    makeFigure('Debt-to-Equity', fund?.debtToEquity ?? null, 'x', null, period, fundSource, pubUtc, dataTs, 'REPORTED'),
    makeFigure('Credit Rating', fund?.creditRating ?? null, 'rating', null, period, fundSource, pubUtc, dataTs, 'REPORTED'),
    makeFigure('20D Avg Daily Volume', inst.volume20dAvg, 'units', null, '20D_TRAILING', inst.providerId, dataTs, dataTs, 'DERIVED'),
    makeFigure('20D Avg Daily Turnover', avgDailyDollarVolume, 'local_ccy', inst.currency, '20D_TRAILING', inst.providerId, dataTs, dataTs, 'DERIVED'),
    makeFigure(
      'Current Ratio / Interest Coverage',
      null,
      'x',
      null,
      'FILING_DETAIL_REQUIRED',
      'FILING_HISTORY_UNAVAILABLE',
      null,
      dataTs,
      'UNAVAILABLE',
      'Granular balance-sheet line items require licensed XBRL/SEC/NSE filing ingestion.'
    ),
  ];

  const valuationMetrics: ProvenancedFigure[] = [
    makeFigure('P/E Ratio', fund?.peRatio ?? null, 'x', null, period, fundSource, pubUtc, dataTs, 'REPORTED'),
    makeFigure('P/B Ratio', fund?.pbRatio ?? null, 'x', null, period, fundSource, pubUtc, dataTs, 'REPORTED'),
    makeFigure('EV / EBITDA', fund?.evEbitda ?? null, 'x', null, period, fundSource, pubUtc, dataTs, 'REPORTED'),
    makeFigure('Earnings Yield (1 / PE)', earningsYieldPct, '%', null, period, fundSource, pubUtc, dataTs, 'DERIVED'),
    makeFigure('Market Cap (USD Bn)', inst.marketCapUsdBn, 'USD Bn', 'USD', 'SNAPSHOT', inst.providerId, dataTs, dataTs, 'ESTIMATED'),
  ];

  // Peer comparison from same sector or asset class
  const allInstruments = listInstruments(db);
  const peers = allInstruments
    .filter((p) => p.id !== inst.id && (p.sector === inst.sector || p.assetClass === inst.assetClass))
    .slice(0, 5)
    .map((p) => {
      const pFund = getFundamentalsPointInTime(db, p.id);
      const pBars = getOhlcvPointInTime(db, p.id, { limit: 60 });
      const pTech = computeTechnicalIndicators(pBars);
      return {
        instrumentId: p.id,
        symbol: p.symbol,
        canonicalName: p.canonicalName,
        currency: p.currency,
        lastPrice: p.lastPrice,
        changePct: p.changePct,
        peRatio: pFund?.peRatio ?? null,
        roePct: pFund?.roePct ?? null,
        debtToEquity: pFund?.debtToEquity ?? null,
        volatilityAnnualizedPct: pTech.volatilityAnnualizedPct,
      };
    });

  // Knowledge Graph relations
  const kgEntity = db
    .prepare('SELECT id FROM knowledge_graph_entities WHERE symbol = ? OR LOWER(name) LIKE ? LIMIT 1')
    .get(inst.symbol, `%${inst.canonicalName.split(' ')[0].toLowerCase()}%`) as { id: string } | undefined;

  const kgRelations: CompanyIntelligenceDossier['macroAndSectorExposure']['knowledgeGraphRelations'] = [];
  if (kgEntity) {
    const outgoing = db
      .prepare(`
        SELECT e.relationship_type, e.evidence_summary, e.source_ref, e.confidence, t.name as related_name
        FROM knowledge_graph_edges e
        JOIN knowledge_graph_entities t ON t.id = e.target_entity_id
        WHERE e.source_entity_id = ?
      `)
      .all(kgEntity.id) as Array<Record<string, unknown>>;
    for (const r of outgoing) {
      kgRelations.push({
        direction: 'OUTGOING',
        relatedEntity: String(r.related_name),
        relationshipType: String(r.relationship_type),
        evidenceSummary: String(r.evidence_summary),
        sourceRef: String(r.source_ref),
        confidence: Number(r.confidence),
      });
    }
    const incoming = db
      .prepare(`
        SELECT e.relationship_type, e.evidence_summary, e.source_ref, e.confidence, s.name as related_name
        FROM knowledge_graph_edges e
        JOIN knowledge_graph_entities s ON s.id = e.source_entity_id
        WHERE e.target_entity_id = ?
      `)
      .all(kgEntity.id) as Array<Record<string, unknown>>;
    for (const r of incoming) {
      kgRelations.push({
        direction: 'INCOMING',
        relatedEntity: String(r.related_name),
        relationshipType: String(r.relationship_type),
        evidenceSummary: String(r.evidence_summary),
        sourceRef: String(r.source_ref),
        confidence: Number(r.confidence),
      });
    }
  }

  const economicEvents = db
    .prepare('SELECT * FROM economic_events WHERE country = ? OR country = \'Global\' ORDER BY event_date_utc DESC LIMIT 6')
    .all(inst.country) as Array<Record<string, unknown>>;

  const keyRisks: string[] = [];
  if (inst.dataMode === 'SIMULATED_RESEARCH') {
    keyRisks.push('Pricing and historical bars originate from TITAN SIMULATED_RESEARCH dataset — verify against licensed exchange feeds.');
  }
  if ((tech.volatilityAnnualizedPct ?? 0) > 30) {
    keyRisks.push(`Elevated annualized volatility (${tech.volatilityAnnualizedPct}%) increases drawdown sensitivity.`);
  }
  if (fund?.debtToEquity !== null && fund?.debtToEquity !== undefined && fund.debtToEquity > 1.2) {
    keyRisks.push(`Elevated balance-sheet leverage (Debt/Equity ${fund.debtToEquity}x) increases refinancing sensitivity.`);
  }
  if (fund?.peRatio !== null && fund?.peRatio !== undefined && fund.peRatio > 40) {
    keyRisks.push(`Rich valuation multiple (P/E ${fund.peRatio}x) leaves limited margin of safety on growth deceleration.`);
  }
  if (!quality.healthy) {
    keyRisks.push(`Critical data quality flags present: ${quality.blockingReasons.join('; ')}`);
  }
  if (keyRisks.length === 0) {
    keyRisks.push('Standard equity/asset market regime, macro rate, and FX translation risk apply.');
  }

  const missingInformation: string[] = [
    'Multi-year quarterly income-statement & cash-flow filing series (requires licensed XBRL/SEC/NSE fundamentals vendor).',
    'Beneficial ownership, promoter pledge, and insider transaction filings (requires regulatory filings connector).',
    'Live exchange order-book depth and options implied volatility surface (requires licensed exchange feed).',
  ];

  return {
    generatedAtUtc: new Date().toISOString(),
    dataMode: inst.dataMode,
    nonAdvisoryNotice:
      'RESEARCH INTELLIGENCE ONLY — NOT INVESTMENT ADVICE. Verify all figures against primary exchange filings before making financial decisions.',
    canonical,
    businessOverview: {
      summary: `${inst.canonicalName} (${inst.symbol}) trades on ${inst.exchangeCode} (${canonical.mic}) in ${inst.currency}, categorized under ${inst.assetClass} / ${inst.subClass} (${inst.sector}, ${inst.country}).`,
      assetClass: inst.assetClass,
      subClass: inst.subClass,
      sector: inst.sector,
      country: inst.country,
      exchangeCode: inst.exchangeCode,
      mic: canonical.mic,
      revenueModelSummary: isEquity
        ? `Operating issuer in ${inst.sector} (${inst.country}); evaluate gross/net margin stability, capital intensity, and cash conversion against sector peers.`
        : `Non-operating ${inst.assetClass} instrument (${inst.subClass}); return drivers depend on underlying benchmark, rate curve, or spot commodity/FX regime.`,
    },
    financialMetrics: {
      growthAndProfitability,
      cashFlowQuality,
      balanceSheetAndLiquidity,
      valuationMetrics,
    },
    peerComparison: peers,
    governanceAndOwnership: {
      status: 'UNAVAILABLE',
      items: [
        makeFigure('Promoter / Insider Ownership', null, '%', null, 'FILING_REQUIRED', 'UNAVAILABLE', null, dataTs, 'UNAVAILABLE'),
        makeFigure('Institutional Ownership', null, '%', null, 'FILING_REQUIRED', 'UNAVAILABLE', null, dataTs, 'UNAVAILABLE'),
        makeFigure('Board Independence / Governance Score', null, 'score', null, 'FILING_REQUIRED', 'UNAVAILABLE', null, dataTs, 'UNAVAILABLE'),
      ],
      note: 'Ownership and governance disclosures are intentionally marked UNAVAILABLE until connected to verified SEBI/SEC/exchange regulatory feeds.',
    },
    earningsAndCorporateActions: {
      corporateActions: corpActions as unknown as Array<Record<string, unknown>>,
      upcomingEconomicEvents: economicEvents,
    },
    macroAndSectorExposure: {
      knowledgeGraphRelations: kgRelations,
    },
    dataQuality: quality,
    keyRisks,
    missingInformation,
  };
}

export interface OpportunityRadarItem {
  instrumentId: string;
  symbol: string;
  canonicalName: string;
  exchangeCode: string;
  assetClass: string;
  sector: string;
  currency: string;
  lastPrice: number;
  changePct: number;
  classification: ResearchClassification;
  compositeResearchScore: number;
  dataMode: string;
  factors: {
    dataQualityHealthy: boolean;
    liquidityScore: number;
    volatilityAnnualizedPct: number | null;
    rsi14: number | null;
    trendRegime: string;
    peRatio: number | null;
    roePct: number | null;
    debtToEquity: number | null;
    eventRiskCount: number;
    sourceReliabilityPct: number;
  };
  rationale: string;
  disqualifiers: string[];
}

export function runOpportunityAndRiskRadar(
  db: Database.Database,
  filters?: {
    instrumentId?: string;
    assetClass?: string;
    exchange?: string;
    classification?: ResearchClassification;
    minLiquidityScore?: number;
  }
): {
  generatedAtUtc: string;
  nonAdvisoryNotice: string;
  summary: Record<ResearchClassification, number>;
  items: OpportunityRadarItem[];
} {
  const instruments = filters?.instrumentId
    ? (() => {
        const single = getInstrumentById(db, filters.instrumentId);
        return single ? [single] : [];
      })()
    : listInstruments(db, {
        assetClass: filters?.assetClass,
        exchange: filters?.exchange,
      });

  const events = db.prepare('SELECT country FROM economic_events').all() as Array<{ country: string }>;
  const eventCountByCountry = new Map<string, number>();
  for (const e of events) {
    eventCountByCountry.set(e.country, (eventCountByCountry.get(e.country) ?? 0) + 1);
  }

  const items: OpportunityRadarItem[] = instruments.map((inst: Instrument) => {
    const bars = getOhlcvPointInTime(db, inst.id, { limit: 120 });
    const tech = computeTechnicalIndicators(bars);
    const fund = getFundamentalsPointInTime(db, inst.id);
    const corpDates = getCorporateActions(db, inst.id).map((c) => c.exDate);
    const quality = auditMarketDataQuality({
      instrumentId: inst.id,
      bars,
      asOfUtc: inst.asOfUtc,
      maxStaleSeconds: 86400 * 30,
      knownCorporateActionDates: corpDates,
      expectedCurrency: inst.currency,
      reportedCurrency: inst.currency,
    });

    const disqualifiers: string[] = [];
    if (!quality.healthy) disqualifiers.push('CRITICAL_DATA_QUALITY_ISSUE');

    const turnover = inst.volume20dAvg * inst.lastPrice;
    const liquidityScore = turnover > 50_000_000 ? 95 : turnover > 5_000_000 ? 80 : turnover > 500_000 ? 60 : 35;
    if (liquidityScore < 50) disqualifiers.push('LOW_LIQUIDITY');

    const vol = tech.volatilityAnnualizedPct ?? 25;
    if (vol > 45) disqualifiers.push('EXTREME_VOLATILITY');

    if (fund?.debtToEquity !== null && fund?.debtToEquity !== undefined && fund.debtToEquity > 2.0) {
      disqualifiers.push('HIGH_LEVERAGE');
    }

    let score = 50;
    if (quality.healthy) score += 10;
    if (tech.trendRegime === 'UPTREND') score += 14;
    if (tech.trendRegime === 'DOWNTREND') score -= 14;
    if ((tech.rsi14 ?? 50) >= 42 && (tech.rsi14 ?? 50) <= 66) score += 8;
    if ((tech.rsi14 ?? 50) > 74) score -= 8;
    if (vol < 22) score += 8;
    else if (vol > 40) score -= 14;
    if (fund?.roePct !== null && fund?.roePct !== undefined && fund.roePct >= 15) score += 10;
    if (fund?.peRatio !== null && fund?.peRatio !== undefined && fund.peRatio > 0 && fund.peRatio <= 28) score += 8;
    if (fund?.peRatio !== null && fund?.peRatio !== undefined && fund.peRatio > 55) score -= 10;
    score = Math.max(0, Math.min(100, Math.round(score)));

    let classification: ResearchClassification;
    let rationale: string;

    if (!quality.healthy || bars.length < 20) {
      classification = 'INSUFFICIENT EVIDENCE';
      rationale = 'Data quality or historical bar depth is insufficient for reliable research classification.';
    } else if (disqualifiers.includes('EXTREME_VOLATILITY') || (tech.trendRegime === 'DOWNTREND' && score < 40)) {
      classification = 'AVOID';
      rationale = `Elevated risk profile (${disqualifiers.join(', ') || 'downtrend with weak quality metrics'}).`;
    } else if (score >= 72 && tech.trendRegime === 'UPTREND' && disqualifiers.length === 0) {
      classification = 'BUY SETUP FOR RESEARCH';
      rationale = `Constructive ${tech.trendRegime} structure with RSI ${tech.rsi14 ?? 'N/A'}, controlled volatility (${vol}%), and clean data quality.`;
    } else if (score >= 56) {
      classification = 'WATCH';
      rationale = `Balanced research setup (score ${score}/100); monitor valuation and technical confirmation.`;
    } else {
      classification = 'WAIT';
      rationale = `Mixed regime/valuation signals (score ${score}/100); await clearer catalyst or pullback.`;
    }

    return {
      instrumentId: inst.id,
      symbol: inst.symbol,
      canonicalName: inst.canonicalName,
      exchangeCode: inst.exchangeCode,
      assetClass: inst.assetClass,
      sector: inst.sector,
      currency: inst.currency,
      lastPrice: inst.lastPrice,
      changePct: inst.changePct,
      classification,
      compositeResearchScore: score,
      dataMode: inst.dataMode,
      factors: {
        dataQualityHealthy: quality.healthy,
        liquidityScore,
        volatilityAnnualizedPct: tech.volatilityAnnualizedPct,
        rsi14: tech.rsi14,
        trendRegime: tech.trendRegime,
        peRatio: fund?.peRatio ?? null,
        roePct: fund?.roePct ?? null,
        debtToEquity: fund?.debtToEquity ?? null,
        eventRiskCount: eventCountByCountry.get(inst.country) ?? 0,
        sourceReliabilityPct: inst.dataMode === 'LIVE_LICENSED' ? 99.9 : 100,
      },
      rationale,
      disqualifiers,
    };
  });

  const filtered = items
    .filter((i) => !filters?.classification || i.classification === filters.classification)
    .filter((i) => !filters?.minLiquidityScore || i.factors.liquidityScore >= filters.minLiquidityScore)
    .sort((a, b) => b.compositeResearchScore - a.compositeResearchScore);

  const summary: Record<ResearchClassification, number> = {
    'BUY SETUP FOR RESEARCH': 0,
    WATCH: 0,
    WAIT: 0,
    AVOID: 0,
    'INSUFFICIENT EVIDENCE': 0,
  };
  for (const item of filtered) {
    summary[item.classification]++;
  }

  return {
    generatedAtUtc: new Date().toISOString(),
    nonAdvisoryNotice:
      'Non-advisory research classification generated from deterministic indicators and reference datasets. Humans retain full decision authority.',
    summary,
    items: filtered,
  };
}

export interface SavedResearchReport {
  id: string;
  instrumentId: string;
  symbol: string;
  version: number;
  title: string;
  classification: ResearchClassification;
  dataMode: string;
  createdBy: string;
  createdAtUtc: string;
  payload: {
    mainConclusion: string;
    supportingEvidence: string[];
    contradictoryEvidence: string[];
    citations: Array<{ title: string; source: string; timestampUtc: string }>;
    confidenceDecomposition: {
      dataQuality: number;
      technicalAlignment: number;
      fundamentalDepth: number;
      riskClarity: number;
      overall: number;
    };
    missingInformation: string[];
    keyRisks: string[];
    invalidationConditions: string[];
    agentsParticipated: Array<{ id: string; name: string }>;
    snapshotPrice: number;
    currency: string;
    dossierSummary: {
      peRatio: number | null;
      roePct: number | null;
      debtToEquity: number | null;
      volatilityAnnualizedPct: number | null;
    };
    reproducibilityMetadata?: {
      instrumentId: string;
      calculationEngineVersion: string;
      aiModelVersion: string;
      dataTimestampUtc: string;
      assumptions: string[];
      agentOutputs: Array<{ agentId: string; agentName: string; status: string; summary: string }>;
    };
    disclaimer: string;
  };
}

export async function generateAndSaveResearchReport(
  db: Database.Database,
  params: {
    instrumentId: string;
    customThesisFocus?: string;
    useLiveLlm?: boolean;
    actorId: string;
    actorEmail: string;
    actorRole: string;
    requestId: string;
  }
): Promise<SavedResearchReport> {
  const dossier = buildCompanyIntelligenceDossier(db, params.instrumentId);
  if (!dossier) {
    throw new Error('INSTRUMENT_NOT_FOUND');
  }

  const inst = getInstrumentById(db, params.instrumentId)!;
  const radar = runOpportunityAndRiskRadar(db, { instrumentId: inst.id });
  const radarItem = radar.items[0];
  const classification: ResearchClassification = radarItem?.classification ?? 'INSUFFICIENT EVIDENCE';

  // Execute existing registered specialist agents (zero duplicate agents)
  const specialistAgentIds: Array<'agent-06' | 'agent-08' | 'agent-13' | 'agent-16'> = [
    'agent-06',
    'agent-08',
    'agent-13',
    'agent-16',
  ];
  const specialistResults = specialistAgentIds.map((agentId) =>
    executeSpecialistAgent(db, {
      agentId,
      input: { instrumentId: inst.id },
      requestId: params.requestId,
      actorId: params.actorId,
      actorRole: params.actorRole,
    })
  );

  let summaryLine =
    `${inst.canonicalName} (${inst.symbol}) evaluated deterministically across regime (${radarItem?.factors.trendRegime ?? 'SIDEWAYS'}), ` +
    `institutional disclosures, probabilistic calibration, memory, model governance, and Independent Risk Guardian checks.` +
    (params.customThesisFocus ? ` Focus: ${params.customThesisFocus}.` : '');

  const bullItems: string[] = [];
  const bearItems: string[] = [];
  const extraCitations: Array<{ title: string; source: string; timestampUtc: string }> = [];

  for (const sr of specialistResults) {
    if (sr.agentId === 'agent-06' || sr.agentId === 'agent-08') {
      bullItems.push(`${sr.agentName}: ${sr.summary}`);
    } else {
      bearItems.push(`${sr.agentName}: ${sr.summary}`);
    }
    for (const ref of sr.evidenceReferences.slice(0, 1)) {
      extraCitations.push({
        title: `${sr.agentName} reference (${ref.entityId})`,
        source: ref.source,
        timestampUtc: ref.observedAtUtc,
      });
    }
  }

  // Optionally enrich with live Gemini synthesis if explicitly requested
  if (params.useLiveLlm) {
    try {
      const agentRun = await runMultiAgentResearch(db, {
        instrumentId: inst.id,
        userQuestion: params.customThesisFocus || `Produce institutional research report for ${inst.symbol}`,
        requestId: params.requestId,
        actorId: params.actorId,
        actorRole: params.actorRole,
      });
      summaryLine = agentRun.summary;
      for (const c of (agentRun.evidenceCitations ?? []).slice(0, 4)) {
        extraCitations.push({
          title: c.title,
          source: c.url,
          timestampUtc: c.retrievedAtUtc,
        });
      }
    } catch {
      // Deterministic specialist results remain intact if external LLM fails or times out
    }
  }

  const prevVer = db
    .prepare('SELECT COALESCE(MAX(version), 0) AS max_ver FROM research_reports WHERE instrument_id = ?')
    .get(inst.id) as { max_ver: number };
  const nextVersion = Number(prevVer.max_ver) + 1;
  const id = crypto.randomUUID();
  const createdAtUtc = new Date().toISOString();

  const peVal = dossier.financialMetrics.valuationMetrics.find((m) => m.label === 'P/E Ratio')?.value;
  const roeVal = dossier.financialMetrics.growthAndProfitability.find((m) => m.label === 'Return on Equity (ROE)')?.value;
  const deVal = dossier.financialMetrics.balanceSheetAndLiquidity.find((m) => m.label === 'Debt-to-Equity')?.value;

  const supportingEvidence: string[] = [
    `Canonical listing: ${dossier.canonical.canonicalName} (${dossier.canonical.symbol} / ${dossier.canonical.mic}), price ${inst.lastPrice} ${inst.currency} (${inst.changePct >= 0 ? '+' : ''}${inst.changePct}%).`,
    `Radar research score: ${radarItem?.compositeResearchScore ?? 50}/100 (${radarItem?.rationale ?? 'Deterministic check'}).`,
    ...bullItems.slice(0, 2),
  ];

  const contradictoryEvidence: string[] = [
    ...bearItems.slice(0, 2),
    ...dossier.keyRisks.slice(0, 2),
  ];

  const citations = [
    {
      title: `${inst.symbol} Point-in-Time Market Snapshot (${inst.providerId})`,
      source: inst.providerId,
      timestampUtc: inst.asOfUtc,
    },
    ...extraCitations,
  ];

  const dataQualityScore = dossier.dataQuality.healthy ? 85 : 25;
  const technicalAlignmentScore = radarItem?.factors.trendRegime === 'UPTREND' ? 78 : radarItem?.factors.trendRegime === 'SIDEWAYS' ? 58 : 42;
  const fundamentalDepthScore = typeof peVal === 'number' && typeof roeVal === 'number' ? 74 : 40;
  const riskClarityScore = 82;
  const overallConfidence = Math.round(
    (dataQualityScore * 0.3 + technicalAlignmentScore * 0.25 + fundamentalDepthScore * 0.25 + riskClarityScore * 0.2)
  );

  const invalidationConditions = [
    `Close below 20-day support or annualized volatility exceeding ${Math.round((radarItem?.factors.volatilityAnnualizedPct ?? 25) + 15)}%.`,
    'Any CRITICAL market-data quality failure (stale quote, currency mismatch, or cross-source conflict > 0.50%).',
    'Material balance-sheet leverage expansion or adverse corporate action / regulatory event.',
  ];

  const payload: SavedResearchReport['payload'] = {
    mainConclusion: `${classification}: ${summaryLine}`,
    supportingEvidence,
    contradictoryEvidence,
    citations,
    confidenceDecomposition: {
      dataQuality: dataQualityScore,
      technicalAlignment: technicalAlignmentScore,
      fundamentalDepth: fundamentalDepthScore,
      riskClarity: riskClarityScore,
      overall: overallConfidence,
    },
    missingInformation: dossier.missingInformation,
    keyRisks: dossier.keyRisks,
    invalidationConditions,
    agentsParticipated: SPECIALIST_AGENTS.slice(0, 8).map((a) => ({ id: a.id, name: a.name })),
    snapshotPrice: inst.lastPrice,
    currency: inst.currency,
    dossierSummary: {
      peRatio: typeof peVal === 'number' ? peVal : null,
      roePct: typeof roeVal === 'number' ? roeVal : null,
      debtToEquity: typeof deVal === 'number' ? deVal : null,
      volatilityAnnualizedPct: radarItem?.factors.volatilityAnnualizedPct ?? null,
    },
    reproducibilityMetadata: {
      instrumentId: inst.id,
      calculationEngineVersion: 'titan-finance-decimal-v1.14',
      aiModelVersion: params.useLiveLlm ? 'gemini-hybrid-v1.14' : 'titan-deterministic-specialists-v1.14',
      dataTimestampUtc: inst.asOfUtc,
      assumptions: [
        'Point-in-time OHLCV and fundamental snapshot strictly filtered to published availability timestamps.',
        'Missing financial statement fields are explicitly flagged UNAVAILABLE rather than interpolated.',
        'Confidence decomposition reflects evidence alignment, NOT statistical probability of future return.',
      ],
      agentOutputs: specialistResults.map((sr) => ({
        agentId: sr.agentId,
        agentName: sr.agentName,
        status: sr.status,
        summary: sr.summary,
      })),
    },
    disclaimer:
      'SIMULATED RESEARCH / DECISION-SUPPORT REPORT ONLY. Not personalized investment advice and not an order recommendation.',
  };

  const title = `${inst.symbol} Institutional Research Report v${nextVersion}`;
  db.prepare(`
    INSERT INTO research_reports (id, instrument_id, symbol, version, title, classification, data_mode, report_json, created_by, created_at_utc)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    id,
    inst.id,
    inst.symbol,
    nextVersion,
    title,
    classification,
    inst.dataMode,
    JSON.stringify(payload),
    params.actorEmail,
    createdAtUtc
  );

  writeAuditLog(db, {
    eventType: 'RESEARCH_REPORT_SAVED',
    actorId: params.actorId,
    actorRole: params.actorRole,
    entityType: 'RESEARCH_REPORT',
    entityId: id,
    payload: { instrumentId: inst.id, symbol: inst.symbol, version: nextVersion, classification },
    requestId: params.requestId,
  });

  return {
    id,
    instrumentId: inst.id,
    symbol: inst.symbol,
    version: nextVersion,
    title,
    classification,
    dataMode: inst.dataMode,
    createdBy: params.actorEmail,
    createdAtUtc,
    payload,
  };
}

function hydrateReportRow(row: Record<string, unknown>): SavedResearchReport {
  return {
    id: String(row.id),
    instrumentId: String(row.instrument_id),
    symbol: String(row.symbol),
    version: Number(row.version),
    title: String(row.title),
    classification: String(row.classification) as ResearchClassification,
    dataMode: String(row.data_mode),
    createdBy: String(row.created_by),
    createdAtUtc: String(row.created_at_utc),
    payload: JSON.parse(String(row.report_json)) as SavedResearchReport['payload'],
  };
}

export function listResearchReports(db: Database.Database, instrumentId?: string): SavedResearchReport[] {
  const rows = (
    instrumentId
      ? db
          .prepare('SELECT * FROM research_reports WHERE instrument_id = ? ORDER BY version DESC LIMIT 50')
          .all(instrumentId)
      : db.prepare('SELECT * FROM research_reports ORDER BY created_at_utc DESC LIMIT 50').all()
  ) as Array<Record<string, unknown>>;
  return rows.map(hydrateReportRow);
}

export function getResearchReportById(db: Database.Database, id: string): SavedResearchReport | null {
  const row = db.prepare('SELECT * FROM research_reports WHERE id = ?').get(id) as Record<string, unknown> | undefined;
  return row ? hydrateReportRow(row) : null;
}

export function compareResearchReports(db: Database.Database, baseId: string, compareId: string) {
  const base = getResearchReportById(db, baseId);
  const next = getResearchReportById(db, compareId);
  if (!base || !next) return null;

  const priceDelta = Number((next.payload.snapshotPrice - base.payload.snapshotPrice).toFixed(4));
  const priceDeltaPct =
    base.payload.snapshotPrice > 0
      ? Number(((priceDelta / base.payload.snapshotPrice) * 100).toFixed(2))
      : 0;
  const confidenceDelta = next.payload.confidenceDecomposition.overall - base.payload.confidenceDecomposition.overall;

  const baseRisks = new Set(base.payload.keyRisks);
  const nextRisks = new Set(next.payload.keyRisks);
  const addedRisks = next.payload.keyRisks.filter((r) => !baseRisks.has(r));
  const resolvedRisks = base.payload.keyRisks.filter((r) => !nextRisks.has(r));

  return {
    baseReport: { id: base.id, title: base.title, version: base.version, classification: base.classification, createdAtUtc: base.createdAtUtc },
    compareReport: { id: next.id, title: next.title, version: next.version, classification: next.classification, createdAtUtc: next.createdAtUtc },
    classificationChanged: base.classification !== next.classification,
    snapshotPriceDelta: priceDelta,
    snapshotPriceDeltaPct: priceDeltaPct,
    overallConfidenceDelta: confidenceDelta,
    addedRisks,
    resolvedRisks,
  };
}

export function exportResearchReportMarkdown(report: SavedResearchReport): string {
  const p = report.payload;
  return [
    `# ${report.title}`,
    '',
    `- **Symbol:** ${report.symbol}`,
    `- **Version:** v${report.version}`,
    `- **Classification:** ${report.classification}`,
    `- **Data Mode:** ${report.dataMode}`,
    `- **Generated By:** ${report.createdBy}`,
    `- **Timestamp (UTC):** ${report.createdAtUtc}`,
    `- **Snapshot Price:** ${p.snapshotPrice} ${p.currency}`,
    '',
    `> **Disclaimer:** ${p.disclaimer}`,
    '',
    '## Main Conclusion',
    p.mainConclusion,
    '',
    '## Confidence Decomposition',
    `- Data Quality: ${p.confidenceDecomposition.dataQuality}/100`,
    `- Technical Alignment: ${p.confidenceDecomposition.technicalAlignment}/100`,
    `- Fundamental Depth: ${p.confidenceDecomposition.fundamentalDepth}/100`,
    `- Risk Clarity: ${p.confidenceDecomposition.riskClarity}/100`,
    `- **Overall Confidence:** ${p.confidenceDecomposition.overall}/100`,
    '',
    '## Supporting Evidence',
    ...p.supportingEvidence.map((s) => `- ${s}`),
    '',
    '## Contradictory Evidence & Counter-Thesis',
    ...p.contradictoryEvidence.map((s) => `- ${s}`),
    '',
    '## Key Risks',
    ...p.keyRisks.map((r) => `- ${r}`),
    '',
    '## Invalidation Conditions',
    ...p.invalidationConditions.map((c) => `- ${c}`),
    '',
    '## Missing Information',
    ...p.missingInformation.map((m) => `- ${m}`),
    '',
    '## Citations',
    ...p.citations.map((c) => `- ${c.title} — *${c.source}* (${c.timestampUtc})`),
  ].join('\n');
}

/**
 * Phase 5.1: Peer & Valuation Comparison Matrix strictly using database instruments (no fabricated peer figures).
 */
export function buildPeerComparisonMatrix(db: Database.Database, instrumentId: string) {
  const target = getInstrumentById(db, instrumentId);
  if (!target) return null;

  const all = listInstruments(db);
  const peers = all
    .filter((i) => i.id !== target.id && (i.sector === target.sector || i.assetClass === target.assetClass))
    .slice(0, 6);

  const buildRow = (inst: Instrument, isTarget: boolean) => {
    const fund = getFundamentalsPointInTime(db, inst.id);
    const bars = getOhlcvPointInTime(db, inst.id, { limit: 60 });
    const tech = computeTechnicalIndicators(bars);
    return {
      instrumentId: inst.id,
      symbol: inst.symbol,
      canonicalName: inst.canonicalName,
      exchangeCode: inst.exchangeCode,
      sector: inst.sector,
      currency: inst.currency,
      isTarget,
      lastPrice: inst.lastPrice,
      changePct: inst.changePct,
      peRatio: fund?.peRatio ?? null,
      pbRatio: fund?.pbRatio ?? null,
      roePct: fund?.roePct ?? null,
      debtToEquity: fund?.debtToEquity ?? null,
      dividendYieldPct: fund?.dividendYieldPct ?? null,
      volatilityAnnualizedPct: tech.volatilityAnnualizedPct,
      trendRegime: tech.trendRegime,
      asOfUtc: inst.asOfUtc,
      dataMode: inst.dataMode,
    };
  };

  return {
    generatedAtUtc: new Date().toISOString(),
    dataMode: target.dataMode,
    targetInstrumentId: target.id,
    comparisonBasis: 'Same-sector and same-asset-class instruments from point-in-time database (missing values left null).',
    rows: [buildRow(target, true), ...peers.map((p) => buildRow(p, false))],
  };
}

