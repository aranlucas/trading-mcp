import type { z } from "zod";
import type { Quote } from "../types/index.js";
import {
  FinnhubBasicFinancialsSchema,
  FinnhubEarningsResponseSchema,
  FinnhubInsiderResponseSchema,
  FinnhubQuoteSchema,
  type FinnhubBasicFinancials,
  type FinnhubEarning,
  type FinnhubInsiderTransaction,
} from "../schemas/index.js";
import * as finnhub from "finnhub";
import { parseQuote } from "../lib/quote.js";

const apiKey = process.env.FINNHUB_API_KEY ?? "";

const client = new finnhub.DefaultApi(apiKey);

// Finnhub has no TypeScript response contract. Validate at the callback boundary.
function promisify<T>(
  // The SDK callback supplies untrusted payloads that the provided endpoint schema immediately parses.
  // oxlint-disable-next-line anti-slop/no-unknown-parameters
  fn: (callback: (err: Error | null, data?: unknown) => void) => void,
  schema: z.ZodType<T>,
): Promise<T> {
  return new Promise((resolve, reject) => {
    fn((err, data) => {
      if (err) {
        reject(err);
      } else if (data === undefined) {
        reject(new Error("Finnhub callback returned no data"));
      } else {
        const parsed = schema.safeParse(data);

        if (parsed.success) {
          resolve(parsed.data);
        } else {
          reject(parsed.error);
        }
      }
    });
  });
}

export const finnhubProvider = {
  name: "finnhub" as const,

  isConfigured(): boolean {
    return !!apiKey;
  },

  async getQuote(symbol: string): Promise<Quote | null> {
    if (!apiKey) {
      return null;
    }

    try {
      const raw = await promisify((cb) => client.quote(symbol, cb), FinnhubQuoteSchema);

      return parseQuote(
        {
          symbol,
          price: raw.c,
          open: raw.o,
          high: raw.h,
          low: raw.l,
          close: raw.pc,
          change: raw.d,
          changePercent: raw.dp,
          timestamp: raw.t,
          source: "finnhub",
          kind: "market_snapshot",
          retrievedAt: new Date().toISOString(),
        },
        symbol,
      );
    } catch {
      return null;
    }
  },

  async getEarningsCalendar(from: string, to: string): Promise<FinnhubEarning[]> {
    if (!apiKey) {
      return [];
    }

    try {
      const raw = await promisify(
        (cb) => client.earningsCalendar({ from, to }, cb),
        FinnhubEarningsResponseSchema,
      );

      return raw.earningsCalendar ?? [];
    } catch {
      return [];
    }
  },

  async getInsiderTransactions(symbol: string): Promise<FinnhubInsiderTransaction[]> {
    if (!apiKey) {
      return [];
    }

    try {
      const raw = await promisify(
        (cb) => client.insiderTransactions(symbol, {}, cb),
        FinnhubInsiderResponseSchema,
      );

      return raw.data ?? [];
    } catch {
      return [];
    }
  },

  async getBasicFinancials(symbol: string): Promise<FinnhubBasicFinancials | null> {
    if (!apiKey) {
      return null;
    }

    try {
      return await promisify(
        (cb) => client.companyBasicFinancials(symbol, "all", cb),
        FinnhubBasicFinancialsSchema,
      );
    } catch {
      return null;
    }
  },
};
