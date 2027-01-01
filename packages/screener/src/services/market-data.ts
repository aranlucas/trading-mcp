import { z } from "zod";
import {
  type YahooQuoteSchema,
  ProviderError,
  alpaca,
  normalizeYahooQuote,
  yahoo,
  type Bar,
  type Quote,
} from "@trading/core";

type ScreenerProvider = "alpaca" | "yahoo";

export interface MarketDataClient {
  getSnapshots(symbols: string[]): Promise<Map<string, Quote>>;
  getBars(symbol: string, limit: number): Promise<Bar[]>;
}

const alpacaClient: MarketDataClient = {
  getSnapshots: (symbols) => alpaca.getSnapshots(symbols),
  getBars: (symbol, limit) => alpaca.getBars(symbol, "1Day", limit),
};

const EpochDateSchema = z
  .number()
  .transform((value) => new Date(value > 10_000_000_000 ? value : value * 1000))
  .pipe(z.date());

const YahooChartSchema = z.object({
  quotes: z
    .array(
      z.object({
        date: z
          .union([z.date(), EpochDateSchema, z.string().pipe(z.coerce.date())])
          .nullable()
          .catch(null),
        open: z.number().nullable().optional(),
        high: z.number().nullable().optional(),
        low: z.number().nullable().optional(),
        close: z.number().nullable().optional(),
        volume: z.number().nullable().optional(),
      }),
    )
    .optional(),
});

type YahooQuotePayload =
  | Awaited<ReturnType<typeof yahoo.getQuote>>
  | z.input<typeof YahooQuoteSchema>;

export interface YahooMarketDataSource {
  getQuotes(symbols: string[]): Promise<YahooQuotePayload[]>;
  getQuote(symbol: string): Promise<YahooQuotePayload>;
  getHistory(symbol: string, from: Date): Promise<z.input<typeof YahooChartSchema>>;
}

class YahooMarketDataClient implements MarketDataClient {
  constructor(private readonly source: YahooMarketDataSource) {}

  async getSnapshots(symbols: string[]): Promise<Map<string, Quote>> {
    const results = new Map<string, Quote>();

    if (symbols.length === 0) {
      return results;
    }

    const requested = new Set(symbols.map((symbol) => symbol.toUpperCase()));
    const [batch] = await Promise.allSettled([this.source.getQuotes([...requested])]);
    const raw = batch.status === "fulfilled" ? batch.value : [];
    const list = Array.isArray(raw) ? raw : [raw];

    for (const item of list) {
      try {
        const quote = normalizeYahooQuote(item);

        if (requested.has(quote.symbol)) {
          results.set(quote.symbol, quote);
        }
      } catch {
        // Invalid required data cannot become a synthetic zero-price screening candidate.
      }
    }

    // A successful batch can still omit symbols or contain unusable prices.
    const missing = [...requested].filter((symbol) => !results.has(symbol));

    const settled = await Promise.allSettled(
      missing.map(async (symbol) =>
        normalizeYahooQuote(await this.source.getQuote(symbol), symbol),
      ),
    );

    for (const result of settled) {
      if (result.status === "fulfilled") {
        results.set(result.value.symbol, result.value);
      }
    }

    // An empty result means that Yahoo knows none of the symbols, so an outage must not look like one.
    if (results.size === 0 && batch.status === "rejected") {
      throw new ProviderError({
        provider: "yahoo",
        operation: "quote",
        message: "Yahoo quotes are unavailable.",
        cause: batch.reason,
      });
    }

    return results;
  }

  async getBars(symbol: string, limit: number): Promise<Bar[]> {
    if (!Number.isInteger(limit) || limit < 1) {
      return [];
    }

    // `limit` counts observations, not calendar days. Allow for weekends and
    // holidays; newly listed/suspended symbols can still return fewer bars.
    const days = Math.min(Math.ceil((limit * 7) / 5) + 14, 3650);
    const period1 = new Date();
    period1.setDate(period1.getDate() - days);

    const raw = await this.source.getHistory(symbol, period1);
    const parsed = YahooChartSchema.safeParse(raw);

    if (!parsed.success) {
      return [];
    }

    const bars: Bar[] = [];

    for (const { date, open, high, low, close, volume } of parsed.data.quotes ?? []) {
      if (!date || close === null || close === undefined) {
        continue;
      }

      bars.push({
        t: date.toISOString(),
        o: open ?? close,
        h: high ?? close,
        l: low ?? close,
        c: close,
        v: volume ?? 0,
      });
    }

    return bars.toSorted((a, b) => a.t.localeCompare(b.t)).slice(-limit);
  }
}

/** Alpaca only when SCREENER_PROVIDER asks for it; anything else uses keyless Yahoo data. */
export function getScreenerProvider(): ScreenerProvider {
  const raw = (process.env.SCREENER_PROVIDER ?? "").trim().toLowerCase();

  return raw === "alpaca" ? "alpaca" : "yahoo";
}

export function getMarketDataClient(source: YahooMarketDataSource = yahoo): MarketDataClient {
  return getScreenerProvider() === "yahoo" ? new YahooMarketDataClient(source) : alpacaClient;
}
