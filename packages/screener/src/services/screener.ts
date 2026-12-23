import {
  forEachSequential,
  analyzeHistory,
  quoteChange,
  type Quote,
  type Signal,
} from "@trading/core";
import { getMarketDataClient, type MarketDataClient } from "./market-data.js";

import type { MatchReason, ScanCriteria, ScanResult, MoverResult } from "../contracts.js";

export { ScanCriteriaSchema, ScanResultSchema, MoverResultSchema } from "../contracts.js";

export type { ScanCriteria, ScanResult } from "../contracts.js";

type HistoryAnalysis = ReturnType<typeof analyzeHistory>;

type ScanTechnicals = {
  rsi: number | undefined;
  aboveSma20: boolean | undefined;
  aboveSma50: boolean | undefined;
};

function matchesQuote(quote: Quote, criteria: ScanCriteria): boolean {
  if (criteria.minPrice !== undefined && quote.price < criteria.minPrice) {
    return false;
  }

  if (criteria.maxPrice !== undefined && quote.price > criteria.maxPrice) {
    return false;
  }

  if (
    criteria.minVolume !== undefined &&
    (quote.volume === null || quote.volume < criteria.minVolume)
  ) {
    return false;
  }

  return true;
}

function withinBounds(
  value: number | undefined,
  minimum: number | undefined,
  maximum: number | undefined,
): boolean {
  if (minimum !== undefined && (value === undefined || value < minimum)) {
    return false;
  }

  if (maximum !== undefined && (value === undefined || value > maximum)) {
    return false;
  }

  return true;
}

function needsTechnicals(criteria: ScanCriteria): boolean {
  return (
    criteria.minRsi !== undefined ||
    criteria.maxRsi !== undefined ||
    criteria.aboveSma20 !== undefined ||
    criteria.aboveSma50 !== undefined
  );
}

function matchesTechnicals(values: ScanTechnicals, criteria: ScanCriteria): boolean {
  if (!withinBounds(values.rsi, criteria.minRsi, criteria.maxRsi)) {
    return false;
  }

  // Unknown averages match neither true nor false.
  if (criteria.aboveSma20 !== undefined && values.aboveSma20 !== criteria.aboveSma20) {
    return false;
  }

  if (criteria.aboveSma50 !== undefined && values.aboveSma50 !== criteria.aboveSma50) {
    return false;
  }

  return true;
}

function toTechnicals(price: number, history: HistoryAnalysis): ScanTechnicals {
  return {
    rsi: history.rsi14 ?? undefined,
    aboveSma20: history.sma20 === null ? undefined : price > history.sma20,
    aboveSma50: history.sma50 === null ? undefined : price > history.sma50,
  };
}

function side(above: boolean): string {
  return above ? "above" : "at or below";
}

function formatValue(value: number | null | undefined): string {
  return value === null || value === undefined ? "unavailable" : String(Number(value.toFixed(4)));
}

// Call only for a matching symbol: every requested criterion is then satisfied by a known value.
function matchReasons(
  quote: Quote,
  criteria: ScanCriteria,
  history?: HistoryAnalysis,
): MatchReason[] {
  const price = `Price ${quote.price}`;
  const volume = `Volume ${formatValue(quote.volume)}`;
  const rsi = `RSI14 ${formatValue(history?.rsi14)}`;
  const { minPrice, maxPrice, minVolume, minRsi, maxRsi, aboveSma20, aboveSma50 } = criteria;

  const candidates: (MatchReason | undefined)[] = [
    minPrice === undefined
      ? undefined
      : { criterion: "minPrice", description: `${price} is at or above ${minPrice}` },
    maxPrice === undefined
      ? undefined
      : { criterion: "maxPrice", description: `${price} is at or below ${maxPrice}` },
    minVolume === undefined
      ? undefined
      : { criterion: "minVolume", description: `${volume} is at or above ${minVolume}` },
    minRsi === undefined
      ? undefined
      : { criterion: "minRsi", description: `${rsi} is at or above ${minRsi}` },
    maxRsi === undefined
      ? undefined
      : { criterion: "maxRsi", description: `${rsi} is at or below ${maxRsi}` },
    aboveSma20 === undefined
      ? undefined
      : {
          criterion: "aboveSma20",
          description: `${price} is ${side(aboveSma20)} SMA20 ${formatValue(history?.sma20)}`,
        },
    aboveSma50 === undefined
      ? undefined
      : {
          criterion: "aboveSma50",
          description: `${price} is ${side(aboveSma50)} SMA50 ${formatValue(history?.sma50)}`,
        },
  ];

  return candidates.filter((reason) => reason !== undefined);
}

