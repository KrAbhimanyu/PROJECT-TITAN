import Decimal from 'decimal.js';
import { computeBlackScholes, computeBondAnalytics } from './financeEngine.ts';
import type { AssetClass, FundamentalSnapshot, Instrument, OhlcvBar } from './types.ts';

Decimal.set({ precision: 28, rounding: Decimal.ROUND_HALF_UP });

function round(val: number | Decimal, places = 4): number {
  return Number(new Decimal(val).toDecimalPlaces(places, Decimal.ROUND_HALF_UP).toString());
}

// ============================================================================
// 1. EQUITIES — Valuation & Fundamental Quality Engine
// ============================================================================
export interface EquityAnalyticsResult {
  assetClass: 'EQUITY';
  earningsYieldPct: number | null;
  equityRiskPremiumProxyPct: number | null;
  leverageStatus: 'CONSERVATIVE' | 'MODERATE' | 'HIGH_LEVERAGE' | 'UNKNOWN';
  returnOnEquityTier: 'HIGH_QUALITY' | 'SOLID' | 'BELOW_COST_OF_CAPITAL' | 'UNKNOWN';
  valuationNote: string;
}

export function computeEquityAnalytics(params: {
  peRatio: number | null;
  roePct: number | null;
  debtToEquity: number | null;
  dividendYieldPct: number | null;
  riskFreeRatePct?: number;
}): EquityAnalyticsResult {
  const rf = params.riskFreeRatePct ?? 4.25;
  const earningsYieldPct =
    params.peRatio && params.peRatio > 0 ? round(new Decimal(100).div(params.peRatio), 2) : null;
  const equityRiskPremiumProxyPct =
    earningsYieldPct !== null ? round(new Decimal(earningsYieldPct).minus(rf), 2) : null;

  let leverageStatus: EquityAnalyticsResult['leverageStatus'] = 'UNKNOWN';
  if (params.debtToEquity !== null) {
    if (params.debtToEquity <= 0.5) leverageStatus = 'CONSERVATIVE';
    else if (params.debtToEquity <= 1.5) leverageStatus = 'MODERATE';
    else leverageStatus = 'HIGH_LEVERAGE';
  }

  let returnOnEquityTier: EquityAnalyticsResult['returnOnEquityTier'] = 'UNKNOWN';
  if (params.roePct !== null) {
    if (params.roePct >= 18) returnOnEquityTier = 'HIGH_QUALITY';
    else if (params.roePct >= 10) returnOnEquityTier = 'SOLID';
    else returnOnEquityTier = 'BELOW_COST_OF_CAPITAL';
  }

  const valuationNote =
    equityRiskPremiumProxyPct !== null
      ? `Earnings yield ${earningsYieldPct}% vs ${rf}% sovereign benchmark (ERP proxy ${equityRiskPremiumProxyPct >= 0 ? '+' : ''}${equityRiskPremiumProxyPct}%).`
      : 'Positive earnings multiple unavailable; evaluate via EV/Sales or free cash flow.';

  return {
    assetClass: 'EQUITY',
    earningsYieldPct,
    equityRiskPremiumProxyPct,
    leverageStatus,
    returnOnEquityTier,
    valuationNote,
  };
}

// ============================================================================
// 2. FIXED INCOME — Sovereign Bonds & Corporate Credit Engine
// ============================================================================
export interface CreditBondAnalyticsResult {
  assetClass: 'FIXED_INCOME';
  cleanPrice: number;
  accruedInterest: number;
  dirtyPrice: number;
  ytmPct: number;
  yieldToCallPct: number | null;
  yieldToWorstPct: number;
  creditSpreadBps: number;
  macaulayDuration: number;
  modifiedDuration: number;
  convexity: number;
  dv01: number;
  priceShockPlus100BpsPct: number;
  priceShockMinus100BpsPct: number;
  durationBucket: 'SHORT' | 'INTERMEDIATE' | 'LONG';
  creditTier: 'SOVEREIGN' | 'INVESTMENT_GRADE' | 'HIGH_YIELD' | 'UNRATED';
}

