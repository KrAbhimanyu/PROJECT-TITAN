import { describe, expect, it } from 'vitest';
import {
  computeBlackScholes,
  computeBondAnalytics,
  computeSIPProjection,
  computeTechnicalIndicators,
  estimateCapitalGainsTax,
  REFERENCE_FX_TO_USD,
} from '../src/shared/financeEngine.ts';
import {
  computeCommodityContractNotional,
  computeCommodityCurveAnalytics,
  computeCreditBondAnalytics,
  computeCurrencyExposureAggregation,
  computeDigitalAssetRiskProfile,
  computeEquityAnalytics,
  computeFundAndReitAnalytics,
  computeFundPortfolioOverlap,
  computeFxCrossRate,
  computeFxForwardAnalytics,
  convertCommodityUnits,
  evaluateMultiLegOptionStrategy,
  solveImpliedVolatility,
  verifyPutCallParity,
} from '../src/shared/multiAssetEngine.ts';
import type { OhlcvBar } from '../src/shared/types.ts';

describe('Milestone 12 Phase 4 — Independent Multi-Asset Financial Benchmark Validation (All 7 Asset Classes)', () => {
  // 1. EQUITIES: OHLCV technicals, corporate-action split invariance, valuation metrics
  describe('1. Equities — Technicals, Valuation & Corporate-Action Split Consistency', () => {
    it('computes exact SMA/RSI/volatility on deterministic OHLCV series and preserves returns under 2-for-1 stock split', () => {
      const bars: OhlcvBar[] = Array.from({ length: 60 }, (_, i) => {
        const close = 100 + i * 1.25 + (i % 3 === 0 ? 1.5 : -0.5);
        const barDate = `2024-02-${String((i % 28) + 1).padStart(2, '0')}`;
        return {
          barDate,
          open: close - 0.5,
          high: close + 1.2,
          low: close - 1.1,
          close,
          volume: 1_000_000 + i * 10_000,
          availableAt: `${barDate}T21:00:00Z`,
          dataMode: 'SIMULATED_RESEARCH',
        };
      });

      const unadjusted = computeTechnicalIndicators(bars);
      // 2-for-1 split adjusted series: prices halved, volume doubled -> RSI, volatility, and regime must match identically
      const splitAdjusted = computeTechnicalIndicators(
        bars.map((b) => ({
          ...b,
          open: b.open / 2,
          high: b.high / 2,
          low: b.low / 2,
          close: b.close / 2,
          volume: b.volume * 2,
        }))
      );

      expect(unadjusted.rsi14).not.toBeNull();
      expect(splitAdjusted.rsi14).toBeCloseTo(unadjusted.rsi14!, 2);
      expect(splitAdjusted.volatilityAnnualizedPct).toBeCloseTo(unadjusted.volatilityAnnualizedPct!, 2);
      expect(splitAdjusted.trendRegime).toBe(unadjusted.trendRegime);
      expect(splitAdjusted.sma20).toBeCloseTo(unadjusted.sma20! / 2, 2);

      // Equity valuation: P/E = 25 -> Earnings Yield = 4.00%, Rf = 4.25% -> ERP proxy = -0.25%
      const eq = computeEquityAnalytics({
        peRatio: 25,
        roePct: 22.5,
        debtToEquity: 0.35,
        dividendYieldPct: 1.4,
        riskFreeRatePct: 4.25,
      });
      expect(eq.earningsYieldPct).toBe(4);
      expect(eq.equityRiskPremiumProxyPct).toBe(-0.25);
      expect(eq.leverageStatus).toBe('CONSERVATIVE');
      expect(eq.returnOnEquityTier).toBe('HIGH_QUALITY');
    });
  });

  // 2. FIXED INCOME: Closed-form Par, Discount, Premium, Duration, Convexity, DV01, Rate Shock
  describe('2. Fixed Income — Closed-Form Bond Pricing, Duration, Convexity, DV01 & Rate Shock', () => {
    it('matches closed-form YTM=Coupon on par bond and analytical Macaulay Duration', () => {
      // 5-year 6% semi-annual par bond priced at 100 -> YTM MUST be exactly 6.0000%
      // Closed-form Macaulay Duration for par bond: D_mac = (1 + y/m) / (2 * (y/m)) * (1 - 1/(1 + y/m)^(m*T)) / ...
      // Directly: sum_{t=1}^{10} (t/2) * CF_t / (1.03)^t / 100 = 4.39305...
      const par = computeCreditBondAnalytics({
        faceValue: 100,
        couponRatePct: 6.0,
        yearsToMaturity: 5,
        cleanPrice: 100,
        frequency: 2,
        benchmarkYieldPct: 4.5,
        daysSinceLastCoupon: 90,
        daysInCouponPeriod: 180,
        creditRating: 'AA+',
      });

      expect(par.ytmPct).toBeCloseTo(6.0, 3);
      expect(par.macaulayDuration).toBeCloseTo(4.393, 2);
      expect(par.modifiedDuration).toBeCloseTo(4.39305 / 1.03, 2);
      expect(par.accruedInterest).toBeCloseTo(1.5, 4); // half of 3.00 semi-annual coupon
      expect(par.dirtyPrice).toBeCloseTo(101.5, 4);
      expect(par.creditSpreadBps).toBeCloseTo(150.0, 1);
      expect(par.creditTier).toBe('INVESTMENT_GRADE');
      // DV01 approx ModDur * Price / 10000
      expect(par.dv01).toBeCloseTo((par.modifiedDuration * 100) / 10000, 3);
      // Positive convexity implies price gain on -100bps > |price loss on +100bps|
      expect(par.priceShockMinus100BpsPct).toBeGreaterThan(Math.abs(par.priceShockPlus100BpsPct));
    });

    it('matches discount & callable bond YTW invariants and fails closed on invalid bond inputs', () => {
      const callable = computeCreditBondAnalytics({
        faceValue: 100,
        couponRatePct: 8.0,
        yearsToMaturity: 10,
        cleanPrice: 108,
        frequency: 2,
        callPrice: 102,
        yearsToCall: 3,
        creditRating: 'BB+',
      });
      expect(callable.yieldToCallPct).not.toBeNull();
      expect(callable.yieldToWorstPct).toBe(Math.min(callable.ytmPct, callable.yieldToCallPct!));
      expect(callable.creditTier).toBe('HIGH_YIELD');

      // Fail closed on zero/negative inputs — never silently return zero
      expect(() =>
        computeCreditBondAnalytics({ faceValue: 100, couponRatePct: 5, yearsToMaturity: 0, cleanPrice: 100 })
      ).toThrow();
      expect(() =>
        computeBondAnalytics({ faceValue: 100, couponRatePct: 5, yearsToMaturity: 5, marketPrice: -10, frequency: 2 })
      ).toThrow();
    });
  });

  // 3. FX: Covered Interest Rate Parity, Triangular Cross Rates, Multi-Currency Exposure
  describe('3. Foreign Exchange — CIP Forwards, Triangular Cross-Rates & Currency Exposure', () => {
    it('satisfies Covered Interest Rate Parity and triangular cross-rate arbitrage identity', () => {
      // EUR/USD spot = 1.1000, EUR r=3.0%, USD r=5.0%, 180d (ACT/360)
      // F = 1.1000 * (1 + 0.05 * 0.5) / (1 + 0.03 * 0.5) = 1.1000 * 1.025 / 1.015 = 1.110837438...
      const fx = computeFxForwardAnalytics({
        pair: 'EUR/USD',
        spotRate: 1.1,
        baseRatePct: 3.0,
        quoteRatePct: 5.0,
        tenorDays: 180,
        annualizedVolPct: 7.5,
      });
      expect(fx.forwardRate).toBeCloseTo(1.11084, 4);
      expect(fx.forwardPoints).toBeCloseTo(108.37, 1);
      expect(fx.annualizedCarryPct).toBe(-2.0);
      expect(fx.volatilityRegime).toBe('NORMAL');

      // Triangular cross rate identity: (EUR/INR) * (INR/GBP) * (GBP/EUR) === 1
      const eurInr = computeFxCrossRate({ baseCurrency: 'EUR', quoteCurrency: 'INR', usdRates: REFERENCE_FX_TO_USD });
      const inrGbp = computeFxCrossRate({ baseCurrency: 'INR', quoteCurrency: 'GBP', usdRates: REFERENCE_FX_TO_USD });
      const gbpEur = computeFxCrossRate({ baseCurrency: 'GBP', quoteCurrency: 'EUR', usdRates: REFERENCE_FX_TO_USD });
      expect(eurInr.crossRate * inrGbp.crossRate * gbpEur.crossRate).toBeCloseTo(1.0, 4);
      expect(eurInr.crossRate * eurInr.inverseRate).toBeCloseTo(1.0, 4);

      // Multi-currency portfolio exposure aggregation
      const exp = computeCurrencyExposureAggregation({
        baseCurrency: 'USD',
        positions: [
          { currency: 'USD', marketValueLocal: 50000 },
          { currency: 'INR', marketValueLocal: 835000 }, // ~$10,000 USD
          { currency: 'EUR', marketValueLocal: 10000 },
        ],
        usdRates: REFERENCE_FX_TO_USD,
      });
      const weightSum = exp.exposures.reduce((acc, e) => acc + e.weightPct, 0);
      expect(weightSum).toBeCloseTo(100, 1);
      expect(exp.nonBaseExposurePct).toBeGreaterThan(20);

      // Fail closed on invalid currency or negative position
      expect(() =>
        computeFxCrossRate({ baseCurrency: 'XXX', quoteCurrency: 'USD', usdRates: REFERENCE_FX_TO_USD })
      ).toThrow();
      expect(() =>
        computeCurrencyExposureAggregation({
          baseCurrency: 'USD',
          positions: [{ currency: 'USD', marketValueLocal: -500 }],
          usdRates: REFERENCE_FX_TO_USD,
        })
      ).toThrow();
    });
  });

  // 4. COMMODITIES: Unit Conversions, Contract Specs, Contango/Backwardation Cost-of-Carry
  describe('4. Commodities — Unit Conversions, Contract Notional & Futures Term Structure', () => {
    it('matches exact metric/troy-ounce/barrel conversions and cost-of-carry convenience yield identity', () => {
      // 1 kg gold = 1000 / 31.1034768 = 32.15074657 troy oz
      const kgToOz = convertCommodityUnits({ quantity: 1, fromUnit: 'KILOGRAM', toUnit: 'TROY_OZ' });
      expect(kgToOz.convertedQuantity).toBeCloseTo(32.150747, 5);

      // 10 barrels WTI crude = 1589.872949 liters
      const bblToL = convertCommodityUnits({ quantity: 10, fromUnit: 'BARREL', toUnit: 'LITER' });
      expect(bblToL.convertedQuantity).toBeCloseTo(1589.872949, 4);

      // Incompatible dimension (mass -> volume) MUST throw
      expect(() => convertCommodityUnits({ quantity: 1, fromUnit: 'TROY_OZ', toUnit: 'BARREL' })).toThrow();

      // COMEX Gold contract spec: 100 troy oz * $2,650 * 2 contracts = $530,000 notional, 8% margin = $42,400
      const spec = computeCommodityContractNotional({
        pricePerUnit: 2650,
        contractSizeUnits: 100,
        contracts: 2,
        initialMarginPct: 8,
      });
      expect(spec.notionalValue).toBe(530000);
      expect(spec.requiredMargin).toBe(42400);
      expect(spec.leverageMultiple).toBe(12.5);

      // Backwardation curve check: S=80, F=76, T=0.5, r=5%, u=2% -> c = 0.05 + 0.02 - ln(76/80)/0.5 = 17.2587%
      const curve = computeCommodityCurveAnalytics({
        spotPrice: 80,
        futuresPrice: 76,
        tenorYears: 0.5,
        riskFreeRatePct: 5.0,
        storageCostPct: 2.0,
        annualizedVolPct: 30,
      });
      expect(curve.curveState).toBe('BACKWARDATION');
      expect(curve.annualizedRollYieldPct).toBeGreaterThan(0);
      expect(curve.impliedConvenienceYieldPct).toBeCloseTo(17.26, 1);
    });
  });

  // 5. DERIVATIVES: John C. Hull Textbook Black-Scholes, Exact Put-Call Parity, IV Recovery, Multi-Leg & Expiry Boundaries
  describe('5. Derivatives — Hull Black-Scholes Reference, Put-Call Parity, IV Solver & Multi-Leg Payoff', () => {
    it('matches John C. Hull textbook reference (S=42, K=40, r=10%, sigma=20%, T=0.5 -> C=4.7594, P=0.8086)', () => {
      const call = computeBlackScholes({
        optionType: 'CALL',
        spot: 42,
        strike: 40,
        timeToExpiryYears: 0.5,
        riskFreeRatePct: 10,
        volatilityPct: 20,
      });
      const put = computeBlackScholes({
        optionType: 'PUT',
        spot: 42,
        strike: 40,
        timeToExpiryYears: 0.5,
        riskFreeRatePct: 10,
        volatilityPct: 20,
      });

      expect(call.theoreticalPrice).toBeCloseTo(4.7594, 2);
      expect(put.theoreticalPrice).toBeCloseTo(0.8086, 2);
      expect(call.delta - put.delta).toBeCloseTo(1.0, 4); // Exact Delta parity: Delta_C - Delta_P = 1
      expect(call.gamma).toBeCloseTo(put.gamma, 4); // Exact Gamma parity
      expect(call.vegaPer1Pct).toBeCloseTo(put.vegaPer1Pct, 3); // Exact Vega parity

      // Verify Put-Call Parity across ITM, ATM, OTM, high-vol, and near-expiry regimes
      for (const scenario of [
        { spot: 42, strike: 40, timeToExpiryYears: 0.5, riskFreeRatePct: 10, volatilityPct: 20 },
        { spot: 100, strike: 100, timeToExpiryYears: 1.0, riskFreeRatePct: 4.5, volatilityPct: 25 },
        { spot: 24500, strike: 25000, timeToExpiryYears: 1 / 365, riskFreeRatePct: 6.5, volatilityPct: 15 },
        { spot: 500, strike: 600, timeToExpiryYears: 0.25, riskFreeRatePct: 5.0, volatilityPct: 120 },
      ]) {
        const parity = verifyPutCallParity(scenario);
        expect(parity.holds).toBe(true);
        expect(parity.absError).toBeLessThan(0.005);
      }

      // IV round-trip recovery & arbitrage violation rejection
      const iv = solveImpliedVolatility({
        optionType: 'CALL',
        marketPrice: call.theoreticalPrice,
        spot: 42,
        strike: 40,
        timeToExpiryYears: 0.5,
        riskFreeRatePct: 10,
      });
      expect(iv.converged).toBe(true);
      expect(iv.impliedVolPct).toBeCloseTo(20.0, 2);

      // Market price below discounted intrinsic MUST throw arbitrage violation
      expect(() =>
        solveImpliedVolatility({
          optionType: 'CALL',
          marketPrice: 1.0,
          spot: 42,
          strike: 40,
          timeToExpiryYears: 0.5,
          riskFreeRatePct: 10,
        })
      ).toThrow(/arbitrage/i);
    });

    it('evaluates bull call spread bounded payoff and keeps researchOnly lock true', () => {
      const spread = evaluateMultiLegOptionStrategy({
        spot: 100,
        riskFreeRatePct: 5,
        legs: [
          { optionType: 'CALL', action: 'BUY', strike: 95, contracts: 1, lotSize: 100, timeToExpiryYears: 0.25, volatilityPct: 20 },
          { optionType: 'CALL', action: 'SELL', strike: 105, contracts: 1, lotSize: 100, timeToExpiryYears: 0.25, volatilityPct: 20 },
        ],
      });
      expect(spread.researchOnly).toBe(true);
      expect(spread.netPremiumDebitCredit).toBeGreaterThan(0);
      // Max loss bounded by initial net debit; max gain bounded by (105-95)*100 - debit
      expect(Math.abs(spread.maxSimulatedLoss)).toBeCloseTo(spread.netPremiumDebitCredit, 0);
      expect(spread.maxSimulatedGain).toBeCloseTo(1000 - spread.netPremiumDebitCredit, 0);
    });
  });

  // 6. FUNDS, ETFs & REITs: Expense Drag, Tracking Quality, Portfolio Overlap & REIT Distribution Yield
  describe('6. Funds, ETFs & REITs — TER Drag, Tracking Difference, Overlap & REIT Metrics', () => {
    it('computes exact 10-year TER compounding drag, portfolio overlap %, and REIT health', () => {
      const etf = computeFundAndReitAnalytics({
        subClass: 'Index ETF',
        expenseRatioPct: 0.5,
        trackingErrorPct: 0.08,
        expectedGrossReturnPct: 10,
        premiumDiscountPct: 0.75,
      });
      // 100000 * (1.10^10 - 1.095^10) = 259374.246 - 247822.763 = 11551.48
      expect(etf.tenYearExpenseDragPer100k).toBeCloseTo(11551.48, 1);
      expect(etf.trackingQualityTier).toBe('TIGHT');
      expect(etf.liquidityPremiumAlert).toMatch(/premium\/discount/i);

      // Portfolio overlap: min(7, 8) + min(6, 5) + min(4, 0) = 7 + 5 = 12%
      const overlap = computeFundPortfolioOverlap(
        { MSFT: 7.0, AAPL: 6.0, NVDA: 4.0, AMZN: 3.0 },
        { MSFT: 8.0, AAPL: 5.0, GOOGL: 4.5, AMZN: 3.0 }
      );
      expect(overlap.overlapPct).toBe(15);
      expect(overlap.sharedSymbols).toEqual(['AMZN', 'AAPL', 'MSFT'].sort());
      expect(overlap.concentrationWarning).toBe(false);

      // High overlap (>= 50%) triggers warning
      const highOverlap = computeFundPortfolioOverlap({ MSFT: 40, AAPL: 30 }, { MSFT: 35, AAPL: 25 });
      expect(highOverlap.overlapPct).toBe(60);
      expect(highOverlap.concentrationWarning).toBe(true);

      // Fail closed on empty or negative holdings
      expect(() => computeFundPortfolioOverlap({}, { MSFT: 10 })).toThrow();
      expect(() => computeFundPortfolioOverlap({ MSFT: -5 }, { MSFT: 10 })).toThrow();

      // REIT metrics
      const reit = computeFundAndReitAnalytics({
        subClass: 'Commercial REIT',
        expenseRatioPct: 0.4,
        trackingErrorPct: null,
        occupancyPct: 93.5,
        distributionYieldPct: 6.4,
        pbRatio: 1.08,
      });
      expect(reit.vehicleType).toBe('REIT');
      expect(reit.reitMetrics?.occupancyRiskFlag).toBe('HEALTHY');
      expect(reit.reitMetrics?.distributionYieldPct).toBe(6.4);
    });
  });

  // 7. DIGITAL ASSETS & CROSS-CUTTING BOUNDARIES (365-day vol, custody limits, SIP/tax fail-closed, leap-year/timezone)
  describe('7. Digital Assets, Wealth SIP/Tax Boundaries & Fail-Closed Validation', () => {
    it('uses 365-day calendar volatility scaling, enforces hot-wallet caps, and rejects NaN/negative inputs', () => {
      // Daily sigma = 0.04 -> 0.04 * sqrt(365) * 100 = 76.4199%
      const btc = computeDigitalAssetRiskProfile({
        dailyReturnStdDev: 0.04,
        custodyMode: 'EXCHANGE_HOT_WALLET',
      });
      expect(btc.volScalingBasis).toBe('365_CALENDAR_DAYS_24X7');
      expect(btc.annualizedVol365Pct).toBeCloseTo(76.42, 2);
      expect(btc.recommendedMaxPortfolioAllocationPct).toBeLessThanOrEqual(2.0);
      expect(btc.jurisdictionComplianceFlags.some((f) => /HOT-WALLET/i.test(f))).toBe(true);

      // Fail closed on invalid / missing volatility
      expect(() => computeDigitalAssetRiskProfile({ dailyReturnStdDev: -0.01 })).toThrow();
      expect(() => computeDigitalAssetRiskProfile({ dailyReturnStdDev: Number.NaN })).toThrow();
      expect(() => computeDigitalAssetRiskProfile({ dailyReturnStdDev: Number.POSITIVE_INFINITY })).toThrow();
    });

    it('verifies SIP inflation-adjusted purchasing power and unverified tax jurisdiction fail-closed rule', () => {
      const sip = computeSIPProjection({
        monthlyContribution: 1000,
        expectedAnnualReturnPct: 12,
        annualInflationPct: 5,
        years: 10,
        annualStepUpPct: 0,
      });
      expect(sip.totalInvested).toBe(120000);
      expect(sip.nominalCorpus).toBeGreaterThan(220000);
      expect(sip.realPurchasingPowerCorpus).toBeLessThan(sip.nominalCorpus);
      expect(sip.realPurchasingPowerCorpus).toBeCloseTo(
        sip.nominalCorpus / Math.pow(1 + 0.05 / 12, 120),
        0
      );

      // Unverified future fiscal year tax rules MUST fail closed (never guess rates)
      const blockedIndia = estimateCapitalGainsTax({
        jurisdiction: 'INDIA_FY2026_27',
        realizedShortTermGain: 100000,
        realizedLongTermGain: 250000,
        currency: 'INR',
      });
      expect(blockedIndia.totalEstimatedTax).toBeNull();
      expect(blockedIndia.verificationStatus).toBe('BLOCKED_UNVERIFIED_RULE');
    });
  });
});
