import Decimal from 'decimal.js';
import { estimateCapitalGainsTax, REFERENCE_FX_TO_USD } from './financeEngine.ts';

export interface DigitalTwinHoldingInput {
  instrumentId: string;
  symbol: string;
  canonicalName: string;
  assetClass: string;
  sector: string;
  currency: string;
  quantity: number;
  avgCost: number;
  lastPrice: number;
}

export interface DigitalTwinScenarioInput {
  scenarioName: string;
  equityShockPct: number; // e.g., -10, -20, -30
  interestRateShockBps: number; // e.g., +150, -100
  inflationShockPct: number; // e.g., +2.5
  fxShockPctByCurrency?: Record<string, number>; // e.g., { INR: -8, EUR: -5 } (% change in currency vs USD)
  commodityShockPct?: number; // e.g., +20 or -15
  sectorShocksPct?: Record<string, number>; // e.g., { Technology: -18 }
  correlationBreakdownMultiplier?: number; // 1.0 (normal) .. 2.5 (crisis correlation spike)
  liquidityHaircutPct?: number; // 0 .. 30 (% liquidation haircut on large/concentrated positions)
}

export interface DigitalTwinPreset {
  id: string;
  label: string;
  description: string;
  input: DigitalTwinScenarioInput;
}

export const DIGITAL_TWIN_PRESETS: DigitalTwinPreset[] = [
  {
    id: 'EQUITY_MINUS_10',
    label: 'Equity Pullback (-10%)',
    description: 'Standard 10% equity market correction with moderate correlation rise.',
    input: {
      scenarioName: 'Equity Pullback (-10%)',
      equityShockPct: -10,
      interestRateShockBps: -25,
      inflationShockPct: 0,
      commodityShockPct: -2,
      correlationBreakdownMultiplier: 1.15,
      liquidityHaircutPct: 0.5,
    },
  },
  {
    id: 'EQUITY_MINUS_20',
    label: 'Bear Market (-20%)',
    description: 'Broad 20% global equity drawdown with widening credit spreads and risk-off FX.',
    input: {
      scenarioName: 'Bear Market (-20%)',
      equityShockPct: -20,
      interestRateShockBps: -50,
      inflationShockPct: -0.5,
      fxShockPctByCurrency: { INR: -4, EUR: -3, GBP: -3 },
      commodityShockPct: -8,
      correlationBreakdownMultiplier: 1.35,
      liquidityHaircutPct: 1.5,
    },
  },
  {
    id: 'EQUITY_MINUS_30',
    label: 'Systemic Crash (-30%)',
    description: 'Severe 30% equity shock, crisis correlation breakdown, and liquidity stress.',
    input: {
      scenarioName: 'Systemic Crash (-30%)',
      equityShockPct: -30,
      interestRateShockBps: -100,
      inflationShockPct: -1.0,
      fxShockPctByCurrency: { INR: -8, EUR: -6, GBP: -7, JPY: 5 },
      commodityShockPct: -15,
      correlationBreakdownMultiplier: 1.75,
      liquidityHaircutPct: 4.0,
    },
  },
  {
    id: 'STAGFLATION_SHOCK',
    label: 'Stagflation (+200bps Rates & +3% Inflation)',
    description: 'Rates +200bps, inflation +3%, equity multiple compression -15%, commodities +18%.',
    input: {
      scenarioName: 'Stagflation Shock',
      equityShockPct: -15,
      interestRateShockBps: 200,
      inflationShockPct: 3.0,
      fxShockPctByCurrency: { INR: -6, EUR: -5, GBP: -4 },
      commodityShockPct: 18,
      sectorShocksPct: { Technology: -10 },
      correlationBreakdownMultiplier: 1.4,
      liquidityHaircutPct: 2.0,
    },
  },
  {
    id: 'INR_FX_RATE_STRESS',
    label: 'EM / INR FX Depreciation (-10% INR, +150bps)',
    description: 'INR depreciates 10% vs USD with domestic yield curve rising +150bps.',
    input: {
      scenarioName: 'EM / INR FX Depreciation',
      equityShockPct: -8,
      interestRateShockBps: 150,
      inflationShockPct: 1.5,
      fxShockPctByCurrency: { INR: -10 },
      commodityShockPct: 6,
      correlationBreakdownMultiplier: 1.25,
      liquidityHaircutPct: 1.5,
    },
  },
  {
    id: 'TECH_SECTOR_DRAWDOWN',
    label: 'Technology Sector Drawdown (-25%)',
    description: 'Concentrated -25% Technology unwind with mild broad market spillover (-6%).',
    input: {
      scenarioName: 'Technology Sector Drawdown',
      equityShockPct: -6,
      interestRateShockBps: 75,
      inflationShockPct: 0.5,
      sectorShocksPct: { Technology: -25 },
      correlationBreakdownMultiplier: 1.2,
      liquidityHaircutPct: 1.0,
    },
  },
];