export function computeCreditBondAnalytics(params: {
  faceValue: number;
  couponRatePct: number;
  yearsToMaturity: number;
  cleanPrice: number;
  frequency?: number;
  benchmarkYieldPct?: number;
  daysSinceLastCoupon?: number;
  daysInCouponPeriod?: number;
  callPrice?: number | null;
  yearsToCall?: number | null;
  creditRating?: string | null;
  isSovereign?: boolean;
}): CreditBondAnalyticsResult {
  if (params.cleanPrice <= 0 || params.faceValue <= 0 || params.yearsToMaturity <= 0) {
    throw new Error('Bond faceValue, cleanPrice, and yearsToMaturity must be strictly positive.');
  }
  const freq = params.frequency ?? 2;
  const base = computeBondAnalytics({
    faceValue: params.faceValue,
    couponRatePct: params.couponRatePct,
    yearsToMaturity: params.yearsToMaturity,
    marketPrice: params.cleanPrice,
    frequency: freq,
  });

  const periodCoupon = new Decimal(params.faceValue)
    .times(params.couponRatePct)
    .div(100)
    .div(freq);
  const daysElapsed = Math.max(0, params.daysSinceLastCoupon ?? 45);
  const daysInPeriod = Math.max(1, params.daysInCouponPeriod ?? Math.round(365 / freq));
  const accruedInterest = round(periodCoupon.times(daysElapsed).div(daysInPeriod), 4);
  const dirtyPrice = round(new Decimal(params.cleanPrice).plus(accruedInterest), 4);

  let yieldToCallPct: number | null = null;
  if (
    params.callPrice &&
    params.callPrice > 0 &&
    params.yearsToCall &&
    params.yearsToCall > 0 &&
    params.yearsToCall < params.yearsToMaturity
  ) {
    const ytc = computeBondAnalytics({
      faceValue: params.callPrice,
      couponRatePct: (params.couponRatePct * params.faceValue) / params.callPrice,
      yearsToMaturity: params.yearsToCall,
      marketPrice: params.cleanPrice,
      frequency: freq,
    });
    yieldToCallPct = ytc.ytmPct;
  }

  const yieldToWorstPct =
    yieldToCallPct !== null ? Math.min(base.ytmPct, yieldToCallPct) : base.ytmPct;
  const benchmark = params.benchmarkYieldPct ?? 4.25;
  const creditSpreadBps = round(new Decimal(base.ytmPct).minus(benchmark).times(100), 1);

  // Second-order Taylor expansion for +/-100bps parallel shift: dP/P = -ModDur * dy + 0.5 * Convexity * dy^2
  const dy = new Decimal(0.01);
  const plus100 = new Decimal(-base.modifiedDuration)
    .times(dy)
    .plus(new Decimal(0.5).times(base.convexity).times(dy).times(dy))
    .times(100);
  const minus100 = new Decimal(base.modifiedDuration)
    .times(dy)
    .plus(new Decimal(0.5).times(base.convexity).times(dy).times(dy))
    .times(100);

  const durationBucket: CreditBondAnalyticsResult['durationBucket'] =
    base.modifiedDuration < 3 ? 'SHORT' : base.modifiedDuration <= 7 ? 'INTERMEDIATE' : 'LONG';

  let creditTier: CreditBondAnalyticsResult['creditTier'] = 'UNRATED';
  if (params.isSovereign) {
    creditTier = 'SOVEREIGN';
  } else if (params.creditRating) {
    const r = params.creditRating.toUpperCase();
    if (/^(AAA|AA|A|BBB|BAA)/.test(r)) creditTier = 'INVESTMENT_GRADE';
    else creditTier = 'HIGH_YIELD';
  }

  return {
    assetClass: 'FIXED_INCOME',
    cleanPrice: round(params.cleanPrice, 4),
    accruedInterest,
    dirtyPrice,
    ytmPct: base.ytmPct,
    yieldToCallPct,
    yieldToWorstPct,
    creditSpreadBps,
    macaulayDuration: base.macaulayDuration,
    modifiedDuration: base.modifiedDuration,
    convexity: base.convexity,
    dv01: base.dv01,
    priceShockPlus100BpsPct: round(plus100, 2),
    priceShockMinus100BpsPct: round(minus100, 2),
    durationBucket,
    creditTier,
  };
}

// ============================================================================
// 3. FOREIGN EXCHANGE — Covered Interest Rate Parity & Carry Engine
// ============================================================================
export interface FxAnalyticsResult {
  assetClass: 'FX';
  pair: string;
  spotRate: number;
  forwardRate: number;
  forwardPoints: number;
  tenorDays: number;
  annualizedCarryPct: number;
  tenDay99VaRPct: number;
  volatilityRegime: 'LOW' | 'NORMAL' | 'ELEVATED';
}

export function computeFxForwardAnalytics(params: {
  pair: string;
  spotRate: number;
  baseRatePct: number;
  quoteRatePct: number;
  tenorDays: number;
  annualizedVolPct: number;
}): FxAnalyticsResult {
  if (params.spotRate <= 0 || params.tenorDays <= 0) {
    throw new Error('FX spotRate and tenorDays must be strictly positive.');
  }
  const T = new Decimal(params.tenorDays).div(360);
  const rBase = new Decimal(params.baseRatePct).div(100);
  const rQuote = new Decimal(params.quoteRatePct).div(100);

  // Covered Interest Rate Parity: F = S * (1 + r_quote * T) / (1 + r_base * T)
  const forward = new Decimal(params.spotRate)
    .times(new Decimal(1).plus(rQuote.times(T)))
    .div(new Decimal(1).plus(rBase.times(T)));

  const isJpyOrInr = /JPY|INR/i.test(params.pair);
  const pipMultiplier = isJpyOrInr ? 100 : 10000;
  const forwardPoints = round(forward.minus(params.spotRate).times(pipMultiplier), 2);
  const annualizedCarryPct = round(new Decimal(params.baseRatePct).minus(params.quoteRatePct), 2);

  // Parametric 10-day 99% VaR (z = 2.3263)
  const volDecimal = Math.max(0, params.annualizedVolPct) / 100;
  const tenDay99VaRPct = round(volDecimal * Math.sqrt(10 / 252) * 2.3263 * 100, 2);
  const volatilityRegime =
    params.annualizedVolPct < 6 ? 'LOW' : params.annualizedVolPct <= 11 ? 'NORMAL' : 'ELEVATED';

  return {
    assetClass: 'FX',
    pair: params.pair,
    spotRate: round(params.spotRate, 5),
    forwardRate: round(forward, 5),
    forwardPoints,
    tenorDays: params.tenorDays,
    annualizedCarryPct,
    tenDay99VaRPct,
    volatilityRegime,
  };
}

