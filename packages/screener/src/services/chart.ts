import { z } from "@hono/zod-openapi";
import { NotFoundError, ProviderError, analyzeHistory } from "@trading/core";

const DAY_MS = 86_400_000;

const rangeDays = { "3m": 92, "6m": 183, "1y": 366, "2y": 731, "5y": 1827 } as const;

export const ChartRangeSchema = z.enum(["3m", "6m", "1y", "2y", "5y"]);

// SMA200 is the longest average drawn. Fetch enough earlier sessions for it to start at the left edge:
// 200 sessions span about 290 calendar days once weekends and holidays are counted.
const LONGEST_AVERAGE = 200;
const WARM_UP_DAYS = 310;

const indicator = z.number().nullable();

export const ChartSchema = z.object({
  symbol: z.string(),
  range: ChartRangeSchema,
  currency: z.string().nullable(),
  source: z.literal("yahoo"),
  /** The last bar's session has not closed, so its values can still change. */
  lastBarInProgress: z.boolean(),
  bars: z.array(
    z.object({
      time: z.iso.date(),
      open: z.number(),
      high: z.number(),
      low: z.number(),
      close: z.number(),
      volume: z.number().nullable(),
      sma20: indicator,
      sma50: indicator,
      sma200: indicator,
      rsi14: indicator,
    }),
  ),
});

export type Chart = z.infer<typeof ChartSchema>;

const price = z.number().positive();

const BarSchema = z.object({
  date: z.date(),
  open: price,
  high: price,
  low: price,
  close: price,
  volume: z.number().nonnegative().nullish().catch(null),
});

const HistorySchema = z.object({
  meta: z.object({
    currency: z.string().nullish(),
    exchangeTimezoneName: z.string(),
    currentTradingPeriod: z.object({ regular: z.object({ start: z.date(), end: z.date() }) }),
  }),
  quotes: z.array(
    z.object({
      date: z.date(),
      open: z.number().nullish(),
      high: z.number().nullish(),
      low: z.number().nullish(),
      close: z.number().nullish(),
      volume: z.number().nullish(),
    }),
  ),
});

export interface ChartSource {
  getHistory(symbol: string, from: Date): Promise<z.input<typeof HistorySchema>>;
}

async function fetchHistory(source: ChartSource, symbol: string, from: Date) {
  let raw: z.input<typeof HistorySchema>;

  try {
    raw = await source.getHistory(symbol, from);
  } catch (error) {
    // The Yahoo client raises an unknown symbol as a plain Error; its message is the only signal.
    if (error instanceof Error && error.message.startsWith("No data found")) {
      throw new NotFoundError(`No price history found for ${symbol}`);
    }

    throw error;
  }

  const parsed = HistorySchema.safeParse(raw);

  if (!parsed.success) {
    throw new ProviderError({
      provider: "yahoo",
      operation: "normalize",
      message: "Invalid Yahoo price history",
      cause: parsed.error,
    });
  }

  return parsed.data;
}

export async function getChart(
  symbol: string,
  range: z.infer<typeof ChartRangeSchema>,
  source: ChartSource,
  now = new Date(),
): Promise<Chart> {
  const start = now.getTime() - rangeDays[range] * DAY_MS;

  const { meta, quotes } = await fetchHistory(
    source,
    symbol,
    new Date(start - WARM_UP_DAYS * DAY_MS),
  );

  // en-CA formats dates as YYYY-MM-DD.
  const exchangeDay = new Intl.DateTimeFormat("en-CA", { timeZone: meta.exchangeTimezoneName });

  // Yahoo can append the live bar to a session it already listed, so the later bar for a day wins.
  const byDay = new Map(
    quotes.flatMap((quote) => {
      const bar = BarSchema.safeParse(quote);

      return bar.success ? [[exchangeDay.format(bar.data.date), bar.data] as const] : [];
    }),
  );

  const history = [...byDay].toSorted(([a], [b]) => a.localeCompare(b));
  const closes = history.map(([, bar]) => bar.close);
  const firstDay = exchangeDay.format(new Date(start));

  const bars = history.flatMap(([time, bar], i) => {
    if (time < firstDay) {
      return [];
    }

    // The definitions get_technicals uses, evaluated as of each bar.
    const { sma20, sma50, sma200, rsi14 } = analyzeHistory(
      closes.slice(Math.max(0, i + 1 - LONGEST_AVERAGE), i + 1),
    );

    const { open, high, low, close, volume = null } = bar;

    return [{ time, open, high, low, close, volume, sma20, sma50, sma200, rsi14 }];
  });

  const last = bars.at(-1);

  if (!last) {
    throw new NotFoundError(`No price history found for ${symbol}`);
  }

  const session = meta.currentTradingPeriod.regular;

  return {
    symbol,
    range,
    currency: meta.currency ?? null,
    source: "yahoo",
    lastBarInProgress: last.time === exchangeDay.format(session.start) && now < session.end,
    bars,
  };
}