export interface DigitalTwinScenarioResult {
  dataMode: 'SIMULATED_RESEARCH';
  scenarioName: string;
  disclaimer: string;
  baselineValueUsd: number;
  stressedValueUsd: number;
  absoluteChangeUsd: number;
  pctChange: number;
  realPurchasingPowerValueUsd: number;
  assetClassContribution: Array<{ assetClass: string; baselineUsd: number; impactUsd: number; impactPctOfPortfolio: number }>;
  currencyContribution: Array<{ currency: string; baselineUsd: number; impactUsd: number; fxImpactUsd: number }>;
  sectorContribution: Array<{ sector: string; baselineUsd: number; impactUsd: number }>;
  concentrationMetrics: {
    baselineHhi: number;
    stressedHhi: number;
    topHoldingSymbol: string | null;
    topHoldingWeightPct: number;
    top3WeightPct: number;
  };
  riskContributionByHolding: Array<{
    symbol: string;
    assetClass: string;
    sector: string;
    currency: string;
    baselineValueUsd: number;
    stressedValueUsd: number;
    pnlUsd: number;
    pnlPct: number;
    contributionToLossPct: number;
  }>;
  liquidityConcerns: string[];
  assumptions: string[];
  limitations: string[];
}

function getModifiedDurationProxy(assetClass: string, sector: string): number {
  if (assetClass === 'FIXED_INCOME') return 6.5;
  if (assetClass === 'EQUITY' && sector.toLowerCase().includes('tech')) return 3.2;
  if (assetClass === 'EQUITY') return 1.8;
  if (assetClass === 'FUND_REAL_ASSET') return 2.4;
  return 0.5;
}

function getBaseVolatilityProxy(assetClass: string): number {
  switch (assetClass) {
    case 'DIGITAL_ASSET':
      return 55;
    case 'DERIVATIVE':
      return 38;
    case 'COMMODITY':
      return 24;
    case 'EQUITY':
      return 21;
    case 'FUND_REAL_ASSET':
      return 15;
    case 'FX':
      return 9;
    case 'FIXED_INCOME':
      return 7;
    default:
      return 18;
  }
}

