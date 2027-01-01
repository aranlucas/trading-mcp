// FRED (Federal Reserve Economic Data) provider; requests require an API key.

import { z } from "zod";
import {
  type FredSeries,
  type FredRelease,
  FredObservationsResponseSchema,
  FredSeriesResponseSchema,
  FredReleasesResponseSchema,
} from "../schemas/index.js";

const FRED_BASE = "https://api.stlouisfed.org/fred";

const apiKey = process.env.FRED_API_KEY ?? "";

type SeriesObservation = { date: string; value: number };

const ObservationValueSchema = z
  .string()
  .regex(z.regexes.number)
  .transform(Number)
  .pipe(z.number());

export interface EconomicSeries {
  id: string;
  title: string;
  value: number;
  date: string;
  units: string;
}

// Common economic indicators
export const INDICATORS = {
  GDP: "GDP",
  UNRATE: "UNRATE", // Unemployment rate
  CPIAUCSL: "CPIAUCSL", // CPI
  FEDFUNDS: "FEDFUNDS", // Fed funds rate
  DGS10: "DGS10", // 10-year treasury
  DGS2: "DGS2", // 2-year treasury
  DTWEXBGS: "DTWEXBGS", // Trade weighted dollar
  VIXCLS: "VIXCLS", // VIX
  SP500: "SP500", // S&P 500
  BAMLH0A0HYM2: "BAMLH0A0HYM2", // High yield spread
  T10Y2Y: "T10Y2Y", // 10y-2y spread (yield curve)
  M2SL: "M2SL", // M2 money supply
  MORTGAGE30US: "MORTGAGE30US", // 30-year mortgage rate
  UMCSENT: "UMCSENT", // Consumer sentiment
};

// Null means unavailable: no key, a failed request or a response that is not the documented shape.
async function fredFetch<T>(
  endpoint: string,
  params: Record<string, string>,
  schema: z.ZodType<T>,
): Promise<T | null> {
  if (!apiKey) {
    return null;
  }

  try {
    const query = new URLSearchParams({ ...params, api_key: apiKey, file_type: "json" });
    const response = await fetch(`${FRED_BASE}/${endpoint}?${query.toString()}`);

    return response.ok ? schema.parse(await response.json()) : null;
  } catch {
    return null;
  }
}

export const fred = {
  name: "fred" as const,

  isConfigured(): boolean {
    return !!apiKey;
  },

  async getSeries(seriesId: string, limit = 10): Promise<SeriesObservation[]> {
    const raw = await fredFetch(
      "series/observations",
      { series_id: seriesId, sort_order: "desc", limit: String(limit) },
      FredObservationsResponseSchema,
    );

    return (raw?.observations ?? []).flatMap((o) => {
      const value = ObservationValueSchema.safeParse(o.value);

      // Missing observations (".") are unavailable, not measured zeroes.
      return value.success ? [{ date: o.date, value: value.data }] : [];
    });
  },

  async getSeriesInfo(seriesId: string): Promise<FredSeries | null> {
    const raw = await fredFetch("series", { series_id: seriesId }, FredSeriesResponseSchema);

    return raw?.seriess?.[0] ?? null;
  },

  async getLatest(seriesId: string): Promise<EconomicSeries | null> {
    // Daily series list market holidays as missing, so the newest row alone can hold no value.
    const [[latest], info] = await Promise.all([
      this.getSeries(seriesId),
      this.getSeriesInfo(seriesId),
    ]);

    if (!latest || !info) {
      return null;
    }

    return {
      id: seriesId,
      title: info.title ?? seriesId,
      value: latest.value,
      date: latest.date,
      units: info.units ?? "",
    };
  },

  async getMacroSnapshot(): Promise<Map<string, EconomicSeries>> {
    const results = new Map<string, EconomicSeries>();

    await Promise.all(
      Object.entries(INDICATORS).map(async ([key, seriesId]) => {
        const data = await this.getLatest(seriesId);

        if (data) {
          results.set(key, data);
        }
      }),
    );

    return results;
  },

  async search(query: string, limit = 20): Promise<FredSeries[]> {
    const raw = await fredFetch(
      "series/search",
      { search_text: query, limit: String(limit) },
      FredSeriesResponseSchema,
    );

    return raw?.seriess ?? [];
  },

  async getReleases(limit = 20): Promise<FredRelease[]> {
    const raw = await fredFetch("releases", { limit: String(limit) }, FredReleasesResponseSchema);

    return raw?.releases ?? [];
  },
};
