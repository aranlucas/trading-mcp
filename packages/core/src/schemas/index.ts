import { z } from "zod";
import { SourceTimestampSchema } from "../lib/quote.js";

export { QuoteSchema } from "../lib/quote.js";

// Yahoo Finance Schemas

export const YahooQuoteSchema = z.object({
  symbol: z.string(),
  regularMarketPrice: z.number().nullish(),
  regularMarketOpen: z.number().nullish(),
  regularMarketDayHigh: z.number().nullish(),
  regularMarketDayLow: z.number().nullish(),
  regularMarketPreviousClose: z.number().nullish(),
  regularMarketVolume: z.number().nullish(),
  regularMarketChange: z.number().nullish(),
  regularMarketChangePercent: z.number().nullish(),
  regularMarketTime: SourceTimestampSchema,
});

export const YahooOptionContractSchema = z.object({
  strike: z.number(),
  expiration: z.date().optional(),
  bid: z.number().optional(),
  ask: z.number().optional(),
  lastPrice: z.number().optional(),
  volume: z.number().optional(),
  openInterest: z.number().optional(),
  impliedVolatility: z.number().optional(),
  inTheMoney: z.boolean().optional(),
});

// Polygon Schemas

export const PolygonBarSchema = z.object({
  T: z.string().optional(),
  t: z.number().optional(),
  o: z.number().optional(),
  h: z.number().optional(),
  l: z.number().optional(),
  c: z.number().optional(),
  v: z.number().optional(),
});

export const PolygonAggregatesResponseSchema = z.object({
  ticker: z.string().optional(),
  results: z.array(PolygonBarSchema).optional(),
});

export const PolygonTickerSnapshotSchema = z.object({
  ticker: z.string(),
  day: z.object({ c: z.number().optional(), v: z.number().optional() }).optional(),
  prevDay: z.object({ c: z.number().optional() }).optional(),
  todaysChange: z.number().optional(),
  todaysChangePerc: z.number().optional(),
});

export const PolygonSnapshotResponseSchema = z.object({
  tickers: z.array(PolygonTickerSnapshotSchema).optional(),
});

export const PolygonDividendSchema = z
  .object({
    ticker: z.string().nullish(),
    ex_dividend_date: z.string().nullish(),
    cash_amount: z.number().nullish(),
    currency: z.string().nullish(),
  })
  .catchall(z.json());

export const PolygonDividendsResponseSchema = z.object({
  results: z.array(PolygonDividendSchema).optional(),
});

// Finnhub Schemas

export const FinnhubQuoteSchema = z.object({
  c: z.number().nullish(),
  o: z.number().nullish(),
  h: z.number().nullish(),
  l: z.number().nullish(),
  pc: z.number().nullish(),
  d: z.number().nullish(),
  dp: z.number().nullish(),
  t: SourceTimestampSchema,
});

export const FinnhubEarningSchema = z
  .object({
    symbol: z.string().nullish(),
    date: z.string().nullish(),
    epsActual: z.number().nullish(),
    epsEstimate: z.number().nullish(),
    revenueActual: z.number().nullish(),
    revenueEstimate: z.number().nullish(),
    hour: z.string().nullish(),
    quarter: z.number().nullish(),
    year: z.number().nullish(),
  })
  .catchall(z.json());

export const FinnhubInsiderTransactionSchema = z
  .object({
    name: z.string().nullish(),
    symbol: z.string().nullish(),
    share: z.number().nullish(),
    change: z.number().nullish(),
    transactionPrice: z.number().nullish(),
    transactionDate: z.string().nullish(),
    filingDate: z.string().nullish(),
    transactionCode: z.string().nullish(),
  })
  .catchall(z.json());

export const FinnhubBasicFinancialsSchema = z
  .object({
    symbol: z.string().nullish(),
    metricType: z.string().nullish(),
    // Finnhub's OpenAPI defines these metric dictionaries as open objects.
    metric: z.record(z.string(), z.json()).nullish(),
    series: z.record(z.string(), z.json()).nullish(),
  })
  .catchall(z.json());

export const FinnhubEarningsResponseSchema = z.object({
  earningsCalendar: z.array(FinnhubEarningSchema).optional(),
});

export const FinnhubInsiderResponseSchema = z.object({
  data: z.array(FinnhubInsiderTransactionSchema).optional(),
});

// FRED Schemas

export const FredObservationSchema = z.object({
  date: z.string(),
  value: z.string(),
});

export const FredObservationsResponseSchema = z.object({
  observations: z.array(FredObservationSchema).optional(),
});

// https://fred.stlouisfed.org/docs/api/fred/series.html
export const FredSeriesSchema = z
  .object({
    id: z.string(),
    title: z.string().nullish(),
    units: z.string().nullish(),
    frequency: z.string().nullish(),
    observation_start: z.string().nullish(),
    observation_end: z.string().nullish(),
  })
  .catchall(z.json());

// https://fred.stlouisfed.org/docs/api/fred/releases.html
export const FredReleaseSchema = z
  .object({
    id: z.number(),
    name: z.string().nullish(),
    press_release: z.boolean().nullish(),
    link: z.string().nullish(),
    notes: z.string().nullish(),
  })
  .catchall(z.json());

export const FredSeriesResponseSchema = z.object({
  seriess: z.array(FredSeriesSchema).optional(),
});

export const FredReleasesResponseSchema = z.object({
  releases: z.array(FredReleaseSchema).optional(),
});

// Finviz Schemas

export const FinvizScreenerResultSchema = z.object({
  symbol: z.string(),
  company: z.string().optional(),
  price: z.number().optional(),
  changePercent: z.number().optional(),
  volume: z.number().optional(),
  marketCap: z.string().optional(),
});

export const FinvizScreenFiltersSchema = z.object({
  marketCap: z.enum(["small", "mid", "large", "mega"]).optional(),
  sector: z.string().optional(),
  industry: z.string().optional(),
  country: z.string().optional(),
  price: z.object({ min: z.number().optional(), max: z.number().optional() }).optional(),
  change: z.enum(["up", "down"]).optional(),
  volume: z.object({ min: z.number().optional() }).optional(),
  signal: z.string().optional(),
});

/** One OHLCV price bar as the tools and services report it. */
export const BarSchema = z.object({
  t: z.string(),
  o: z.number(),
  h: z.number(),
  l: z.number(),
  c: z.number(),
  v: z.number(),
});

// Type exports (inferred from schemas)

export type YahooQuote = z.infer<typeof YahooQuoteSchema>;

export type YahooOptionContract = z.infer<typeof YahooOptionContractSchema>;

export type PolygonBar = z.infer<typeof PolygonBarSchema>;

export type PolygonTickerSnapshot = z.infer<typeof PolygonTickerSnapshotSchema>;

export type FinnhubQuote = z.infer<typeof FinnhubQuoteSchema>;

export type FredObservation = z.infer<typeof FredObservationSchema>;

export type FinvizScreenerResult = z.infer<typeof FinvizScreenerResultSchema>;

export type FinvizScreenFilters = z.infer<typeof FinvizScreenFiltersSchema>;

export type Bar = z.infer<typeof BarSchema>;

export type PolygonDividend = z.infer<typeof PolygonDividendSchema>;

export type FinnhubEarning = z.infer<typeof FinnhubEarningSchema>;

export type FinnhubInsiderTransaction = z.infer<typeof FinnhubInsiderTransactionSchema>;

export type FinnhubBasicFinancials = z.infer<typeof FinnhubBasicFinancialsSchema>;

export type FredSeries = z.infer<typeof FredSeriesSchema>;

export type FredRelease = z.infer<typeof FredReleaseSchema>;