export function runConfigurableDigitalTwinScenario(
  holdings: DigitalTwinHoldingInput[],
  cashUsd: number,
  scenario: DigitalTwinScenarioInput
): DigitalTwinScenarioResult {
  const corrMult = Math.min(Math.max(scenario.correlationBreakdownMultiplier ?? 1.0, 1.0), 2.5);
  const liqHaircut = Math.min(Math.max(scenario.liquidityHaircutPct ?? 0, 0), 30);
  const fxShocks = scenario.fxShockPctByCurrency ?? {};
  const sectorShocks = scenario.sectorShocksPct ?? {};
  const rateShockDec = new Decimal(scenario.interestRateShockBps).div(10000); // bps -> decimal
  const inflationShockDec = new Decimal(scenario.inflationShockPct).div(100);
  const commodityShockDec = new Decimal(scenario.commodityShockPct ?? 0).div(100);

  let baselineHoldingsUsd = new Decimal(0);
  let stressedHoldingsUsd = new Decimal(0);

  const assetMap = new Map<string, { baseline: Decimal; impact: Decimal }>();
  const ccyMap = new Map<string, { baseline: Decimal; impact: Decimal; fxImpact: Decimal }>();
  const sectorMap = new Map<string, { baseline: Decimal; impact: Decimal }>();

  // First pass: baseline total
  const holdingBaselines = holdings.map((h) => {
    const fx = new Decimal(REFERENCE_FX_TO_USD[h.currency] ?? 1);
    const valUsd = new Decimal(h.quantity).mul(h.lastPrice).mul(fx);
    baselineHoldingsUsd = baselineHoldingsUsd.add(valUsd);
    return { h, valUsd };
  });

  const totalBaselineUsd = baselineHoldingsUsd.add(cashUsd);
  const holdingOutputs: DigitalTwinScenarioResult['riskContributionByHolding'] = [];
  const liquidityConcerns: string[] = [];

  for (const { h, valUsd } of holdingBaselines) {
    const weightPct = totalBaselineUsd.gt(0) ? valUsd.div(totalBaselineUsd).mul(100).toNumber() : 0;

    // 1. Primary asset-class market shock
    let localShock = new Decimal(0);
    if (h.assetClass === 'EQUITY') {
      localShock = localShock.add(new Decimal(scenario.equityShockPct).div(100));
    } else if (h.assetClass === 'FUND_REAL_ASSET') {
      localShock = localShock.add(new Decimal(scenario.equityShockPct).div(100).mul(0.75));
    } else if (h.assetClass === 'DIGITAL_ASSET') {
      localShock = localShock.add(new Decimal(scenario.equityShockPct).div(100).mul(1.6));
    } else if (h.assetClass === 'DERIVATIVE') {
      localShock = localShock.add(new Decimal(scenario.equityShockPct).div(100).mul(1.4));
    } else if (h.assetClass === 'COMMODITY') {
      localShock = localShock.add(commodityShockDec);
    }

    // 2. Interest-rate duration + convexity impact
    const modDur = getModifiedDurationProxy(h.assetClass, h.sector);
    if (h.assetClass === 'FIXED_INCOME') {
      // Bond price approx: -D * dy + 0.5 * C * dy^2 (C proxy = D^2 * 1.2)
      const convProxy = modDur * modDur * 1.2;
      const bondImpact = rateShockDec.neg().mul(modDur).add(rateShockDec.pow(2).mul(0.5 * convProxy));
      localShock = localShock.add(bondImpact);
    } else if (h.assetClass === 'EQUITY' || h.assetClass === 'FUND_REAL_ASSET') {
      // Discount rate duration sensitivity for equities/REITs
      localShock = localShock.add(rateShockDec.neg().mul(modDur * 0.45));
    }

    // 3. Sector-specific override / additive shock
    const sectorShockPct = sectorShocks[h.sector];
    if (typeof sectorShockPct === 'number' && Number.isFinite(sectorShockPct)) {
      localShock = localShock.add(new Decimal(sectorShockPct).div(100));
    }

    // 4. Correlation breakdown amplifies negative tail moves
    if (localShock.lt(0) && corrMult > 1.0) {
      const tailFactor = 1 + (corrMult - 1) * 0.25;
      localShock = localShock.mul(tailFactor);
    }

    // 5. Liquidity deterioration haircut (heavier on concentrated >12% positions or alternatives)
    const positionLiqHaircutDec =
      liqHaircut > 0
        ? new Decimal(liqHaircut)
            .div(100)
            .mul(weightPct > 12 || h.assetClass === 'DERIVATIVE' || h.assetClass === 'DIGITAL_ASSET' ? 1.5 : 0.7)
        : new Decimal(0);

    if (weightPct > 15 && liqHaircut >= 2) {
      liquidityConcerns.push(
        `${h.symbol} represents ${weightPct.toFixed(1)}% of portfolio — elevated exit slippage under ${liqHaircut}% liquidity stress.`
      );
    }

    // 6. FX translation impact against USD base currency
    const fxShockPct = h.currency === 'USD' ? 0 : (fxShocks[h.currency] ?? 0);
    const fxMultiplier = new Decimal(1).add(new Decimal(fxShockPct).div(100));

    const postLocalMultiplier = Decimal.max(new Decimal(0.05), new Decimal(1).add(localShock).sub(positionLiqHaircutDec));
    const localOnlyValueUsd = valUsd.mul(postLocalMultiplier);
    const finalValueUsd = localOnlyValueUsd.mul(fxMultiplier);
    const fxImpactUsd = finalValueUsd.sub(localOnlyValueUsd);
    const totalPnlUsd = finalValueUsd.sub(valUsd);

    stressedHoldingsUsd = stressedHoldingsUsd.add(finalValueUsd);

    // Aggregate attribution buckets
    const aBucket = assetMap.get(h.assetClass) ?? { baseline: new Decimal(0), impact: new Decimal(0) };
    aBucket.baseline = aBucket.baseline.add(valUsd);
    aBucket.impact = aBucket.impact.add(totalPnlUsd);
    assetMap.set(h.assetClass, aBucket);

    const cBucket = ccyMap.get(h.currency) ?? { baseline: new Decimal(0), impact: new Decimal(0), fxImpact: new Decimal(0) };
    cBucket.baseline = cBucket.baseline.add(valUsd);
    cBucket.impact = cBucket.impact.add(totalPnlUsd);
    cBucket.fxImpact = cBucket.fxImpact.add(fxImpactUsd);
    ccyMap.set(h.currency, cBucket);

    const sBucket = sectorMap.get(h.sector) ?? { baseline: new Decimal(0), impact: new Decimal(0) };
    sBucket.baseline = sBucket.baseline.add(valUsd);
    sBucket.impact = sBucket.impact.add(totalPnlUsd);
    sectorMap.set(h.sector, sBucket);

    holdingOutputs.push({
      symbol: h.symbol,
      assetClass: h.assetClass,
      sector: h.sector,
      currency: h.currency,
      baselineValueUsd: valUsd.toDecimalPlaces(2).toNumber(),
      stressedValueUsd: finalValueUsd.toDecimalPlaces(2).toNumber(),
      pnlUsd: totalPnlUsd.toDecimalPlaces(2).toNumber(),
      pnlPct: valUsd.gt(0) ? totalPnlUsd.div(valUsd).mul(100).toDecimalPlaces(2).toNumber() : 0,
      contributionToLossPct: 0, // populated below
    });
  }

  // Cash bucket in USD
  if (cashUsd > 0) {
    const cUsd = ccyMap.get('USD') ?? { baseline: new Decimal(0), impact: new Decimal(0), fxImpact: new Decimal(0) };
    cUsd.baseline = cUsd.baseline.add(cashUsd);
    ccyMap.set('USD', cUsd);

    const aCash = assetMap.get('CASH_USD') ?? { baseline: new Decimal(0), impact: new Decimal(0) };
    aCash.baseline = aCash.baseline.add(cashUsd);
    assetMap.set('CASH_USD', aCash);
  }

  const totalStressedUsd = stressedHoldingsUsd.add(cashUsd);
  const absChangeUsd = totalStressedUsd.sub(totalBaselineUsd);
  const pctChange = totalBaselineUsd.gt(0) ? absChangeUsd.div(totalBaselineUsd).mul(100) : new Decimal(0);

  // Real purchasing power adjusted by inflation shock
  const realPurchasingPowerValueUsd = totalStressedUsd.div(new Decimal(1).add(inflationShockDec));

  // Populate contribution to total PnL
  for (const ho of holdingOutputs) {
    ho.contributionToLossPct = absChangeUsd.abs().gt(0.01)
      ? new Decimal(ho.pnlUsd).div(absChangeUsd).mul(100).toDecimalPlaces(2).toNumber()
      : 0;
  }
  holdingOutputs.sort((a, b) => a.pnlUsd - b.pnlUsd);

  // Concentration metrics (HHI on 0..10000 scale)
  const baselineWeights = holdingOutputs
    .map((ho) => (totalBaselineUsd.gt(0) ? (ho.baselineValueUsd / totalBaselineUsd.toNumber()) * 100 : 0))
    .sort((a, b) => b - a);
  const stressedWeights = holdingOutputs
    .map((ho) => (totalStressedUsd.gt(0) ? (ho.stressedValueUsd / totalStressedUsd.toNumber()) * 100 : 0))
    .sort((a, b) => b - a);

  const baselineHhi = Math.round(baselineWeights.reduce((acc, w) => acc + w * w, 0));
  const stressedHhi = Math.round(stressedWeights.reduce((acc, w) => acc + w * w, 0));
  const sortedBySize = [...holdingOutputs].sort((a, b) => b.baselineValueUsd - a.baselineValueUsd);
  const topHolding = sortedBySize[0] ?? null;
  const top3WeightPct = Number(baselineWeights.slice(0, 3).reduce((a, b) => a + b, 0).toFixed(2));

  if (baselineHhi > 2000) {
    liquidityConcerns.push(`High portfolio concentration (HHI ${baselineHhi}) amplifies single-name and liquidity risk.`);
  }
  if (liquidityConcerns.length === 0) {
    liquidityConcerns.push('No acute single-position liquidity bottlenecks detected under configured scenario parameters.');
  }

  return {
    dataMode: 'SIMULATED_RESEARCH',
    scenarioName: scenario.scenarioName,
    disclaimer:
      'SIMULATED_RESEARCH HYPOTHETICAL STRESS TEST ONLY. Does not predict future market returns or execute trades.',
    baselineValueUsd: totalBaselineUsd.toDecimalPlaces(2).toNumber(),
    stressedValueUsd: totalStressedUsd.toDecimalPlaces(2).toNumber(),
    absoluteChangeUsd: absChangeUsd.toDecimalPlaces(2).toNumber(),
    pctChange: pctChange.toDecimalPlaces(2).toNumber(),
    realPurchasingPowerValueUsd: realPurchasingPowerValueUsd.toDecimalPlaces(2).toNumber(),
    assetClassContribution: Array.from(assetMap.entries()).map(([assetClass, v]) => ({
      assetClass,
      baselineUsd: v.baseline.toDecimalPlaces(2).toNumber(),
      impactUsd: v.impact.toDecimalPlaces(2).toNumber(),
      impactPctOfPortfolio: totalBaselineUsd.gt(0)
        ? v.impact.div(totalBaselineUsd).mul(100).toDecimalPlaces(2).toNumber()
        : 0,
    })),
    currencyContribution: Array.from(ccyMap.entries()).map(([currency, v]) => ({
      currency,
      baselineUsd: v.baseline.toDecimalPlaces(2).toNumber(),
      impactUsd: v.impact.toDecimalPlaces(2).toNumber(),
      fxImpactUsd: v.fxImpact.toDecimalPlaces(2).toNumber(),
    })),
    sectorContribution: Array.from(sectorMap.entries()).map(([sector, v]) => ({
      sector,
      baselineUsd: v.baseline.toDecimalPlaces(2).toNumber(),
      impactUsd: v.impact.toDecimalPlaces(2).toNumber(),
    })),
    concentrationMetrics: {
      baselineHhi,
      stressedHhi,
      topHoldingSymbol: topHolding?.symbol ?? null,
      topHoldingWeightPct:
        topHolding && totalBaselineUsd.gt(0)
          ? Number(((topHolding.baselineValueUsd / totalBaselineUsd.toNumber()) * 100).toFixed(2))
          : 0,
      top3WeightPct,
    },
    riskContributionByHolding: holdingOutputs,
    liquidityConcerns,
    assumptions: [
      `Equity shock: ${scenario.equityShockPct}%, Rate shock: ${scenario.interestRateShockBps} bps, Inflation shock: ${scenario.inflationShockPct}%.`,
      `Correlation breakdown multiplier: ${corrMult}x; Liquidity haircut: ${liqHaircut}%.`,
      'Fixed-income rate impact uses modified duration (6.5y proxy) + quadratic convexity adjustment.',
      'Reference FX conversion rates used for USD base normalization.',
    ],
    limitations: [
      'Factor shocks are deterministic first/second-order approximations; real crises exhibit nonlinear gap risk and margin calls.',
      'Instrument-level empirical betas and live options gamma hedges are excluded unless licensed market data is active.',
      'Tax drag and borrowing costs are excluded from instantaneous stress valuation.',
    ],
  };
}