export interface FxCrossRateResult {
  baseCurrency: string;
  quoteCurrency: string;
  crossRate: number;
  inverseRate: number;
  viaCurrency: string;
}

/**
 * Deterministic triangular FX cross-rate solver using Decimal precision.
 * Given base->USD and quote->USD rates (value of 1 unit of currency in USD),
 * computes exact 1 BASE = (baseToUsd / quoteToUsd) QUOTE. Fails closed on invalid inputs.
 */
export function computeFxCrossRate(params: {
  baseCurrency: string;
  quoteCurrency: string;
  usdRates: Record<string, number>;
}): FxCrossRateResult {
  const base = params.baseCurrency.trim().toUpperCase();
  const quote = params.quoteCurrency.trim().toUpperCase();
  if (!/^[A-Z]{3}$/.test(base) || !/^[A-Z]{3}$/.test(quote)) {
    throw new Error('Currency codes must be valid 3-letter ISO-4217 codes.');
  }
  const baseToUsd = params.usdRates[base];
  const quoteToUsd = params.usdRates[quote];
  if (!Number.isFinite(baseToUsd) || baseToUsd <= 0 || !Number.isFinite(quoteToUsd) || quoteToUsd <= 0) {
    throw new Error(`Missing or non-positive FX reference rate for ${base}/${quote}.`);
  }
  const rateDec = new Decimal(baseToUsd).div(quoteToUsd);
  const invDec = new Decimal(quoteToUsd).div(baseToUsd);
  return {
    baseCurrency: base,
    quoteCurrency: quote,
    crossRate: round(rateDec, 6),
    inverseRate: round(invDec, 6),
    viaCurrency: 'USD',
  };
}

export interface CurrencyExposureSummary {
  baseCurrency: string;
  totalValueInBase: number;
  exposures: Array<{ currency: string; valueInBase: number; weightPct: number }>;
  nonBaseExposurePct: number;
}

export function computeCurrencyExposureAggregation(params: {
  baseCurrency: string;
  positions: Array<{ currency: string; marketValueLocal: number }>;
  usdRates: Record<string, number>;
}): CurrencyExposureSummary {
  if (!params.positions || params.positions.length === 0) {
    throw new Error('At least one currency position is required for exposure aggregation.');
  }
  const base = params.baseCurrency.trim().toUpperCase();
  const baseToUsd = params.usdRates[base];
  if (!Number.isFinite(baseToUsd) || baseToUsd <= 0) {
    throw new Error(`Invalid or unsupported baseCurrency: ${base}`);
  }

  const bucketMap = new Map<string, Decimal>();
  let total = new Decimal(0);
  for (const pos of params.positions) {
    const ccy = pos.currency.trim().toUpperCase();
    const ccyToUsd = params.usdRates[ccy];
    if (!Number.isFinite(ccyToUsd) || ccyToUsd <= 0) {
      throw new Error(`Missing or invalid FX rate for position currency: ${ccy}`);
    }
    if (!Number.isFinite(pos.marketValueLocal) || pos.marketValueLocal < 0) {
      throw new Error(`Invalid negative or non-finite market value for currency ${ccy}.`);
    }
    const valInBase = new Decimal(pos.marketValueLocal).times(ccyToUsd).div(baseToUsd);
    bucketMap.set(ccy, (bucketMap.get(ccy) ?? new Decimal(0)).plus(valInBase));
    total = total.plus(valInBase);
  }
  if (total.lte(0)) {
    throw new Error('Total portfolio currency exposure must be strictly positive.');
  }

  const exposures = Array.from(bucketMap.entries())
    .map(([currency, val]) => ({
      currency,
      valueInBase: round(val, 2),
      weightPct: round(val.div(total).times(100), 2),
    }))
    .sort((a, b) => b.valueInBase - a.valueInBase);

  const baseWeight = exposures.find((e) => e.currency === base)?.weightPct ?? 0;
  return {
    baseCurrency: base,
    totalValueInBase: round(total, 2),
    exposures,
    nonBaseExposurePct: round(new Decimal(100).minus(baseWeight), 2),
  };
}

// ============================================================================
// 4. COMMODITIES — Term Structure, Roll Yield & Convenience Yield Engine
// ============================================================================
export interface CommodityCurveAnalyticsResult {
  assetClass: 'COMMODITY';
  spotPrice: number;
  futuresPrice: number;
  tenorYears: number;
  curveState: 'CONTANGO' | 'BACKWARDATION' | 'FLAT';
  annualizedRollYieldPct: number;
  impliedConvenienceYieldPct: number;
  volatilityAdjustedMaxWeightPct: number;
}

