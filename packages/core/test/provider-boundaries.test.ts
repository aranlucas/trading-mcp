import { describe, expect, it } from "vitest";
import {
  FredSeriesResponseSchema,
  FredReleasesResponseSchema,
  FinnhubEarningsResponseSchema,
  FinnhubInsiderResponseSchema,
  FinnhubBasicFinancialsSchema,
  PolygonDividendsResponseSchema,
} from "@/schemas/index.js";
import { toPublicError, ProviderError } from "@/lib/errors.js";

describe("Provider payload boundaries", () => {
  it("validates FRED metadata and preserves extensions", () => {
    const series = {
      id: "TEST",
      title: "Synthetic series",
      units: "Index",
      future: { revision: 2 },
    };

    expect(FredSeriesResponseSchema.parse({ seriess: [series] }).seriess).toEqual([series]);
    expect(FredSeriesResponseSchema.safeParse({ seriess: [42] }).success).toBe(false);
    expect(
      FredReleasesResponseSchema.parse({
        releases: [{ id: 1, name: "Synthetic", press_release: true, future: [] }],
      }).releases?.[0]?.future,
    ).toEqual([]);
  });

  it("preserves unavailable optional values and open metric dictionaries", () => {
    expect(
      FredSeriesResponseSchema.parse({ seriess: [{ id: "TEST", title: null, units: null }] })
        .seriess?.[0]?.title,
    ).toBeNull();
    expect(
      FinnhubBasicFinancialsSchema.parse({
        metric: { future: { values: [null, true, 1] } },
        series: { future: [1, 2] },
      }).metric?.future,
    ).toEqual({ values: [null, true, 1] });
  });

  it("validates Polygon endpoint objects while retaining provider extensions", () => {
    expect(
      PolygonDividendsResponseSchema.parse({
        results: [{ ticker: "TEST", cash_amount: 0, currency: "USD" }],
      }).results?.[0]?.cash_amount,
    ).toBe(0);
  });

  it("validates Finnhub object and list contracts, including null financial values", () => {
    expect(
      FinnhubEarningsResponseSchema.parse({
        earningsCalendar: [{ symbol: "TEST", epsActual: null }],
      }).earningsCalendar?.[0]?.epsActual,
    ).toBeNull();
    expect(
      FinnhubInsiderResponseSchema.parse({
        data: [{ symbol: "TEST", change: -1, transactionPrice: null }],
      }).data?.[0]?.change,
    ).toBe(-1);
    expect(
      FinnhubBasicFinancialsSchema.parse({
        symbol: "TEST",
        metric: { pe: null, date: "2026-01-01" },
        series: { annual: { eps: [{ period: "2025", v: 0 }] } },
      }).metric?.pe,
    ).toBeNull();
    expect(FinnhubBasicFinancialsSchema.safeParse({ metric: { pe: () => 1 } }).success).toBe(false);
  });
});

describe("Arbitrary JavaScript rejection boundaries", () => {
  it("never exposes arbitrary thrown values as public error messages", () => {
    expect(toPublicError({ message: "private" })).toMatchObject({
      status: 500,
      message: "Internal server error",
    });
    expect(
      toPublicError(
        new ProviderError({ provider: "test", operation: "getQuote", cause: "private" }),
      ),
    ).toMatchObject({ status: 502, code: "PROVIDER_ERROR", message: "Upstream provider error" });
  });
});