export interface RebalanceComparatorInput {
  proposedWeightsBySymbol: Record<string, number>; // percentages summing to <= 100 (remainder = USD cash)
  transactionCostBps?: number; // default 15 bps
  taxJurisdiction?: 'US_FEDERAL_2026' | 'INDIA_FY2025_26';
}

export interface RebalanceComparatorResult {
  dataMode: 'SIMULATED_RESEARCH';
  executionStatus: 'SIMULATION_ONLY_NO_AUTO_REBALANCE';
  totalPortfolioValueUsd: number;
  currentCashWeightPct: number;
  proposedCashWeightPct: number;
  estimatedTurnoverUsd: number;
  estimatedTransactionCostUsd: number;
  riskComparison: {
    currentWeightedVolProxyPct: number;
    proposedWeightedVolProxyPct: number;
    volatilityDeltaPct: number;
    currentHhi: number;
    proposedHhi: number;
    hhiDelta: number;
  };
  currencyExposureDelta: Array<{
    currency: string;
    currentWeightPct: number;
    proposedWeightPct: number;
    deltaPct: number;
  }>;
  proposedTrades: Array<{
    symbol: string;
    currency: string;
    currentWeightPct: number;
    proposedWeightPct: number;
    deltaWeightPct: number;
    impliedTradeUsd: number;
    action: 'SIMULATED_BUY' | 'SIMULATED_SELL' | 'HOLD';
    estimatedUnrealizedGainSoldUsd: number;
  }>;
  taxImpactNotice: {
    jurisdiction: string;
    estimatedRealizedGainUsd: number;
    estimatedCapitalGainsTaxUsd: number;
    disclaimer: string;
  };
  assumptions: string[];
  taxLimitations: string[];
}