export function computeCommodityCurveAnalytics(params: {
  spotPrice: number;
  futuresPrice: number;
  tenorYears: number;
  riskFreeRatePct: number;
  storageCostPct: number;
  annualizedVolPct: number;
}): CommodityCurveAnalyticsResult {
  if (params.spotPrice <= 0 || params.futuresPrice <= 0 || params.tenorYears <= 0) {
    throw new Error('Commodity spotPrice, futuresPrice, and tenorYears must be strictly positive.');
  }

  const ratio = params.futuresPrice / params.spotPrice;
  const diffBps = ((params.futuresPrice - params.spotPrice) / params.spotPrice) * 10000;
  const curveState: CommodityCurveAnalyticsResult['curveState'] =
    diffBps > 10 ? 'CONTANGO' : diffBps < -10 ? 'BACKWARDATION' : 'FLAT';

  // Annualized roll yield for long front-month futures: ((S - F) / F) / T
  const rollYield = ((params.spotPrice - params.futuresPrice) / params.futuresPrice / params.tenorYears) * 100;

  // F = S * exp((r + u - c) * T) => c = r + u - ln(F/S) / T
  const r = params.riskFreeRatePct / 100;
  const u = params.storageCostPct / 100;
  const impliedConv = (r + u - Math.log(ratio) / params.tenorYears) * 100;

  // Volatility-targeted max allocation cap (15% target vol budget -> capped 12%)
  const volSafe = Math.max(8, params.annualizedVolPct);
  const volAdjCap = Math.min(12, Math.max(2, round((15 / volSafe) * 10, 2)));

  return {
    assetClass: 'COMMODITY',
    spotPrice: round(params.spotPrice, 4),
    futuresPrice: round(params.futuresPrice, 4),
    tenorYears: round(params.tenorYears, 4),
    curveState,
    annualizedRollYieldPct: round(rollYield, 2),
    impliedConvenienceYieldPct: round(impliedConv, 2),
    volatilityAdjustedMaxWeightPct: volAdjCap,
  };
}

export type CommodityUnit = 'TROY_OZ' | 'GRAM' | 'KILOGRAM' | 'BARREL' | 'LITER';

const MASS_TO_GRAMS: Record<'TROY_OZ' | 'GRAM' | 'KILOGRAM', string> = {
  TROY_OZ: '31.1034768',
  GRAM: '1',
  KILOGRAM: '1000',
};

const VOLUME_TO_LITERS: Record<'BARREL' | 'LITER', string> = {
  BARREL: '158.987294928',
  LITER: '1',
};

export function convertCommodityUnits(params: {
  quantity: number;
  fromUnit: CommodityUnit;
  toUnit: CommodityUnit;
}): { quantity: number; fromUnit: CommodityUnit; toUnit: CommodityUnit; convertedQuantity: number } {
  if (!Number.isFinite(params.quantity) || params.quantity <= 0) {
    throw new Error('Commodity quantity must be strictly positive and finite.');
  }
  const fromIsMass = params.fromUnit in MASS_TO_GRAMS;
  const toIsMass = params.toUnit in MASS_TO_GRAMS;
  if (fromIsMass !== toIsMass) {
    throw new Error(`Incompatible commodity unit dimensions: cannot convert ${params.fromUnit} to ${params.toUnit}.`);
  }
  const qty = new Decimal(params.quantity);
  const converted = fromIsMass
    ? qty
        .times(MASS_TO_GRAMS[params.fromUnit as keyof typeof MASS_TO_GRAMS])
        .div(MASS_TO_GRAMS[params.toUnit as keyof typeof MASS_TO_GRAMS])
    : qty
        .times(VOLUME_TO_LITERS[params.fromUnit as keyof typeof VOLUME_TO_LITERS])
        .div(VOLUME_TO_LITERS[params.toUnit as keyof typeof VOLUME_TO_LITERS]);

  return {
    quantity: params.quantity,
    fromUnit: params.fromUnit,
    toUnit: params.toUnit,
    convertedQuantity: round(converted, 6),
  };
}

export function computeCommodityContractNotional(params: {
  pricePerUnit: number;
  contractSizeUnits: number;
  contracts: number;
  initialMarginPct: number;
}): { notionalValue: number; requiredMargin: number; leverageMultiple: number } {
  if (
    !Number.isFinite(params.pricePerUnit) ||
    params.pricePerUnit <= 0 ||
    !Number.isFinite(params.contractSizeUnits) ||
    params.contractSizeUnits <= 0 ||
    !Number.isFinite(params.contracts) ||
    params.contracts <= 0 ||
    !Number.isFinite(params.initialMarginPct) ||
    params.initialMarginPct <= 0 ||
    params.initialMarginPct > 100
  ) {
    throw new Error('Commodity contract specifications must be strictly positive (margin 0-100%).');
  }
  const notional = new Decimal(params.pricePerUnit).times(params.contractSizeUnits).times(params.contracts);
  const margin = notional.times(params.initialMarginPct).div(100);
  const leverage = new Decimal(100).div(params.initialMarginPct);
  return {
    notionalValue: round(notional, 2),
    requiredMargin: round(margin, 2),
    leverageMultiple: round(leverage, 2),
  };
}

// ============================================================================
// 5. DERIVATIVES RESEARCH — Implied Volatility Solver & Multi-Leg Payoff Engine
// ============================================================================
export interface ImpliedVolatilityResult {
  impliedVolPct: number;
  iterations: number;
  pricingError: number;
  converged: boolean;
}

