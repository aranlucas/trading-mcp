// Polygon.io provider - Free tier: 5 API calls/min
// Using direct fetch for better type control

import type { z } from "zod";
import type { Quote } from "../types/index.js";
import { parseQuote } from "../lib/quote.js";
import {
  PolygonAggregatesResponseSchema,
  PolygonDividendsResponseSchema,
  PolygonSnapshotResponseSchema,
  type PolygonDividend,
  type PolygonTickerSnapshot,
} from "../schemas/index.js";

const apiKey = process.env.POLYGON_API_KEY ?? "";

const BASE_URL = "https://api.polygon.io";

async function polygonFetch<T>(endpoint: string, schema: z.ZodType<T>): Promise<T | null> {
  if (!apiKey) {
    return null;
  }

  try {
    const url = `${BASE_URL}${endpoint}${endpoint.includes("?") ? "&" : "?"}apiKey=${apiKey}`;
    const response = await fetch(url);

    if (!response.ok) {
      return null;
    }

    return schema.parse(await response.json());
  } catch {
    return null;
  }
}

export const polygon = {
  name: "polygon" as const,

  isConfigured(): boolean {
    return !!apiKey;
  },

  // Get previous day close
  async getPreviousClose(symbol: string): Promise<Quote | null> {
    const raw = await polygonFetch(
      `/v2/aggs/ticker/${symbol}/prev`,
      PolygonAggregatesResponseSchema,
    );

    const bar = raw?.results?.[0];

    if (!bar) {
      return null;
    }

    const ticker = raw?.ticker;

    if (ticker !== undefined && ticker.trim().toUpperCase() !== symbol.trim().toUpperCase()) {
      return null;
    }

    try {
      return parseQuote(
        {
          symbol: bar.T ?? ticker,
          price: bar.c,
          open: bar.o,
          high: bar.h,
          low: bar.l,
          // This endpoint supplies one session, not the preceding session's close.
          volume: bar.v,
          timestamp: bar.t,
          source: "polygon",
          kind: "previous_session_bar",
          retrievedAt: new Date().toISOString(),
        },
        symbol,
      );
    } catch {
      return null;
    }
  },

  async getDividends(symbol: string): Promise<PolygonDividend[]> {
    const raw = await polygonFetch(
      `/v3/reference/dividends?ticker=${symbol}`,
      PolygonDividendsResponseSchema,
    );

    return raw?.results ?? [];
  },

  async getGainersLosers(direction: "gainers" | "losers"): Promise<PolygonTickerSnapshot[]> {
    const raw = await polygonFetch(
      `/v2/snapshot/locale/us/markets/stocks/${direction}`,
      PolygonSnapshotResponseSchema,
    );

    return raw?.tickers ?? [];
  },
};