export function comparePortfolioAllocations(
  holdings: DigitalTwinHoldingInput[],
  cashUsd: number,
  input: RebalanceComparatorInput
): RebalanceComparatorResult {
  const weights = input.proposedWeightsBySymbol;
  let proposedSum = 0;
  for (const [sym, w] of Object.entries(weights)) {
    if (!Number.isFinite(w) || w < 0 || w > 100) {
      throw new Error(`INVALID_PROPOSED_WEIGHT: Weight for ${sym} must be between 0% and 100%.`);
    }
    proposedSum += w;
  }
  if (proposedSum > 100.01) {
    throw new Error(`INVALID_WEIGHT_SUM: Proposed weights sum to ${proposedSum.toFixed(2)}%, exceeding 100%.`);
  }

  let holdingsTotalUsd = new Decimal(0);
  const holdingVals = holdings.map((h) => {
    const fx = new Decimal(REFERENCE_FX_TO_USD[h.currency] ?? 1);
    const marketValUsd = new Decimal(h.quantity).mul(h.lastPrice).mul(fx);
    const costValUsd = new Decimal(h.quantity).mul(h.avgCost).mul(fx);
    holdingsTotalUsd = holdingsTotalUsd.add(marketValUsd);
    return { h, marketValUsd, costValUsd };
  });

  const totalPortfolioUsd = holdingsTotalUsd.add(cashUsd);
  if (totalPortfolioUsd.lte(0)) {
    throw new Error('EMPTY_PORTFOLIO: Portfolio value must be positive to compare allocations.');
  }

  const currentCashWeightPct = new Decimal(cashUsd).div(totalPortfolioUsd).mul(100).toDecimalPlaces(2).toNumber();
  const proposedCashWeightPct = Number(Math.max(0, 100 - proposedSum).toFixed(2));
  const costBps = Math.min(Math.max(input.transactionCostBps ?? 15, 0), 250);

  let currentVol = 0;
  let proposedVol = 0;
  let currentHhi = 0;
  let proposedHhi = 0;
  let totalTradedUsd = new Decimal(0);
  let estimatedRealizedGainUsd = new Decimal(0);

  const ccyCurrent = new Map<string, number>();
  const ccyProposed = new Map<string, number>();
  ccyCurrent.set('USD', currentCashWeightPct);
  ccyProposed.set('USD', proposedCashWeightPct);

  const proposedTrades: RebalanceComparatorResult['proposedTrades'] = [];

  for (const { h, marketValUsd, costValUsd } of holdingVals) {
    const curW = marketValUsd.div(totalPortfolioUsd).mul(100).toNumber();
    const propW = weights[h.symbol] ?? curW;
    const deltaW = propW - curW;
    const impliedTradeUsd = totalPortfolioUsd.mul(deltaW).div(100);
    totalTradedUsd = totalTradedUsd.add(impliedTradeUsd.abs());

    const volProxy = getBaseVolatilityProxy(h.assetClass);
    currentVol += (curW / 100) * volProxy;
    proposedVol += (propW / 100) * volProxy;
    currentHhi += curW * curW;
    proposedHhi += propW * propW;

    ccyCurrent.set(h.currency, (ccyCurrent.get(h.currency) ?? 0) + curW);
    ccyProposed.set(h.currency, (ccyProposed.get(h.currency) ?? 0) + propW);

    let gainSoldUsd = new Decimal(0);
    if (impliedTradeUsd.lt(0) && marketValUsd.gt(0)) {
      const sellFraction = Decimal.min(new Decimal(1), impliedTradeUsd.abs().div(marketValUsd));
      const unrealizedGain = marketValUsd.sub(costValUsd);
      if (unrealizedGain.gt(0)) {
        gainSoldUsd = unrealizedGain.mul(sellFraction);
        estimatedRealizedGainUsd = estimatedRealizedGainUsd.add(gainSoldUsd);
      }
    }

    proposedTrades.push({
      symbol: h.symbol,
      currency: h.currency,
      currentWeightPct: Number(curW.toFixed(2)),
      proposedWeightPct: Number(propW.toFixed(2)),
      deltaWeightPct: Number(deltaW.toFixed(2)),
      impliedTradeUsd: impliedTradeUsd.toDecimalPlaces(2).toNumber(),
      action: impliedTradeUsd.gt(10) ? 'SIMULATED_BUY' : impliedTradeUsd.lt(-10) ? 'SIMULATED_SELL' : 'HOLD',
      estimatedUnrealizedGainSoldUsd: gainSoldUsd.toDecimalPlaces(2).toNumber(),
    });
  }

  const estimatedTurnoverUsd = totalTradedUsd.div(2).toDecimalPlaces(2).toNumber();
  const estimatedTransactionCostUsd = totalTradedUsd.mul(costBps).div(10000).toDecimalPlaces(2).toNumber();

  const jurisdiction = input.taxJurisdiction ?? 'US_FEDERAL_2026';
  const taxCalc = estimateCapitalGainsTax({
    jurisdiction,
    realizedShortTermGain: 0,
    realizedLongTermGain: estimatedRealizedGainUsd.toDecimalPlaces(2).toNumber(),
    currency: 'USD',
  });

  const allCurrencies = Array.from(new Set([...ccyCurrent.keys(), ...ccyProposed.keys()])).sort();
  const currencyExposureDelta = allCurrencies.map((currency) => {
    const cur = Number((ccyCurrent.get(currency) ?? 0).toFixed(2));
    const prop = Number((ccyProposed.get(currency) ?? 0).toFixed(2));
    return {
      currency,
      currentWeightPct: cur,
      proposedWeightPct: prop,
      deltaPct: Number((prop - cur).toFixed(2)),
    };
  });

  return {
    dataMode: 'SIMULATED_RESEARCH',
    executionStatus: 'SIMULATION_ONLY_NO_AUTO_REBALANCE',
    totalPortfolioValueUsd: totalPortfolioUsd.toDecimalPlaces(2).toNumber(),
    currentCashWeightPct,
    proposedCashWeightPct,
    estimatedTurnoverUsd,
    estimatedTransactionCostUsd,
    riskComparison: {
      currentWeightedVolProxyPct: Number(currentVol.toFixed(2)),
      proposedWeightedVolProxyPct: Number(proposedVol.toFixed(2)),
      volatilityDeltaPct: Number((proposedVol - currentVol).toFixed(2)),
      currentHhi: Math.round(currentHhi),
      proposedHhi: Math.round(proposedHhi),
      hhiDelta: Math.round(proposedHhi - currentHhi),
    },
    currencyExposureDelta,
    proposedTrades,
    taxImpactNotice: {
      jurisdiction,
      estimatedRealizedGainUsd: estimatedRealizedGainUsd.toDecimalPlaces(2).toNumber(),
      estimatedCapitalGainsTaxUsd: taxCalc.totalEstimatedTax ?? 0,
      disclaimer:
        'Illustrative long-term capital gains tax estimate only; actual tax liability depends on holding period, tax lots, and personal tax slab. No trades have been executed.',
    },
    assumptions: [
      `Estimated transaction cost modeled at ${input.transactionCostBps ?? 15} bps on one-way turnover.`,
      'Reference FX conversion rates used for USD normalization; intraday market impact and bid-ask slippage are excluded.',
      'Rebalance proposal is informational simulation only (SIMULATION_ONLY_NO_AUTO_REBALANCE); zero broker orders are placed.',
    ],
    taxLimitations: [
      'Uses average cost basis rather than FIFO/LIFO/specific-lot tax accounting.',
      'Does not account for wash-sale rules, STT/stamp duty surcharges, dividend withholding, or individual tax-loss carryforwards.',
      'Consult a qualified tax professional before executing any real-world portfolio rebalance.',
    ],
  };
}