export function solveImpliedVolatility(params: {
  optionType: 'CALL' | 'PUT';
  marketPrice: number;
  spot: number;
  strike: number;
  timeToExpiryYears: number;
  riskFreeRatePct: number;
}): ImpliedVolatilityResult {
  const { optionType, marketPrice, spot, strike, timeToExpiryYears, riskFreeRatePct } = params;
  if (marketPrice <= 0 || spot <= 0 || strike <= 0 || timeToExpiryYears <= 0) {
    throw new Error('Option price, spot, strike, and timeToExpiryYears must be strictly positive.');
  }
  const discStrike = strike * Math.exp(-(riskFreeRatePct / 100) * timeToExpiryYears);
  const intrinsic =
    optionType === 'CALL' ? Math.max(0, spot - discStrike) : Math.max(0, discStrike - spot);
  if (marketPrice < intrinsic - 1e-4) {
    throw new Error(
      `Market price (${marketPrice}) is below discounted intrinsic value (${round(intrinsic, 4)}); arbitrage violation.`
    );
  }

  let low = 0.5; // 0.5%
  let high = 300; // 300%
  let mid = 25;
  let error = Infinity;
  let iterations = 0;

  for (let i = 1; i <= 80; i++) {
    iterations = i;
    mid = (low + high) / 2;
    const bs = computeBlackScholes({
      optionType,
      spot,
      strike,
      timeToExpiryYears,
      riskFreeRatePct,
      volatilityPct: mid,
    });
    error = bs.theoreticalPrice - marketPrice;
    if (Math.abs(error) < 1e-4) {
      return {
        impliedVolPct: round(mid, 3),
        iterations,
        pricingError: round(error, 5),
        converged: true,
      };
    }
    if (error > 0) high = mid;
    else low = mid;
  }

  return {
    impliedVolPct: round(mid, 3),
    iterations,
    pricingError: round(error, 5),
    converged: Math.abs(error) < 0.01,
  };
}

export interface OptionStrategyLeg {
  optionType: 'CALL' | 'PUT';
  action: 'BUY' | 'SELL';
  strike: number;
  contracts: number;
  lotSize: number;
  timeToExpiryYears: number;
  volatilityPct: number;
}

export interface MultiLegStrategyResult {
  assetClass: 'DERIVATIVE';
  researchOnly: true;
  netPremiumDebitCredit: number;
  netDelta: number;
  netGamma: number;
  netThetaPerDay: number;
  netVegaPer1Pct: number;
  maxSimulatedLoss: number;
  maxSimulatedGain: number;
  marginWarning: string;
}

export function evaluateMultiLegOptionStrategy(params: {
  spot: number;
  riskFreeRatePct: number;
  legs: OptionStrategyLeg[];
}): MultiLegStrategyResult {
  if (params.legs.length === 0) {
    throw new Error('At least one option leg is required.');
  }
  let netPremium = 0;
  let netDelta = 0;
  let netGamma = 0;
  let netTheta = 0;
  let netVega = 0;
  let hasNakedShort = false;

  for (const leg of params.legs) {
    const sign = leg.action === 'BUY' ? 1 : -1;
    if (leg.action === 'SELL') hasNakedShort = true;
    const bs = computeBlackScholes({
      optionType: leg.optionType,
      spot: params.spot,
      strike: leg.strike,
      timeToExpiryYears: leg.timeToExpiryYears,
      riskFreeRatePct: params.riskFreeRatePct,
      volatilityPct: leg.volatilityPct,
    });
    const units = leg.contracts * leg.lotSize;
    netPremium += sign * bs.theoreticalPrice * units;
    netDelta += sign * bs.delta * units;
    netGamma += sign * bs.gamma * units;
    netTheta += sign * bs.thetaDaily * units;
    netVega += sign * bs.vegaPer1Pct * units;
  }

  // Evaluate expiry P&L grid from -50% to +100% spot
  let minPnl = Infinity;
  let maxPnl = -Infinity;
  for (let m = 0.5; m <= 2.0; m += 0.02) {
    const sExp = params.spot * m;
    let expiryVal = 0;
    for (const leg of params.legs) {
      const sign = leg.action === 'BUY' ? 1 : -1;
      const intrinsic =
        leg.optionType === 'CALL' ? Math.max(0, sExp - leg.strike) : Math.max(0, leg.strike - sExp);
      expiryVal += sign * intrinsic * leg.contracts * leg.lotSize;
    }
    const pnl = expiryVal - netPremium;
    if (pnl < minPnl) minPnl = pnl;
    if (pnl > maxPnl) maxPnl = pnl;
  }

  return {
    assetClass: 'DERIVATIVE',
    researchOnly: true,
    netPremiumDebitCredit: round(netPremium, 2),
    netDelta: round(netDelta, 4),
    netGamma: round(netGamma, 6),
    netThetaPerDay: round(netTheta, 2),
    netVegaPer1Pct: round(netVega, 2),
    maxSimulatedLoss: round(Math.min(0, minPnl), 2),
    maxSimulatedGain: round(maxPnl, 2),
    marginWarning: hasNakedShort
      ? 'Strategy includes short option exposure; stress-test gap margin requirements. Live derivatives execution remains locked by Risk Guardian.'
      : 'Defined-risk long option premium structure; live derivatives execution remains locked by Risk Guardian.',
  };
}

/**
 * Verifies European Black-Scholes Put-Call Parity identity: C - P = S - K * exp(-r * T).
 */
export function verifyPutCallParity(params: {
  spot: number;
  strike: number;
  timeToExpiryYears: number;
  riskFreeRatePct: number;
  volatilityPct: number;
}): { callPrice: number; putPrice: number; lhs: number; rhs: number; absError: number; holds: boolean } {
  const call = computeBlackScholes({ ...params, optionType: 'CALL' });
  const put = computeBlackScholes({ ...params, optionType: 'PUT' });
  const lhs = call.theoreticalPrice - put.theoreticalPrice;
  const rhs = params.spot - params.strike * Math.exp(-(params.riskFreeRatePct / 100) * params.timeToExpiryYears);
  const absError = Math.abs(lhs - rhs);
  return {
    callPrice: call.theoreticalPrice,
    putPrice: put.theoreticalPrice,
    lhs: round(lhs, 6),
    rhs: round(rhs, 6),
    absError: round(absError, 6),
    holds: absError < 0.005,
  };
}

