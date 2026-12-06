import Database from 'better-sqlite3';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

let dbInstance: Database.Database | null = null;

export function getDb(customPath?: string): Database.Database {
  if (dbInstance && !customPath) return dbInstance;

  const dbPath = customPath ?? process.env.TITAN_DB_PATH ?? path.resolve(process.cwd(), 'data', 'titan.db');
  if (dbPath !== ':memory:') {
    fs.mkdirSync(path.dirname(dbPath), { recursive: true });
  }

  const db = new Database(dbPath);
  db.pragma('journal_mode = WAL');
  db.pragma('foreign_keys = ON');
  db.pragma('busy_timeout = 5000');

  runMigrations(db);
  seedReferenceData(db);

  if (!customPath) {
    dbInstance = db;
  }
  return db;
}

export function runMigrations(db: Database.Database): void {
  const migrationsDir = path.resolve(__dirname, 'migrations');
  db.exec(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      version TEXT PRIMARY KEY,
      applied_at_utc TEXT NOT NULL,
      checksum TEXT NOT NULL
    );
  `);

  const files = fs
    .readdirSync(migrationsDir)
    .filter((f) => f.endsWith('.sql') && !f.endsWith('.down.sql'))
    .sort();

  const appliedStmt = db.prepare('SELECT version FROM schema_migrations WHERE version = ?');
  const insertStmt = db.prepare(
    'INSERT INTO schema_migrations (version, applied_at_utc, checksum) VALUES (?, ?, ?)'
  );

  for (const file of files) {
    const version = file.replace(/\.sql$/, '');
    if (appliedStmt.get(version)) continue;

    const sql = fs.readFileSync(path.join(migrationsDir, file), 'utf8');
    const checksum = crypto.createHash('sha256').update(sql).digest('hex');

    const tx = db.transaction(() => {
      db.exec(sql);
      insertStmt.run(version, new Date().toISOString(), checksum);
    });
    tx();
  }
}

/**
 * Deterministic pseudo-random series generator so reference OHLCV datasets are 100% reproducible,
 * never silently fabricated as live prices, and explicitly tagged SIMULATED_RESEARCH.
 */
function seededRandom(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (1664525 * state + 1013904223) >>> 0;
    return state / 4294967296;
  };
}

function generateDeterministicOhlcv(
  basePrice: number,
  annualVol: number,
  annualDrift: number,
  avgVolume: number,
  seed: number,
  days = 180
) {
  const rand = seededRandom(seed);
  const bars: Array<{
    barDate: string;
    open: number;
    high: number;
    low: number;
    close: number;
    volume: number;
    availableAt: string;
  }> = [];

  const dt = 1 / 252;
  const dailySigma = annualVol * Math.sqrt(dt);
  const dailyMu = annualDrift * dt;
  let price = basePrice * 0.88;

  const endDate = new Date('2026-12-04T00:00:00Z');
  const dates: Date[] = [];
  const cursor = new Date(endDate);
  while (dates.length < days) {
    const day = cursor.getUTCDay();
    if (day !== 0 && day !== 6) {
      dates.push(new Date(cursor));
    }
    cursor.setUTCDate(cursor.getUTCDate() - 1);
  }
  dates.reverse();

  for (const d of dates) {
    // Box-Muller normal variate
    const u1 = Math.max(1e-6, rand());
    const u2 = rand();
    const z = Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2);

    const gap = (rand() - 0.5) * dailySigma * 0.45;
    const open = Math.max(0.01, Number((price * (1 + gap)).toFixed(4)));
    const ret = dailyMu + dailySigma * z;
    const close = Math.max(0.01, Number((open * Math.exp(ret)).toFixed(4)));
    const intraRange = Math.abs(z) * dailySigma * 0.65 + dailySigma * 0.35;
    const high = Number((Math.max(open, close) * (1 + intraRange * 0.5)).toFixed(4));
    const low = Math.max(0.01, Number((Math.min(open, close) * (1 - intraRange * 0.5)).toFixed(4)));
    const volume = Math.round(avgVolume * (0.65 + rand() * 0.85));
    const barDate = d.toISOString().slice(0, 10);
    const availableAt = `${barDate}T21:00:00.000Z`;

    bars.push({ barDate, open, high, low, close, volume, availableAt });
    price = close;
  }

  return bars;
}

export function seedReferenceData(db: Database.Database): void {
  const existingExchanges = (db.prepare('SELECT COUNT(*) as c FROM exchanges').get() as { c: number }).c;
  if (existingExchanges > 0) return;

  const nowUtc = new Date().toISOString();

  const tx = db.transaction(() => {
    // 1. Global Exchanges (Primary India + US + Expansion markets)
    const insertExchange = db.prepare(`
      INSERT INTO exchanges (code, name, country, region, currency, timezone, open_time_local, close_time_local, tier, coverage_status, holidays_json)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    const exchanges = [
      ['NSE', 'National Stock Exchange of India', 'India', 'South Asia', 'INR', 'Asia/Kolkata', '09:15', '15:30', 'PRIMARY', 'ACTIVE_RESEARCH', JSON.stringify(['2026-01-26', '2026-03-04', '2026-08-15', '2026-10-02', '2026-11-09', '2026-12-25'])],
      ['BSE', 'Bombay Stock Exchange', 'India', 'South Asia', 'INR', 'Asia/Kolkata', '09:15', '15:30', 'PRIMARY', 'ACTIVE_RESEARCH', JSON.stringify(['2026-01-26', '2026-03-04', '2026-08-15', '2026-10-02', '2026-11-09', '2026-12-25'])],
      ['NYSE', 'New York Stock Exchange', 'United States', 'North America', 'USD', 'America/New_York', '09:30', '16:00', 'PRIMARY', 'ACTIVE_RESEARCH', JSON.stringify(['2026-01-01', '2026-01-19', '2026-07-03', '2026-11-26', '2026-12-25'])],
      ['NASDAQ', 'Nasdaq Stock Market', 'United States', 'North America', 'USD', 'America/New_York', '09:30', '16:00', 'PRIMARY', 'ACTIVE_RESEARCH', JSON.stringify(['2026-01-01', '2026-01-19', '2026-07-03', '2026-11-26', '2026-12-25'])],
      ['LSE', 'London Stock Exchange', 'United Kingdom', 'Europe', 'GBP', 'Europe/London', '08:00', '16:30', 'EXPANSION', 'EXPANSION_READY', JSON.stringify(['2026-01-01', '2026-12-25', '2026-12-28'])],
      ['TSE', 'Tokyo Stock Exchange', 'Japan', 'Asia Pacific', 'JPY', 'Asia/Tokyo', '09:00', '15:00', 'EXPANSION', 'EXPANSION_READY', JSON.stringify(['2026-01-01', '2026-01-02', '2026-12-31'])],
      ['SGX', 'Singapore Exchange', 'Singapore', 'Asia Pacific', 'SGD', 'Asia/Singapore', '09:00', '17:00', 'EXPANSION', 'EXPANSION_READY', JSON.stringify(['2026-01-01', '2026-12-25'])],
      ['DFM', 'Dubai Financial Market', 'UAE', 'Middle East', 'AED', 'Asia/Dubai', '10:00', '14:45', 'EXPANSION', 'EXPANSION_READY', JSON.stringify(['2026-01-01', '2026-12-02'])],
      ['GLOBAL_OTC', 'Global FX, Sovereign Bond & Spot Venue', 'Global', 'Global', 'USD', 'UTC', '00:00', '23:59', 'PRIMARY', 'ACTIVE_RESEARCH', JSON.stringify([])],
    ];
    for (const ex of exchanges) insertExchange.run(...ex);

    // 2. Canonical Multi-Asset Instrument Registry (All 7 Asset Classes)
    const insertInstrument = db.prepare(`
      INSERT INTO instruments (
        id, symbol, canonical_name, exchange_code, asset_class, sub_class, sector, currency, country,
        isin, lot_size, tick_size, last_price, prev_close, day_high, day_low, volume_20d_avg,
        market_cap_usd_bn, data_mode, provider_id, as_of_utc, metadata_json
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    const insertBar = db.prepare(`
      INSERT INTO ohlcv_bars (instrument_id, bar_date, open, high, low, close, volume, available_at_utc, data_mode)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    const insertFund = db.prepare(`
      INSERT INTO fundamentals (
        id, instrument_id, period_end, available_at_utc, revenue_bn, net_income_bn, eps, pe_ratio,
        pb_ratio, ev_ebitda, roe_pct, debt_to_equity, dividend_yield_pct, free_cash_flow_bn,
        credit_rating, expense_ratio_pct, aum_bn, tracking_error_pct, provenance
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    type SeedInst = {
      id: string;
      symbol: string;
      name: string;
      exchange: string;
      assetClass: string;
      subClass: string;
      sector: string;
      currency: string;
      country: string;
      isin: string | null;
      lotSize: number;
      tickSize: number;
      basePrice: number;
      vol: number;
      drift: number;
      adv: number;
      mcapUsdBn: number | null;
      seed: number;
      meta: Record<string, unknown>;
      fund: {
        rev?: number; ni?: number; eps?: number; pe?: number; pb?: number; evEbitda?: number;
        roe?: number; dte?: number; div?: number; fcf?: number; rating?: string;
        expenseRatio?: number; aum?: number; trackingError?: number;
      };
    };

    const instruments: SeedInst[] = [
      // Indian Equities (NSE / BSE)
      { id: 'inst-nse-reliance', symbol: 'RELIANCE.NS', name: 'Reliance Industries Ltd', exchange: 'NSE', assetClass: 'EQUITY', subClass: 'Large Cap Equity', sector: 'Energy & Conglomerate', currency: 'INR', country: 'India', isin: 'INE002A01018', lotSize: 1, tickSize: 0.05, basePrice: 2890, vol: 0.22, drift: 0.11, adv: 7400000, mcapUsdBn: 232, seed: 101, meta: { indexMember: 'NIFTY 50' }, fund: { rev: 112.4, ni: 9.1, eps: 108.5, pe: 26.6, pb: 2.35, evEbitda: 13.8, roe: 9.8, dte: 0.41, div: 0.35, fcf: 4.8 } },
      { id: 'inst-nse-tcs', symbol: 'TCS.NS', name: 'Tata Consultancy Services Ltd', exchange: 'NSE', assetClass: 'EQUITY', subClass: 'Large Cap Equity', sector: 'Information Technology', currency: 'INR', country: 'India', isin: 'INE467B01029', lotSize: 1, tickSize: 0.05, basePrice: 4120, vol: 0.19, drift: 0.09, adv: 2600000, mcapUsdBn: 176, seed: 102, meta: { indexMember: 'NIFTY 50' }, fund: { rev: 29.8, ni: 5.7, eps: 132.2, pe: 31.1, pb: 14.9, evEbitda: 21.4, roe: 51.2, dte: 0.08, div: 1.45, fcf: 5.3 } },
      { id: 'inst-nse-hdfcbank', symbol: 'HDFCBANK.NS', name: 'HDFC Bank Ltd', exchange: 'NSE', assetClass: 'EQUITY', subClass: 'Large Cap Equity', sector: 'Financial Services', currency: 'INR', country: 'India', isin: 'INE040A01034', lotSize: 1, tickSize: 0.05, basePrice: 1745, vol: 0.21, drift: 0.1, adv: 14800000, mcapUsdBn: 158, seed: 103, meta: { indexMember: 'NIFTY 50' }, fund: { rev: 34.2, ni: 7.9, eps: 86.4, pe: 20.2, pb: 2.85, evEbitda: 14.1, roe: 16.4, dte: 1.15, div: 1.12, fcf: 6.1 } },
      { id: 'inst-bse-infy', symbol: 'INFY.BO', name: 'Infosys Ltd', exchange: 'BSE', assetClass: 'EQUITY', subClass: 'Large Cap Equity', sector: 'Information Technology', currency: 'INR', country: 'India', isin: 'INE009A01021', lotSize: 1, tickSize: 0.05, basePrice: 1860, vol: 0.23, drift: 0.08, adv: 6200000, mcapUsdBn: 91, seed: 104, meta: { indexMember: 'SENSEX' }, fund: { rev: 18.9, ni: 3.3, eps: 66.1, pe: 28.1, pb: 8.6, evEbitda: 18.7, roe: 31.8, dte: 0.11, div: 2.05, fcf: 3.1 } },
      // US Equities (NASDAQ / NYSE)
      { id: 'inst-nasdaq-aapl', symbol: 'AAPL', name: 'Apple Inc.', exchange: 'NASDAQ', assetClass: 'EQUITY', subClass: 'Large Cap Equity', sector: 'Information Technology', currency: 'USD', country: 'United States', isin: 'US0378331005', lotSize: 1, tickSize: 0.01, basePrice: 234, vol: 0.24, drift: 0.13, adv: 52000000, mcapUsdBn: 3540, seed: 201, meta: { indexMember: 'S&P 500' }, fund: { rev: 391.0, ni: 99.8, eps: 6.57, pe: 35.6, pb: 48.2, evEbitda: 26.1, roe: 147.0, dte: 1.45, div: 0.44, fcf: 108.4 } },
      { id: 'inst-nasdaq-msft', symbol: 'MSFT', name: 'Microsoft Corporation', exchange: 'NASDAQ', assetClass: 'EQUITY', subClass: 'Large Cap Equity', sector: 'Information Technology', currency: 'USD', country: 'United States', isin: 'US5949181045', lotSize: 1, tickSize: 0.01, basePrice: 438, vol: 0.23, drift: 0.14, adv: 21500000, mcapUsdBn: 3250, seed: 202, meta: { indexMember: 'S&P 500' }, fund: { rev: 254.2, ni: 90.5, eps: 12.14, pe: 36.1, pb: 12.1, evEbitda: 24.8, roe: 36.4, dte: 0.35, div: 0.72, fcf: 74.1 } },
      { id: 'inst-nasdaq-nvda', symbol: 'NVDA', name: 'NVIDIA Corporation', exchange: 'NASDAQ', assetClass: 'EQUITY', subClass: 'Semiconductors', sector: 'Information Technology', currency: 'USD', country: 'United States', isin: 'US67066G1040', lotSize: 1, tickSize: 0.01, basePrice: 138, vol: 0.46, drift: 0.24, adv: 290000000, mcapUsdBn: 3380, seed: 203, meta: { indexMember: 'S&P 500' }, fund: { rev: 113.3, ni: 63.1, eps: 2.58, pe: 53.5, pb: 51.4, evEbitda: 44.2, roe: 115.0, dte: 0.17, div: 0.03, fcf: 56.2 } },
      { id: 'inst-nyse-jpm', symbol: 'JPM', name: 'JPMorgan Chase & Co.', exchange: 'NYSE', assetClass: 'EQUITY', subClass: 'Large Cap Equity', sector: 'Financial Services', currency: 'USD', country: 'United States', isin: 'US46625H1005', lotSize: 1, tickSize: 0.01, basePrice: 242, vol: 0.22, drift: 0.12, adv: 9200000, mcapUsdBn: 685, seed: 204, meta: { indexMember: 'DOW 30' }, fund: { rev: 168.5, ni: 54.2, eps: 18.6, pe: 13.0, pb: 2.1, evEbitda: 9.8, roe: 17.2, dte: 1.32, div: 2.08, fcf: 44.0 } },
      // Expansion Equities (LSE / TSE / SGX)
      { id: 'inst-lse-azn', symbol: 'AZN.L', name: 'AstraZeneca PLC', exchange: 'LSE', assetClass: 'EQUITY', subClass: 'International Equity', sector: 'Healthcare', currency: 'GBP', country: 'United Kingdom', isin: 'GB0009895292', lotSize: 1, tickSize: 0.05, basePrice: 114.5, vol: 0.21, drift: 0.08, adv: 1900000, mcapUsdBn: 224, seed: 301, meta: { indexMember: 'FTSE 100' }, fund: { rev: 51.4, ni: 7.4, eps: 4.78, pe: 23.9, pb: 5.2, evEbitda: 15.1, roe: 19.4, dte: 0.78, div: 2.15, fcf: 8.6 } },
      { id: 'inst-tse-7203', symbol: '7203.T', name: 'Toyota Motor Corporation', exchange: 'TSE', assetClass: 'EQUITY', subClass: 'International Equity', sector: 'Consumer Discretionary', currency: 'JPY', country: 'Japan', isin: 'JP3633400001', lotSize: 100, tickSize: 1, basePrice: 2780, vol: 0.25, drift: 0.07, adv: 22000000, mcapUsdBn: 248, seed: 302, meta: { indexMember: 'NIKKEI 225' }, fund: { rev: 312.0, ni: 32.1, eps: 245, pe: 11.3, pb: 1.08, evEbitda: 8.9, roe: 14.1, dte: 1.04, div: 2.7, fcf: 26.5 } },
      // Fixed Income (Sovereign & Corporate Bonds)
      { id: 'inst-bond-us10y', symbol: 'UST-10Y', name: 'US Treasury 10-Year Benchmark Bond (4.25% 2036)', exchange: 'GLOBAL_OTC', assetClass: 'FIXED_INCOME', subClass: 'Sovereign Bond', sector: 'Government Fixed Income', currency: 'USD', country: 'United States', isin: 'US912828YV68', lotSize: 1, tickSize: 0.01, basePrice: 99.15, vol: 0.075, drift: 0.01, adv: 8500000, mcapUsdBn: null, seed: 401, meta: { faceValue: 100, couponRatePct: 4.25, yearsToMaturity: 9.4, frequency: 2, creditSpreadBps: 0 }, fund: { rating: 'AA+ / Aaa', div: 4.28 } },
      { id: 'inst-bond-in10y', symbol: 'IN-GSEC-10Y', name: 'India 10-Year Sovereign G-Sec (7.10% 2036)', exchange: 'NSE', assetClass: 'FIXED_INCOME', subClass: 'Sovereign Bond', sector: 'Government Fixed Income', currency: 'INR', country: 'India', isin: 'IN0020240019', lotSize: 1, tickSize: 0.01, basePrice: 101.4, vol: 0.06, drift: 0.015, adv: 4200000, mcapUsdBn: null, seed: 402, meta: { faceValue: 100, couponRatePct: 7.1, yearsToMaturity: 9.1, frequency: 2, creditSpreadBps: 255 }, fund: { rating: 'BBB- / Baa3', div: 6.91 } },
      { id: 'inst-bond-igcorp', symbol: 'LQD-CORP', name: 'US Investment Grade Corporate Bond Composite (5.35% 2033)', exchange: 'NYSE', assetClass: 'FIXED_INCOME', subClass: 'Corporate Bond', sector: 'Corporate Credit', currency: 'USD', country: 'United States', isin: 'US4642872422', lotSize: 1, tickSize: 0.01, basePrice: 108.6, vol: 0.09, drift: 0.02, adv: 18500000, mcapUsdBn: null, seed: 403, meta: { faceValue: 100, couponRatePct: 5.35, yearsToMaturity: 6.8, frequency: 2, creditSpreadBps: 112 }, fund: { rating: 'A-', div: 4.92, expenseRatio: 0.14, aum: 31.4 } },
      // Foreign Exchange (FX)
      { id: 'inst-fx-usdinr', symbol: 'USD/INR', name: 'US Dollar / Indian Rupee Spot', exchange: 'GLOBAL_OTC', assetClass: 'FX', subClass: 'Emerging Market FX', sector: 'Foreign Exchange', currency: 'INR', country: 'Global', isin: null, lotSize: 1000, tickSize: 0.0025, basePrice: 84.38, vol: 0.055, drift: 0.022, adv: 95000000, mcapUsdBn: null, seed: 501, meta: { baseCcy: 'USD', quoteCcy: 'INR', centralBankSpreadBps: 200 }, fund: {} },
      { id: 'inst-fx-eurusd', symbol: 'EUR/USD', name: 'Euro / US Dollar Spot', exchange: 'GLOBAL_OTC', assetClass: 'FX', subClass: 'Major FX Pair', sector: 'Foreign Exchange', currency: 'USD', country: 'Global', isin: null, lotSize: 1000, tickSize: 0.0001, basePrice: 1.078, vol: 0.078, drift: 0.005, adv: 145000000, mcapUsdBn: null, seed: 502, meta: { baseCcy: 'EUR', quoteCcy: 'USD', centralBankSpreadBps: -125 }, fund: {} },
      // Commodities
      { id: 'inst-cmd-gold', symbol: 'XAU/USD', name: 'Gold Spot (Troy Ounce)', exchange: 'GLOBAL_OTC', assetClass: 'COMMODITY', subClass: 'Precious Metals', sector: 'Commodities', currency: 'USD', country: 'Global', isin: null, lotSize: 1, tickSize: 0.1, basePrice: 2665, vol: 0.15, drift: 0.11, adv: 12000000, mcapUsdBn: null, seed: 601, meta: { unit: 'Troy Ounce', inventorySignal: 'Central Bank Accumulation' }, fund: {} },
      { id: 'inst-cmd-brent', symbol: 'BRENT', name: 'Brent Crude Oil Benchmark', exchange: 'GLOBAL_OTC', assetClass: 'COMMODITY', subClass: 'Energy', sector: 'Commodities', currency: 'USD', country: 'Global', isin: null, lotSize: 1, tickSize: 0.01, basePrice: 73.4, vol: 0.31, drift: 0.02, adv: 18000000, mcapUsdBn: null, seed: 602, meta: { unit: 'Barrel', inventorySignal: 'OPEC+ Quota Watch' }, fund: {} },
      // Derivatives (Research & Simulation Only by Default)
      { id: 'inst-drv-nifty-call', symbol: 'NIFTY-24500CE', name: 'NIFTY 50 Index Call Option (Strike 24500, 30D)', exchange: 'NSE', assetClass: 'DERIVATIVE', subClass: 'Index Option', sector: 'Index Derivatives', currency: 'INR', country: 'India', isin: null, lotSize: 25, tickSize: 0.05, basePrice: 342, vol: 0.16, drift: 0.05, adv: 4600000, mcapUsdBn: null, seed: 701, meta: { optionType: 'CALL', underlyingSpot: 24420, strike: 24500, timeToExpiryYears: 30 / 365, riskFreeRatePct: 6.75, impliedVolPct: 14.8, openInterest: 3420000, putCallRatio: 1.14 }, fund: {} },
      { id: 'inst-drv-spy-put', symbol: 'SPY-585P', name: 'S&P 500 ETF Put Option (Strike 585, 45D)', exchange: 'NYSE', assetClass: 'DERIVATIVE', subClass: 'Equity ETF Option', sector: 'Index Derivatives', currency: 'USD', country: 'United States', isin: null, lotSize: 100, tickSize: 0.01, basePrice: 9.45, vol: 0.17, drift: -0.02, adv: 2100000, mcapUsdBn: null, seed: 702, meta: { optionType: 'PUT', underlyingSpot: 594, strike: 585, timeToExpiryYears: 45 / 365, riskFreeRatePct: 4.5, impliedVolPct: 15.6, openInterest: 1850000, putCallRatio: 0.94 }, fund: {} },
      // Funds, ETFs & Real Assets
      { id: 'inst-etf-spy', symbol: 'SPY', name: 'SPDR S&P 500 ETF Trust', exchange: 'NYSE', assetClass: 'FUND_REAL_ASSET', subClass: 'Broad Market ETF', sector: 'Index Fund / ETF', currency: 'USD', country: 'United States', isin: 'US78462F1030', lotSize: 1, tickSize: 0.01, basePrice: 594, vol: 0.15, drift: 0.11, adv: 48000000, mcapUsdBn: 615, seed: 801, meta: { underlyingIndex: 'S&P 500', premiumDiscountPct: 0.02, spreadBps: 1.2 }, fund: { div: 1.24, expenseRatio: 0.0945, aum: 615.0, trackingError: 0.04 } },
      { id: 'inst-etf-niftybees', symbol: 'NIFTYBEES.NS', name: 'Nippon India ETF Nifty 50 BeES', exchange: 'NSE', assetClass: 'FUND_REAL_ASSET', subClass: 'India Index ETF', sector: 'Index Fund / ETF', currency: 'INR', country: 'India', isin: 'INF204KB14I2', lotSize: 1, tickSize: 0.01, basePrice: 274.5, vol: 0.145, drift: 0.125, adv: 5900000, mcapUsdBn: 4.1, seed: 802, meta: { underlyingIndex: 'NIFTY 50 TRI', premiumDiscountPct: 0.05, spreadBps: 3.1 }, fund: { div: 0.0, expenseRatio: 0.04, aum: 4.1, trackingError: 0.06 } },
      { id: 'inst-mf-ppfas', symbol: 'PPFAS-FLEXI', name: 'Parag Parikh Flexi Cap Fund (Direct Growth)', exchange: 'NSE', assetClass: 'FUND_REAL_ASSET', subClass: 'Mutual Fund (Direct)', sector: 'Flexi-Cap Mutual Fund', currency: 'INR', country: 'India', isin: 'INF879O01027', lotSize: 1, tickSize: 0.01, basePrice: 84.6, vol: 0.135, drift: 0.155, adv: 1500000, mcapUsdBn: 9.8, seed: 803, meta: { planType: 'Direct Growth', benchmark: 'NIFTY 500 TRI', overlapWithNifty50Pct: 38.4, manager: 'Rajeev Thakkar' }, fund: { expenseRatio: 0.62, aum: 9.8, trackingError: 4.8 } },
      { id: 'inst-reit-embassy', symbol: 'EMBASSY.NS', name: 'Embassy Office Parks REIT', exchange: 'NSE', assetClass: 'FUND_REAL_ASSET', subClass: 'Commercial REIT', sector: 'Real Estate', currency: 'INR', country: 'India', isin: 'INE041025011', lotSize: 1, tickSize: 0.05, basePrice: 382, vol: 0.16, drift: 0.06, adv: 1100000, mcapUsdBn: 4.3, seed: 804, meta: { occupancyPct: 87.5, distributionYieldPct: 5.85 }, fund: { div: 5.85, pb: 1.48, dte: 0.62, aum: 4.3 } },
      // Digital Assets (Research & Custody Risk Monitored)
      { id: 'inst-crypto-btc', symbol: 'BTC/USD', name: 'Bitcoin Spot Reference', exchange: 'GLOBAL_OTC', assetClass: 'DIGITAL_ASSET', subClass: 'Layer-1 Digital Asset', sector: 'Digital Assets', currency: 'USD', country: 'Global', isin: null, lotSize: 1, tickSize: 0.5, basePrice: 91200, vol: 0.58, drift: 0.26, adv: 340000, mcapUsdBn: 1805, seed: 901, meta: { custodyNote: 'Self-custody or regulated qualified custodian required', regulatoryJurisdictionFlag: 'India 30% VDA Tax + 1% TDS / US SEC Spot ETF Approved' }, fund: {} },
    ];

    for (const item of instruments) {
      const bars = generateDeterministicOhlcv(item.basePrice, item.vol, item.drift, item.adv, item.seed, 180);
      const last = bars[bars.length - 1];
      const prev = bars[bars.length - 2];

      insertInstrument.run(
        item.id,
        item.symbol,
        item.name,
        item.exchange,
        item.assetClass,
        item.subClass,
        item.sector,
        item.currency,
        item.country,
        item.isin,
        item.lotSize,
        item.tickSize,
        last.close,
        prev.close,
        last.high,
        last.low,
        item.adv,
        item.mcapUsdBn,
        'SIMULATED_RESEARCH',
        'titan-reference-sim-v1',
        nowUtc,
        JSON.stringify(item.meta)
      );

      for (const b of bars) {
        insertBar.run(item.id, b.barDate, b.open, b.high, b.low, b.close, b.volume, b.availableAt, 'SIMULATED_RESEARCH');
      }

      insertFund.run(
        `fund-${item.id}`,
        item.id,
        '2026-09-30',
        '2026-10-25T16:00:00.000Z',
        item.fund.rev ?? null,
        item.fund.ni ?? null,
        item.fund.eps ?? null,
        item.fund.pe ?? null,
        item.fund.pb ?? null,
        item.fund.evEbitda ?? null,
        item.fund.roe ?? null,
        item.fund.dte ?? null,
        item.fund.div ?? null,
        item.fund.fcf ?? null,
        item.fund.rating ?? null,
        item.fund.expenseRatio ?? null,
        item.fund.aum ?? null,
        item.fund.trackingError ?? null,
        'Reference Research Fundamental Snapshot (Not Licensed Live Filing Feed)'
      );
    }

    // 3. Corporate Actions
    const insertCorp = db.prepare(`
      INSERT INTO corporate_actions (id, instrument_id, action_type, ex_date, description, value, currency, source, published_at_utc)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    const corpActions = [
      ['ca-1', 'inst-nse-tcs', 'DIVIDEND', '2026-10-18', 'Interim Dividend ₹10.00 per equity share', 10, 'INR', 'NSE Reference Calendar', '2026-10-10T11:30:00Z'],
      ['ca-2', 'inst-nasdaq-aapl', 'DIVIDEND', '2026-11-08', 'Quarterly Cash Dividend $0.25 per share', 0.25, 'USD', 'NASDAQ Reference Calendar', '2026-10-31T20:30:00Z'],
      ['ca-3', 'inst-nasdaq-nvda', 'EARNINGS', '2026-11-20', 'Q3 FY27 Earnings Release & Guidance Call', null, 'USD', 'SEC Reference Schedule', '2026-11-01T14:00:00Z'],
      ['ca-4', 'inst-nse-hdfcbank', 'EARNINGS', '2026-10-19', 'Q2 FY27 Standalone & Consolidated Results', null, 'INR', 'BSE Reference Schedule', '2026-10-05T09:00:00Z'],
      ['ca-5', 'inst-bond-in10y', 'COUPON', '2026-12-15', 'Semi-Annual Sovereign Coupon Payment (3.55%)', 3.55, 'INR', 'RBI Reference Schedule', '2026-11-15T06:00:00Z'],
      ['ca-6', 'inst-drv-nifty-call', 'EXPIRY', '2026-12-31', 'Monthly Index Derivatives Settlement', null, 'INR', 'NSE F&O Calendar', '2026-11-01T04:00:00Z'],
    ];
    for (const c of corpActions) insertCorp.run(...c);

    // 4. Default Risk Guardian Rules (Independent Subsystem)
    db.prepare(`
      INSERT INTO risk_rules (
        id, max_trade_risk_pct, daily_loss_limit_pct, max_drawdown_pct, max_position_pct,
        max_sector_pct, max_asset_class_pct, max_currency_exposure_pct, max_adv_participation_pct,
        max_data_age_seconds, kill_switch_active, capital_preservation_mode, allow_derivatives_live,
        updated_by, updated_at_utc
      ) VALUES ('default-risk-guardian', 1.5, 3.0, 12.0, 18.0, 38.0, 80.0, 85.0, 2.0, 900, 0, 0, 0, 'SYSTEM_BOOTSTRAP', ?)
    `).run(nowUtc);

    // 5. Primary Multi-Currency Paper Portfolio & Holdings
    db.prepare(`
      INSERT INTO portfolios (id, user_id, name, base_currency, cash_usd, benchmark_symbol, created_at_utc)
      VALUES ('port-global-core', 'workspace-default', 'Global Core Multi-Asset (Paper)', 'USD', 42500.0, 'SPY', ?)
    `).run(nowUtc);

    const insertHolding = db.prepare(`
      INSERT INTO holdings (id, portfolio_id, instrument_id, quantity, avg_cost, currency, updated_at_utc)
      VALUES (?, 'port-global-core', ?, ?, ?, ?, ?)
    `);
    const seedHoldings: Array<[string, string, number, number, string]> = [
      ['hold-1', 'inst-nasdaq-msft', 42, 412.5, 'USD'],
      ['hold-2', 'inst-nasdaq-aapl', 65, 218.0, 'USD'],
      ['hold-3', 'inst-nse-hdfcbank', 720, 1640.0, 'INR'],
      ['hold-4', 'inst-nse-tcs', 260, 3910.0, 'INR'],
      ['hold-5', 'inst-etf-spy', 36, 560.0, 'USD'],
      ['hold-6', 'inst-bond-us10y', 160, 98.4, 'USD'],
      ['hold-7', 'inst-cmd-gold', 4.5, 2490.0, 'USD'],
      ['hold-8', 'inst-mf-ppfas', 14500, 76.2, 'INR'],
    ];
    for (const h of seedHoldings) insertHolding.run(...h, nowUtc);

    const insertLot = db.prepare(`
      INSERT INTO tax_lots (id, portfolio_id, instrument_id, acquired_date, quantity, cost_basis_per_unit, currency, jurisdiction, status)
      VALUES (?, 'port-global-core', ?, ?, ?, ?, ?, ?, 'OPEN')
    `);
    insertLot.run('lot-1', 'inst-nasdaq-msft', '2025-04-14', 42, 412.5, 'USD', 'US_FEDERAL_2026');
    insertLot.run('lot-2', 'inst-nse-hdfcbank', '2025-02-10', 720, 1640.0, 'INR', 'INDIA_FY2025_26');
    insertLot.run('lot-3', 'inst-nse-tcs', '2026-06-18', 260, 3910.0, 'INR', 'INDIA_FY2025_26');
    insertLot.run('lot-4', 'inst-mf-ppfas', '2025-01-20', 14500, 76.2, 'INR', 'INDIA_FY2025_26');

    // 6. Quant Models Registry (Walk-Forward Validated)
    const insertModel = db.prepare(`
      INSERT INTO quant_models (
        id, name, family, version, target_horizon, validation_method, mae, rmse, brier_score,
        calibration_error, information_coefficient, out_of_sample_sharpe, sortino_ratio,
        max_drawdown_pct, turnover_annual_pct, psi_drift_score, drift_status, promotion_status,
        approved_by, updated_at_utc
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    const models = [
      ['qm-regime-hmm', 'Regime-Aware Volatility & Trend Classifier', 'Hidden Markov / Logistic Ensemble', 'v2.4.1', '20-Day Regime', 'Expanding Chronological Walk-Forward (5 Folds, 5D Embargo)', 0.0142, 0.0198, 0.162, 0.041, 0.068, 1.34, 1.88, 8.4, 142, 0.08, 'NOMINAL', 'PRODUCTION_APPROVED', 'RISK_COMMITTEE', nowUtc],
      ['qm-garch-vol', 'GJR-GARCH Realized Volatility Forecaster', 'Econometric Time-Series', 'v1.9.0', '5-Day Realized Vol', 'Rolling 252D Walk-Forward', 0.0118, 0.0165, 0.148, 0.032, 0.091, 1.18, 1.62, 6.9, 95, 0.06, 'NOMINAL', 'PRODUCTION_APPROVED', 'QUANT_LEAD', nowUtc],
      ['qm-xgb-alpha', 'Cross-Sectional Factor Momentum Ranker', 'Gradient Boosted Trees (Regularized)', 'v3.1.0-rc2', '10-Day Excess Return', 'Purged Chronological K-Fold (Embargo 10D)', 0.0235, 0.0312, 0.214, 0.064, 0.044, 1.51, 2.04, 11.2, 310, 0.14, 'WATCH', 'CANDIDATE', null, nowUtc],
      ['qm-drawdown-tail', 'Tail-Risk Drawdown Early Warning Model', 'Quantile Regression Forest', 'v1.3.2', '15-Day Drawdown >5%', 'Chronological Stress-Regime Split', 0.0189, 0.0264, 0.181, 0.052, 0.057, 0.94, 1.45, 7.1, 64, 0.23, 'DRIFT_ALERT', 'RESEARCH', null, nowUtc],
    ];
    for (const m of models) insertModel.run(...m);

    // 7. Strategies
    const insertStrat = db.prepare(`
      INSERT INTO strategies (id, name, version, strategy_type, description, params_json, created_by, created_at_utc)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `);
    insertStrat.run('strat-1', 'Dual Moving Average Trend Filter', 1, 'SMA_CROSSOVER', 'Long-only chronological trend following when 15D SMA crosses above 45D SMA with next-open execution and realistic slippage.', JSON.stringify({ fastPeriod: 15, slowPeriod: 45, positionSizePct: 80 }), 'SYSTEM', nowUtc);
    insertStrat.run('strat-2', 'RSI-14 Mean Reversion Swing', 1, 'RSI_MEAN_REVERSION', 'Enters oversold pullbacks (RSI < 35) and exits on normalization (RSI > 65) with ADV liquidity cap.', JSON.stringify({ fastPeriod: 14, slowPeriod: 30, positionSizePct: 60 }), 'SYSTEM', nowUtc);
    insertStrat.run('strat-3', 'Donchian Channel Breakout', 1, 'BREAKOUT_MOMENTUM', 'Captures directional breakouts above 25-day closing highs with strict transaction cost accounting.', JSON.stringify({ fastPeriod: 10, slowPeriod: 25, positionSizePct: 75 }), 'SYSTEM', nowUtc);

    // 8. Knowledge Graph (Relational with Provenance & Confidence)
    const insertEntity = db.prepare(`
      INSERT INTO knowledge_graph_entities (id, entity_type, name, symbol, attributes_json, source_ref, confidence, updated_at_utc)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `);
    const entities = [
      ['kg-fed', 'MACRO_POLICY', 'US Federal Reserve Policy Rate', 'FEDFUNDS', JSON.stringify({ region: 'US' }), 'Federal Reserve FOMC Public Statements', 0.96, nowUtc],
      ['kg-rbi', 'MACRO_POLICY', 'RBI Monetary Policy Repo Rate', 'RBI_REPO', JSON.stringify({ region: 'India' }), 'Reserve Bank of India MPC Bulletins', 0.96, nowUtc],
      ['kg-nvda', 'COMPANY', 'NVIDIA Corporation', 'NVDA', JSON.stringify({ sector: 'Semiconductors' }), 'SEC 10-K / Public Supply Chain Disclosures', 0.93, nowUtc],
      ['kg-msft', 'COMPANY', 'Microsoft Corporation', 'MSFT', JSON.stringify({ sector: 'Cloud & Enterprise Software' }), 'SEC 10-K Capex Disclosures', 0.94, nowUtc],
      ['kg-tcs', 'COMPANY', 'Tata Consultancy Services', 'TCS.NS', JSON.stringify({ sector: 'Indian IT Exports' }), 'NSE Annual Report Geographic Revenue Mix', 0.92, nowUtc],
      ['kg-usdinr', 'FX_FACTOR', 'USD/INR Exchange Rate', 'USD/INR', JSON.stringify({ pair: 'USD/INR' }), 'RBI FX Reference & IT Exporter Sensitivity', 0.91, nowUtc],
      ['kg-hdfc', 'COMPANY', 'HDFC Bank Ltd', 'HDFCBANK.NS', JSON.stringify({ sector: 'Indian Private Banking' }), 'NSE Quarterly NIM & Deposit Disclosures', 0.93, nowUtc],
      ['kg-gold', 'COMMODITY', 'Gold Spot Benchmark', 'XAU/USD', JSON.stringify({ class: 'Precious Metal' }), 'World Gold Council Central Bank Reserve Reports', 0.90, nowUtc],
    ];
    for (const e of entities) insertEntity.run(...e);

    const insertEdge = db.prepare(`
      INSERT INTO knowledge_graph_edges (id, source_entity_id, target_entity_id, relationship_type, evidence_summary, source_ref, confidence, observed_at_utc)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `);
    const edges = [
      ['kge-1', 'kg-msft', 'kg-nvda', 'SUPPLY_CHAIN_CAPEX_CUSTOMER', 'Hyperscaler cloud AI data-center capex drives enterprise GPU demand.', 'Public 10-K & Earnings Transcripts', 0.89, nowUtc],
      ['kge-2', 'kg-fed', 'kg-gold', 'INVERSE_REAL_YIELD_SENSITIVITY', 'Lower real US Treasury yields historically reduce opportunity cost of holding non-yielding gold.', 'Macro Historical Regime Memory (2005-2026)', 0.84, nowUtc],
      ['kge-3', 'kg-usdinr', 'kg-tcs', 'CURRENCY_MARGIN_TAILWIND', 'Gradual INR depreciation against USD typically supports operating margins for US-billed Indian IT exporters.', 'TCS Segment & FX Sensitivity Disclosures', 0.86, nowUtc],
      ['kge-4', 'kg-rbi', 'kg-hdfc', 'NET_INTEREST_MARGIN_TRANSMISSION', 'RBI repo rate changes transmit to deposit repricing and loan yields across Indian private banks.', 'RBI Financial Stability & Bank Disclosures', 0.88, nowUtc],
      ['kge-5', 'kg-fed', 'kg-usdinr', 'INTEREST_DIFFERENTIAL_FLOW', 'US-India sovereign yield differentials influence FPI debt/equity flows and USD/INR volatility.', 'RBI & US Treasury Macro Series', 0.82, nowUtc],
    ];
    for (const ed of edges) insertEdge.run(...ed);

    // 9. Economic Calendar Events
    const insertCal = db.prepare(`
      INSERT INTO economic_events (id, event_date_utc, country, exchange_code, category, title, impact, previous_value, consensus_value, source, published_at_utc)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    const calEvents = [
      ['cal-1', '2026-12-06T04:30:00Z', 'India', 'NSE', 'CENTRAL_BANK', 'RBI Monetary Policy Committee (MPC) Repo Rate Decision', 'HIGH', '6.25%', '6.25%', 'Reserve Bank of India Official Schedule', nowUtc],
      ['cal-2', '2026-12-10T13:30:00Z', 'United States', 'NYSE', 'INFLATION', 'US Consumer Price Index (CPI YoY)', 'HIGH', '2.6%', '2.5%', 'US Bureau of Labor Statistics Schedule', nowUtc],
      ['cal-3', '2026-12-12T12:00:00Z', 'India', 'NSE', 'INFLATION', 'India Retail Inflation (CPI YoY) & IIP Release', 'HIGH', '5.1%', '4.9%', 'MoSPI Government of India Schedule', nowUtc],
      ['cal-4', '2026-12-16T19:00:00Z', 'United States', 'NASDAQ', 'CENTRAL_BANK', 'Federal Reserve FOMC Interest Rate Decision & SEP Dot Plot', 'HIGH', '4.25%-4.50%', '4.00%-4.25%', 'Federal Reserve Board Calendar', nowUtc],
      ['cal-5', '2026-12-18T03:00:00Z', 'Japan', 'TSE', 'CENTRAL_BANK', 'Bank of Japan Monetary Policy Statement', 'MEDIUM', '0.50%', '0.50%', 'Bank of Japan Schedule', nowUtc],
      ['cal-6', '2026-12-25T00:00:00Z', 'Global', 'NYSE', 'HOLIDAY', 'Market Closure — Christmas Day (NSE, BSE, NYSE, NASDAQ, LSE, SGX)', 'LOW', 'Closed', 'Closed', 'Global Exchange Holiday Registry', nowUtc],
    ];
    for (const ev of calEvents) insertCal.run(...ev);

    // 10. Goals, SIPs, Journal, Alerts
    db.prepare(`
      INSERT INTO financial_goals (id, user_id, title, target_amount, current_amount, monthly_contribution, currency, target_year, expected_return_pct, inflation_pct, created_at_utc)
      VALUES
        ('goal-1', 'workspace-default', 'Long-Term Financial Independence Corpus', 25000000, 4800000, 85000, 'INR', 2042, 11.5, 6.0, ?),
        ('goal-2', 'workspace-default', 'Global Education Reserve (USD)', 220000, 54000, 1400, 'USD', 2035, 8.5, 3.0, ?)
    `).run(nowUtc, nowUtc);

    db.prepare(`
      INSERT INTO sips (id, user_id, instrument_id, monthly_amount, currency, step_up_pct, status, start_date, created_at_utc)
      VALUES
        ('sip-1', 'workspace-default', 'inst-mf-ppfas', 45000, 'INR', 10, 'ACTIVE', '2024-04-01', ?),
        ('sip-2', 'workspace-default', 'inst-etf-niftybees', 25000, 'INR', 5, 'ACTIVE', '2024-09-01', ?)
    `).run(nowUtc, nowUtc);

    db.prepare(`
      INSERT INTO investment_journal (id, user_id, instrument_symbol, thesis, decision_type, emotion_tag, outcome_pnl, lessons_learned, created_at_utc)
      VALUES
        ('jrn-1', 'workspace-default', 'MSFT', 'Enterprise cloud backlog durability with disciplined free cash flow yield.', 'BUY_RESEARCH', 'CALM', 1071, 'Sizing within Risk Guardian 1.5% trade-risk limit prevented premature exit during pullback.', '2026-11-18T14:20:00Z'),
        ('jrn-2', 'workspace-default', 'HDFCBANK.NS', 'Post-merger credit-deposit ratio normalization supports steady ROE recovery over 12-18M.', 'BUY_RESEARCH', 'DISCIPLINED', 900, 'Verified NIM stabilization from quarterly disclosures before adding.', '2026-11-26T06:45:00Z')
    `).run();

    db.prepare(`
      INSERT INTO alerts (id, user_id, instrument_symbol, condition_text, severity, status, created_at_utc)
      VALUES
        ('alrt-1', 'workspace-default', 'USD/INR', 'FX volatility alert if USD/INR breaks above 85.00', 'MEDIUM', 'ACTIVE', ?),
        ('alrt-2', 'workspace-default', 'NVDA', 'Risk Radar: Realized 20D volatility > 45% annualized', 'HIGH', 'ACTIVE', ?)
    `).run(nowUtc, nowUtc);

    // 11. Broker Adapter Registry (Transparently BLOCKED for live orders until official OAuth & licensing)
    const insertBroker = db.prepare(`
      INSERT INTO broker_connections (id, broker_name, region, supported_exchanges, adapter_version, connection_status, live_execution_status, blocker_reason, last_checked_utc)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    insertBroker.run('brk-paper', 'TITAN Paper Execution Engine', 'Global', 'NSE, BSE, NYSE, NASDAQ, LSE, TSE, GLOBAL_OTC', 'v1.0.0', 'CONNECTED', 'SIMULATED_ONLY', 'Paper simulation active; no real capital at risk.', nowUtc);
    insertBroker.run('brk-zerodha', 'Zerodha Kite Connect Adapter', 'India', 'NSE, BSE', 'v1.0.0-interface', 'UNCONFIGURED', 'BLOCKED', 'Requires licensed ZERODHA_API_KEY, SEBI/exchange API approval, and explicit per-session OAuth token.', nowUtc);
    insertBroker.run('brk-upstox', 'Upstox Pro API Adapter', 'India', 'NSE, BSE', 'v1.0.0-interface', 'UNCONFIGURED', 'BLOCKED', 'Requires Upstox OAuth2 app credentials and regulatory clearance before live order submission.', nowUtc);
    insertBroker.run('brk-ibkr', 'Interactive Brokers Client Portal Adapter', 'Global / US', 'NYSE, NASDAQ, LSE, TSE, SGX', 'v1.0.0-interface', 'UNCONFIGURED', 'BLOCKED', 'Requires authorized IBKR Client Portal Gateway session and live account clearance.', nowUtc);
    insertBroker.run('brk-alpaca', 'Alpaca Markets Broker Adapter', 'United States', 'NYSE, NASDAQ', 'v1.0.0-interface', 'UNCONFIGURED', 'BLOCKED', 'Requires ALPACA_API_KEY & FINRA-cleared account credentials.', nowUtc);

    // 12. Business Tiers & Entitlements (Division 18)
    const insertTier = db.prepare(`
      INSERT INTO entitlements (tier_id, name, audience, monthly_price_usd, ai_runs_per_month, backtests_per_day, portfolios_limit, live_feeds_included, api_access)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    insertTier.run('tier-free', 'Free Research', 'For individual learners exploring global markets', 0, 15, 5, 1, 0, 0);
    insertTier.run('tier-premium', 'Premium Individual', 'For disciplined long-term multi-asset investors', 29, 120, 40, 5, 0, 0);
    insertTier.run('tier-research', 'Advanced Research', 'For active quantitative researchers and wealth builders', 89, 500, 200, 20, 1, 0);
    insertTier.run('tier-pro', 'Professional / Team', 'For multi-analyst investment desks and RIAs', 249, 2500, 1000, 100, 1, 1);
    insertTier.run('tier-enterprise', 'Enterprise / API', 'For institutional deployment with dedicated data licensing', 990, 25000, 10000, 999, 1, 1);

    // 13. Initial Operational Status / Incident Notice
    db.prepare(`
      INSERT INTO incidents (id, component, severity, status, summary, created_at_utc, resolved_at_utc)
      VALUES ('inc-data-license', 'Market Data Providers', 'INFO', 'MONITORING', 'External live exchange feeds (NSE/BSE/NYSE) are unconfigured in environment secrets; platform is operating safely in SIMULATED_RESEARCH mode with live broker execution locked.', ?, NULL)
    `).run(nowUtc);

    // 14. Bootstrap Audit Log
    db.prepare(`
      INSERT INTO audit_logs (id, event_type, actor_id, actor_role, entity_type, entity_id, payload_json, request_id, created_at_utc)
      VALUES (?, 'SYSTEM_SCHEMA_SEEDED', 'SYSTEM', 'ADMIN', 'DATABASE', '001_initial_schema', ?, 'bootstrap', ?)
    `).run(crypto.randomUUID(), JSON.stringify({ exchanges: exchanges.length, instruments: instruments.length }), nowUtc);
  });

  tx();
}
