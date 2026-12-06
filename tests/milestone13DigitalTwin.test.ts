import express from 'express';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type Database from 'better-sqlite3';
import { getDb } from '../src/server/db/database.ts';
import { createApiV1Router } from '../src/server/routes/apiV1.ts';
import {
  comparePortfolioAllocations,
  runConfigurableDigitalTwinScenario,
  type DigitalTwinHoldingInput,
} from '../src/shared/digitalTwinEngine.ts';

describe('Milestone 13 — Configurable Portfolio Digital Twin & Rebalance Comparator', () => {
  const sampleHoldings: DigitalTwinHoldingInput[] = [
    {
      instrumentId: 'inst-us-tech',
      symbol: 'MSFT',
      canonicalName: 'Microsoft Corp',
      assetClass: 'EQUITY',
      sector: 'Technology',
      currency: 'USD',
      quantity: 100,
      avgCost: 350,
      lastPrice: 400,
    },
    {
      instrumentId: 'inst-in-eq',
      symbol: 'RELIANCE.NS',
      canonicalName: 'Reliance Industries',
      assetClass: 'EQUITY',
      sector: 'Energy',
      currency: 'INR',
      quantity: 500,
      avgCost: 2500,
      lastPrice: 2800,
    },
    {
      instrumentId: 'inst-us-bond',
      symbol: 'UST10Y',
      canonicalName: 'US 10Y Treasury',
      assetClass: 'FIXED_INCOME',
      sector: 'Sovereign',
      currency: 'USD',
      quantity: 200,
      avgCost: 98,
      lastPrice: 100,
    },
    {
      instrumentId: 'inst-gold',
      symbol: 'XAUUSD',
      canonicalName: 'Gold Spot',
      assetClass: 'COMMODITY',
      sector: 'Precious Metals',
      currency: 'USD',
      quantity: 5,
      avgCost: 2200,
      lastPrice: 2400,
    },
  ];

  let db: Database.Database;
  let app: express.Express;

  beforeAll(() => {
    db = getDb(':memory:');
    app = express();
    app.use(express.json());
    app.use('/api/v1', createApiV1Router(db));
  });

  afterAll(() => {
    db.close();
  });

  it('computes monotonically deeper equity drawdowns across -10%, -20%, and -30% shocks with exact attribution sums', () => {
    const s10 = runConfigurableDigitalTwinScenario(sampleHoldings, 10_000, {
      scenarioName: 'Eq -10%',
      equityShockPct: -10,
      interestRateShockBps: 0,
      inflationShockPct: 0,
    });
    const s20 = runConfigurableDigitalTwinScenario(sampleHoldings, 10_000, {
      scenarioName: 'Eq -20%',
      equityShockPct: -20,
      interestRateShockBps: 0,
      inflationShockPct: 0,
    });
    const s30 = runConfigurableDigitalTwinScenario(sampleHoldings, 10_000, {
      scenarioName: 'Eq -30%',
      equityShockPct: -30,
      interestRateShockBps: 0,
      inflationShockPct: 0,
    });

    expect(s10.dataMode).toBe('SIMULATED_RESEARCH');
    expect(s10.stressedValueUsd).toBeGreaterThan(s20.stressedValueUsd);
    expect(s20.stressedValueUsd).toBeGreaterThan(s30.stressedValueUsd);

    // Attribution sum by asset class must reconcile with total absoluteChangeUsd within $0.10 rounding
    const sumImpact = s20.assetClassContribution.reduce((acc, a) => acc + a.impactUsd, 0);
    expect(Math.abs(sumImpact - s20.absoluteChangeUsd)).toBeLessThan(0.1);
  });

  it('models rate duration/convexity, INR FX translation, inflation purchasing power, commodity, sector, correlation, and liquidity shocks', () => {
    const res = runConfigurableDigitalTwinScenario(sampleHoldings, 10_000, {
      scenarioName: 'Combined Macro & FX Stress',
      equityShockPct: -15,
      interestRateShockBps: 200,
      inflationShockPct: 4.0,
      fxShockPctByCurrency: { INR: -10 },
      commodityShockPct: 20,
      sectorShocksPct: { Technology: -12 },
      correlationBreakdownMultiplier: 1.6,
      liquidityHaircutPct: 3.0,
    });

    // Real purchasing power must be strictly less than nominal stressed value under +4% inflation
    expect(res.realPurchasingPowerValueUsd).toBeLessThan(res.stressedValueUsd);

    // Bonds must decline under +200bps rate shock
    const bondRow = res.riskContributionByHolding.find((h) => h.symbol === 'UST10Y');
    expect(bondRow!.pnlUsd).toBeLessThan(0);

    // Gold commodity gains under +20% commodity shock
    const goldRow = res.riskContributionByHolding.find((h) => h.symbol === 'XAUUSD');
    expect(goldRow!.pnlUsd).toBeGreaterThan(0);

    // INR currency bucket must show explicit negative FX impact
    const inrBucket = res.currencyContribution.find((c) => c.currency === 'INR');
    expect(inrBucket!.fxImpactUsd).toBeLessThan(0);

    // USD currency bucket has 0 FX translation impact
    const usdBucket = res.currencyContribution.find((c) => c.currency === 'USD');
    expect(usdBucket!.fxImpactUsd).toBe(0);
  });

  it('compares current vs proposed portfolio allocation without auto-executing and validates weight invariants', () => {
    const cmp = comparePortfolioAllocations(sampleHoldings, 10_000, {
      proposedWeightsBySymbol: {
        MSFT: 25,
        'RELIANCE.NS': 20,
        UST10Y: 30,
        XAUUSD: 15,
      },
      transactionCostBps: 20,
      taxJurisdiction: 'US_FEDERAL_2026',
    });

    expect(cmp.dataMode).toBe('SIMULATED_RESEARCH');
    expect(cmp.executionStatus).toBe('SIMULATION_ONLY_NO_AUTO_REBALANCE');
    expect(cmp.proposedCashWeightPct).toBeCloseTo(10, 1);
    expect(cmp.estimatedTransactionCostUsd).toBeGreaterThan(0);
    // Shifting from concentrated MSFT into UST10Y lowers portfolio volatility proxy
    expect(cmp.riskComparison.volatilityDeltaPct).toBeLessThan(0);

    // Reject weights summing > 100%
    expect(() =>
      comparePortfolioAllocations(sampleHoldings, 10_000, {
        proposedWeightsBySymbol: { MSFT: 70, UST10Y: 50 },
      })
    ).toThrow(/INVALID_WEIGHT_SUM/);
  });

  it('serves Digital Twin presets, stress simulation, and allocation comparison over HTTP API', async () => {
    const presets = await request(app).get('/api/v1/portfolios/digital-twin/presets');
    expect(presets.status).toBe(200);
    expect(presets.body.data.presets.length).toBeGreaterThanOrEqual(6);

    const sim = await request(app).post('/api/v1/portfolios/digital-twin/simulate').send({
      portfolioId: 'port-global-core',
      scenarioName: 'API Stress Test',
      equityShockPct: -20,
      interestRateShockBps: 150,
      inflationShockPct: 2.5,
      fxShockPctByCurrency: { INR: -8 },
      commodityShockPct: 12,
      correlationBreakdownMultiplier: 1.4,
      liquidityHaircutPct: 2.0,
    });
    expect(sim.status).toBe(200);
    expect(sim.body.data.dataMode).toBe('SIMULATED_RESEARCH');
    expect(sim.body.data.pctChange).toBeLessThan(0);

    const cmp = await request(app).post('/api/v1/portfolios/digital-twin/compare').send({
      portfolioId: 'port-global-core',
      proposedWeightsBySymbol: { MSFT: 15, 'RELIANCE.NS': 15 },
      transactionCostBps: 15,
      taxJurisdiction: 'INDIA_FY2025_26',
    });
    expect(cmp.status).toBe(200);
    expect(cmp.body.data.executionStatus).toBe('SIMULATION_ONLY_NO_AUTO_REBALANCE');
  });
});