// ============================================================================
// 6. MUTUAL FUNDS, ETFs & REITs Engine
// ============================================================================
export interface FundAndReitAnalyticsResult {
  assetClass: 'FUND_REAL_ASSET';
  vehicleType: 'ETF' | 'MUTUAL_FUND' | 'REIT';
  expenseRatioPct: number | null;
  tenYearExpenseDragPer100k: number | null;
  trackingQualityTier: 'TIGHT' | 'MODERATE' | 'ACTIVE_HIGH_TRACKING_ERROR' | 'NOT_APPLICABLE';
  liquidityPremiumAlert: string | null;
  reitMetrics: {
    occupancyPct: number;
    distributionYieldPct: number;
    priceToBook: number | null;
    occupancyRiskFlag: 'HEALTHY' | 'WATCH' | 'STRESSED';
  } | null;
}

export function computeFundAndReitAnalytics(params: {
  subClass: string;
  expenseRatioPct: number | null;
  trackingErrorPct: number | null;
  expectedGrossReturnPct?: number;
  premiumDiscountPct?: number | null;
  spreadBps?: number | null;
  occupancyPct?: number | null;
  distributionYieldPct?: number | null;
  pbRatio?: number | null;
}): FundAndReitAnalyticsResult {
  const isReit = /reit/i.test(params.subClass);
  const isEtf = /etf/i.test(params.subClass);
  const vehicleType: FundAndReitAnalyticsResult['vehicleType'] = isReit
    ? 'REIT'
    : isEtf
      ? 'ETF'
      : 'MUTUAL_FUND';

  let tenYearExpenseDragPer100k: number | null = null;
  if (params.expenseRatioPct !== null && params.expenseRatioPct >= 0) {
    const grossR = (params.expectedGrossReturnPct ?? 10) / 100;
    const netR = grossR - params.expenseRatioPct / 100;
    const grossFv = 100000 * Math.pow(1 + grossR, 10);
    const netFv = 100000 * Math.pow(1 + netR, 10);
    tenYearExpenseDragPer100k = round(grossFv - netFv, 2);
  }

  let trackingQualityTier: FundAndReitAnalyticsResult['trackingQualityTier'] = 'NOT_APPLICABLE';
  if (!isReit && params.trackingErrorPct !== null) {
    if (params.trackingErrorPct <= 0.15) trackingQualityTier = 'TIGHT';
    else if (params.trackingErrorPct <= 1.0) trackingQualityTier = 'MODERATE';
    else trackingQualityTier = 'ACTIVE_HIGH_TRACKING_ERROR';
  }

  let liquidityPremiumAlert: string | null = null;
  if (isEtf) {
    if (params.premiumDiscountPct && Math.abs(params.premiumDiscountPct) > 0.5) {
      liquidityPremiumAlert = `ETF trading at ${params.premiumDiscountPct}% premium/discount to NAV (>0.50% threshold).`;
    } else if (params.spreadBps && params.spreadBps > 20) {
      liquidityPremiumAlert = `Wide ETF bid-ask spread (${params.spreadBps} bps); prefer limit orders.`;
    }
  }

  let reitMetrics: FundAndReitAnalyticsResult['reitMetrics'] = null;
  if (isReit) {
    const occ = params.occupancyPct ?? 0;
    reitMetrics = {
      occupancyPct: round(occ, 2),
      distributionYieldPct: round(params.distributionYieldPct ?? 0, 2),
      priceToBook: params.pbRatio ?? null,
      occupancyRiskFlag: occ >= 90 ? 'HEALTHY' : occ >= 82 ? 'WATCH' : 'STRESSED',
    };
  }

  return {
    assetClass: 'FUND_REAL_ASSET',
    vehicleType,
    expenseRatioPct: params.expenseRatioPct,
    tenYearExpenseDragPer100k,
    trackingQualityTier,
    liquidityPremiumAlert,
    reitMetrics,
  };
}

/**
 * Computes exact holdings weight overlap % between two ETFs or mutual funds: sum_i min(wA_i, wB_i).
 * Fails closed on empty portfolios or invalid negative/non-finite weights.
 */
export function computeFundPortfolioOverlap(
  fundAHoldingsPct: Record<string, number>,
  fundBHoldingsPct: Record<string, number>
): { overlapPct: number; sharedSymbols: string[]; concentrationWarning: boolean } {
  const keysA = Object.keys(fundAHoldingsPct);
  const keysB = Object.keys(fundBHoldingsPct);
  if (keysA.length === 0 || keysB.length === 0) {
    throw new Error('Both funds must provide non-empty holdings weights to calculate overlap.');
  }
  for (const [sym, w] of [...Object.entries(fundAHoldingsPct), ...Object.entries(fundBHoldingsPct)]) {
    if (!Number.isFinite(w) || w < 0 || w > 100) {
      throw new Error(`Invalid holding weight for ${sym}: ${w}`);
    }
  }

  let overlap = new Decimal(0);
  const sharedSymbols: string[] = [];
  for (const sym of keysA) {
    if (sym in fundBHoldingsPct) {
      const minW = Math.min(fundAHoldingsPct[sym], fundBHoldingsPct[sym]);
      if (minW > 0) {
        overlap = overlap.plus(minW);
        sharedSymbols.push(sym);
      }
    }
  }
  const overlapPct = round(overlap, 2);
  return {
    overlapPct,
    sharedSymbols: sharedSymbols.sort(),
    concentrationWarning: overlapPct >= 50,
  };
}