export class ScreenerService {
  constructor(private readonly marketData: MarketDataClient = getMarketDataClient().client) {}

  // Default universe if no symbols provided
  private defaultUniverse = [
    "AAPL",
    "MSFT",
    "GOOGL",
    "AMZN",
    "NVDA",
    "META",
    "TSLA",
    "AMD",
    "NFLX",
    "CRM",
    "ORCL",
    "INTC",
    "QCOM",
    "AVGO",
    "TXN",
    "MU",
    "AMAT",
    "LRCX",
    "KLAC",
    "MRVL",
  ];

  async scan(criteria: ScanCriteria): Promise<ScanResult[]> {
    const symbols = criteria.symbols ?? this.defaultUniverse;
    const results: ScanResult[] = [];

    const quotes = await this.marketData.getSnapshots(symbols);

    await forEachSequential([...quotes], async ([symbol, quote]) => {
      const result = await this.scanQuote(symbol, quote, criteria);

      if (result) {
        results.push(result);
      }
    });

    return results;
  }

  private async scanQuote(
    symbol: string,
    quote: Quote,
    criteria: ScanCriteria,
  ): Promise<ScanResult | null> {
    if (!matchesQuote(quote, criteria)) {
      return null;
    }

    let technicals: Partial<ScanTechnicals> = {};
    let history: HistoryAnalysis | undefined;

    if (needsTechnicals(criteria)) {
      try {
        const bars = await this.marketData.getBars(symbol, 60);
        history = analyzeHistory(bars.map((bar) => bar.c));
        const data = toTechnicals(quote.price, history);

        if (!matchesTechnicals(data, criteria)) {
          return null;
        }

        technicals = data;
      } catch {
        return null;
      }
    }

    return {
      symbol,
      price: quote.price,
      volume: quote.volume,
      change: quote.change,
      changePercent: quote.changePercent,
      ...technicals,
      source: quote.source,
      timestamp: quote.timestamp,
      reasons: matchReasons(quote, criteria, history),
    };
  }

  async getMovers(direction: "gainers" | "losers", limit = 10): Promise<MoverResult[]> {
    const quotes = await this.marketData.getSnapshots(this.defaultUniverse);
    const results: MoverResult[] = [];

    for (const [symbol, quote] of quotes) {
      // Use previous close as the base for daily movers.
      // `open` is frequently stale/out-of-session (e.g., pre-market at 06:00 UTC),
      // which makes "gainers/losers" look incorrect.
      const calculated = quoteChange(quote.price, quote.close);
      const change = calculated.change ?? quote.change;
      const changePercent = calculated.changePercent ?? quote.changePercent;

      if (changePercent === null) {
        continue;
      }

      if (direction === "gainers" ? changePercent <= 0 : changePercent >= 0) {
        continue;
      }

      results.push({ symbol, price: quote.price, volume: quote.volume, change, changePercent });
    }

    const sorted = results.toSorted((a, b) => {
      if (direction === "gainers") {
        return b.changePercent - a.changePercent;
      }

      return a.changePercent - b.changePercent;
    });

    return sorted.slice(0, limit);
  }

  async getSignals(symbols: string[]): Promise<Signal[]> {
    const signals: Signal[] = [];

    await forEachSequential(symbols, async (symbol) => {
      try {
        const bars = await this.marketData.getBars(symbol, 60);
        const closes = bars.map((b) => b.c);

        if (closes.length < 20) {
          return;
        }

        const currentPrice = closes.at(-1) ?? 0;
        const { rsi14: rsi, sma20, sma50 } = analyzeHistory(closes);

        if (rsi !== null && rsi < 30) {
          signals.push({
            symbol,
            type: "RSI_OVERSOLD",
            direction: "bullish",
            strength: (30 - rsi) / 30,
            timestamp: new Date().toISOString(),
            description: `RSI at ${rsi.toFixed(1)} - oversold`,
          });
        } else if (rsi !== null && rsi > 70) {
          signals.push({
            symbol,
            type: "RSI_OVERBOUGHT",
            direction: "bearish",
            strength: (rsi - 70) / 30,
            timestamp: new Date().toISOString(),
            description: `RSI at ${rsi.toFixed(1)} - overbought`,
          });
        }

        if (sma20 !== null && sma50 !== null && currentPrice > sma20 && sma20 > sma50) {
          signals.push({
            symbol,
            type: "MA_BULLISH_ALIGNMENT",
            direction: "bullish",
            strength: 0.7,
            timestamp: new Date().toISOString(),
            description: "Price > SMA20 > SMA50",
          });
        }
      } catch {}
    });

    return signals;
  }
}