// ============================================================================
// 7. DIGITAL ASSETS — 24/7 Volatility, Custody & Jurisdiction Risk Engine
// ============================================================================
export interface DigitalAssetRiskResult {
  assetClass: 'DIGITAL_ASSET';
  annualizedVol365Pct: number;
  volScalingBasis: '365_CALENDAR_DAYS_24X7';
  custodyRiskTier: 'QUALIFIED_CUSTODIAN' | 'SELF_CUSTODY_HARDWARE' | 'EXCHANGE_HOT_WALLET';
  recommendedMaxPortfolioAllocationPct: number;
  jurisdictionComplianceFlags: string[];
}

export function computeDigitalAssetRiskProfile(params: {
  dailyReturnStdDev: number;
  custodyMode?: 'QUALIFIED_CUSTODIAN' | 'SELF_CUSTODY_HARDWARE' | 'EXCHANGE_HOT_WALLET';
  regulatoryJurisdictionFlag?: string;
}): DigitalAssetRiskResult {
  if (!Number.isFinite(params.dailyReturnStdDev) || params.dailyReturnStdDev < 0) {
    throw new Error('dailyReturnStdDev must be a finite non-negative number.');
  }
  // Digital assets trade 365 days/year (NOT equity 252 trading days)
  const annualizedVol365Pct = round(params.dailyReturnStdDev * Math.sqrt(365) * 100, 2);
  const custodyRiskTier = params.custodyMode ?? 'QUALIFIED_CUSTODIAN';

  let maxAlloc = annualizedVol365Pct > 65 ? 2.5 : annualizedVol365Pct > 45 ? 5.0 : 7.5;
  if (custodyRiskTier === 'EXCHANGE_HOT_WALLET') {
    maxAlloc = Math.min(maxAlloc, 2.0);
  }

  const flags = [
    params.regulatoryJurisdictionFlag ?? 'Verify local Virtual Digital Asset (VDA) custody and tax reporting rules.',
    '24/7 weekend gap risk: traditional exchange circuit breakers do not apply.',
  ];
  if (custodyRiskTier === 'EXCHANGE_HOT_WALLET') {
    flags.push('HIGH COUNTERPARTY RISK: Uninsured exchange hot-wallet custody caps recommended weight at 2%.');
  }

  return {
    assetClass: 'DIGITAL_ASSET',
    annualizedVol365Pct,
    volScalingBasis: '365_CALENDAR_DAYS_24X7',
    custodyRiskTier,
    recommendedMaxPortfolioAllocationPct: maxAlloc,
    jurisdictionComplianceFlags: flags,
  };
}

// ============================================================================
// UNIFIED ASSET-CLASS DISPATCHER & RISK RULES VALIDATOR
// ============================================================================
export type AssetClassAnalyticsUnion =
  | EquityAnalyticsResult
  | CreditBondAnalyticsResult
  | FxAnalyticsResult
  | CommodityCurveAnalyticsResult
  | MultiLegStrategyResult
  | FundAndReitAnalyticsResult
  | DigitalAssetRiskResult;

export function computeInstrumentAssetAnalytics(
  instrument: Instrument,
  bars: OhlcvBar[],
  fundamentals: FundamentalSnapshot | null
): {
  assetClass: AssetClass;
  analytics: AssetClassAnalyticsUnion;
  applicableRiskRules: string[];
  disallowedEquityMetricsOmitted: boolean;
} {
  // Compute daily return std-dev from bars
  const returns: number[] = [];
  for (let i = 1; i < bars.length; i++) {
    if (bars[i - 1].close > 0) {
      returns.push(Math.log(bars[i].close / bars[i - 1].close));
    }
  }
  const mean = returns.length > 0 ? returns.reduce((a, b) => a + b, 0) / returns.length : 0;
  const variance =
    returns.length > 1
      ? returns.reduce((a, r) => a + (r - mean) ** 2, 0) / (returns.length - 1)
      : 0;
  const dailyStdDev = Math.sqrt(variance);
  const annVol252Pct = round(dailyStdDev * Math.sqrt(252) * 100, 2);
  const m = instrument.metadata ?? {};

  switch (instrument.assetClass) {
    case 'EQUITY':
      return {
        assetClass: 'EQUITY',
        analytics: computeEquityAnalytics({
          peRatio: fundamentals?.peRatio ?? null,
          roePct: fundamentals?.roePct ?? null,
          debtToEquity: fundamentals?.debtToEquity ?? null,
          dividendYieldPct: fundamentals?.dividendYieldPct ?? null,
          riskFreeRatePct: instrument.currency === 'INR' ? 6.9 : 4.25,
        }),
        applicableRiskRules: [
          'Enforce single-stock concentration cap and sector cap.',
          'Check 20-day ADV participation <= 2.0%.',
        ],
        disallowedEquityMetricsOmitted: false,
      };

    case 'FIXED_INCOME':
      return {
        assetClass: 'FIXED_INCOME',
        analytics: computeCreditBondAnalytics({
          faceValue: Number(m.faceValue ?? 100),
          couponRatePct: Number(m.couponRatePct ?? 5.0),
          yearsToMaturity: Number(m.yearsToMaturity ?? 8.0),
          cleanPrice: instrument.lastPrice,
          frequency: Number(m.frequency ?? 2),
          benchmarkYieldPct: instrument.currency === 'INR' ? 6.9 : 4.25,
          creditRating: fundamentals?.creditRating ?? null,
          isSovereign: /sovereign/i.test(instrument.subClass),
        }),
        applicableRiskRules: [
          'Evaluate DV01 and +/-100bps parallel rate shock rather than equity P/E.',
          'Monitor credit spread widening and sovereign/IG rating tier.',
        ],
        disallowedEquityMetricsOmitted: true,
      };

    case 'FX': {
      const spreadBps = Number(m.centralBankSpreadBps ?? 150);
      const baseRate = 4.5;
      const quoteRate = baseRate + spreadBps / 100;
      return {
        assetClass: 'FX',
        analytics: computeFxForwardAnalytics({
          pair: instrument.symbol,
          spotRate: instrument.lastPrice,
          baseRatePct: baseRate,
          quoteRatePct: quoteRate,
          tenorDays: 90,
          annualizedVolPct: annVol252Pct || 6.5,
        }),
        applicableRiskRules: [
          'Evaluate Covered Interest Rate Parity forward points and carry yield.',
          'Enforce portfolio currency exposure cap across cross-border holdings.',
        ],
        disallowedEquityMetricsOmitted: true,
      };
    }

    case 'COMMODITY': {
      const futuresEst = Number(m.frontFuturesPrice ?? instrument.lastPrice * 1.012);
      return {
        assetClass: 'COMMODITY',
        analytics: computeCommodityCurveAnalytics({
          spotPrice: instrument.lastPrice,
          futuresPrice: futuresEst,
          tenorYears: 0.25,
          riskFreeRatePct: 4.25,
          storageCostPct: /gold/i.test(instrument.canonicalName) ? 0.35 : 2.2,
          annualizedVolPct: annVol252Pct || 18,
        }),
        applicableRiskRules: [
          'Monitor contango roll drag vs backwardation yield before holding futures-linked exposure.',
          'Apply volatility-scaled weight ceiling.',
        ],
        disallowedEquityMetricsOmitted: true,
      };
    }

    case 'DERIVATIVE':
      return {
        assetClass: 'DERIVATIVE',
        analytics: evaluateMultiLegOptionStrategy({
          spot: Number(m.underlyingSpot ?? instrument.lastPrice),
          riskFreeRatePct: Number(m.riskFreeRatePct ?? 5.0),
          legs: [
            {
              optionType: m.optionType === 'PUT' ? 'PUT' : 'CALL',
              action: 'BUY',
              strike: Number(m.strike ?? instrument.lastPrice),
              contracts: 1,
              lotSize: instrument.lotSize,
              timeToExpiryYears: Number(m.timeToExpiryYears ?? 30 / 365),
              volatilityPct: Number(m.impliedVolPct ?? 16),
            },
          ],
        }),
        applicableRiskRules: [
          'Research & simulation only by default; Risk Guardian blocks live derivatives execution.',
          'Monitor Greeks (Delta, Gamma, Theta decay, Vega) and implied volatility vs realized volatility.',
        ],
        disallowedEquityMetricsOmitted: true,
      };

    case 'FUND_REAL_ASSET':
      return {
        assetClass: 'FUND_REAL_ASSET',
        analytics: computeFundAndReitAnalytics({
          subClass: instrument.subClass,
          expenseRatioPct: fundamentals?.expenseRatioPct ?? null,
          trackingErrorPct: fundamentals?.trackingErrorPct ?? null,
          premiumDiscountPct: typeof m.premiumDiscountPct === 'number' ? m.premiumDiscountPct : null,
          spreadBps: typeof m.spreadBps === 'number' ? m.spreadBps : null,
          occupancyPct: typeof m.occupancyPct === 'number' ? m.occupancyPct : null,
          distributionYieldPct:
            typeof m.distributionYieldPct === 'number'
              ? m.distributionYieldPct
              : fundamentals?.dividendYieldPct ?? null,
          pbRatio: fundamentals?.pbRatio ?? null,
        }),
        applicableRiskRules: [
          'Evaluate expense drag, tracking error, ETF NAV premium/discount, or REIT occupancy/distribution yield.',
          'Avoid duplicating equity holdings without checking index overlap.',
        ],
        disallowedEquityMetricsOmitted: true,
      };

    case 'DIGITAL_ASSET':
      return {
        assetClass: 'DIGITAL_ASSET',
        analytics: computeDigitalAssetRiskProfile({
          dailyReturnStdDev: dailyStdDev || 0.032,
          custodyMode: 'QUALIFIED_CUSTODIAN',
          regulatoryJurisdictionFlag:
            typeof m.regulatoryJurisdictionFlag === 'string' ? m.regulatoryJurisdictionFlag : undefined,
        }),
        applicableRiskRules: [
          'Volatility annualized on 365-day 24/7 calendar basis (never 252 equity days).',
          'Enforce strict custody tiering and hard digital-asset portfolio exposure ceiling.',
        ],
        disallowedEquityMetricsOmitted: true,
      };

    default: {
      const exhaustive: never = instrument.assetClass;
      throw new Error(`Unsupported asset class: ${String(exhaustive)}`);
    }
  }
}
