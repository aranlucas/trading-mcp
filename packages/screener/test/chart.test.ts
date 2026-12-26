import { describe, expect, it, vi } from "vitest";
import { analyzeHistory } from "@trading/core";
import { app } from "@/app.js";
import { createChartRoutes } from "@/routes/chart.js";
import { ChartSchema, getChart, type ChartSource } from "@/services/chart.js";

const DAY = 86_400_000;

// 14:30 UTC is the New York open in winter, which is how Yahoo stamps a finished daily bar.
const now = new Date("2026-02-10T18:00:00Z");
const today = Date.parse("2026-02-10T14:30:00Z");

const meta = {
  currency: "USD",
  exchangeTimezoneName: "America/New_York",
  currentTradingPeriod: {
    regular: { start: new Date("2026-02-10T14:30:00Z"), end: new Date("2026-02-10T21:00:00Z") },
  },
};

type Quotes = NonNullable<Awaited<ReturnType<ChartSource["getHistory"]>>["quotes"]>;

function quote(time: number, close: number): Quotes[number] {
  return {
    date: new Date(time),
    open: close,
    high: close + 1,
    low: close - 1,
    close,
    volume: 1000,
  };
}

function source(quotes: Quotes) {
  return { getHistory: vi.fn<ChartSource["getHistory"]>().mockResolvedValue({ meta, quotes }) };
}

describe("getChart", () => {
  it("starts long averages at the left edge and matches get_technicals on the last bar", async () => {
    const quotes = Array.from({ length: 400 }, (_, i) =>
      quote(today - (399 - i) * DAY, 100 + Math.sin(i) * 5 + i / 10),
    );

    const history = source(quotes);
    const chart = await getChart("TEST", "3m", history, now);
    const expected = analyzeHistory(quotes.map((q) => q.close ?? Number.NaN));

    // 92 days back from 10 February is 10 November; warm-up history before it is not returned.
    expect(chart.bars[0]?.time).toBe("2025-11-10");
    expect(chart.bars[0]?.sma200).not.toBeNull();
    const last = chart.bars.at(-1);
    expect(last?.sma20).toBeCloseTo(expected.sma20 ?? Number.NaN, 8);
    expect(last?.sma50).toBeCloseTo(expected.sma50 ?? Number.NaN, 8);
    expect(last?.sma200).toBeCloseTo(expected.sma200 ?? Number.NaN, 8);
    expect(last?.rsi14).toBeCloseTo(expected.rsi14 ?? Number.NaN, 8);
  });

  it("omits incomplete bars and keeps unknown volume null instead of plotting zero", async () => {
    const chart = await getChart(
      "TEST",
      "3m",
      source([
        { ...quote(today - 3 * DAY, 100), volume: null },
        { ...quote(today - 2 * DAY, 100), low: null },
        { ...quote(today - DAY, 100), close: 0 },
      ]),
      now,
    );

    expect(chart.bars).toEqual([
      {
        time: "2026-02-07",
        open: 100,
        high: 101,
        low: 99,
        close: 100,
        volume: null,
        sma20: null,
        sma50: null,
        sma200: null,
        rsi14: null,
      },
    ]);
  });

  it("dates bars by exchange day, so a late live bar replaces the same session's bar", async () => {
    // 01:00 UTC on the 11th is still the evening of the 10th in New York.
    const chart = await getChart(
      "TEST",
      "3m",
      source([quote(today, 100), quote(Date.parse("2026-02-11T01:00:00Z"), 104)]),
      now,
    );

    expect(chart.bars.map(({ time, close }) => ({ time, close }))).toEqual([
      { time: "2026-02-10", close: 104 },
    ]);
  });

  it.each([
    ["2026-02-10T18:00:00Z", true],
    ["2026-02-10T21:00:00Z", false],
  ])("at %s reports the last bar in progress: %s", async (at, inProgress) => {
    const chart = await getChart("TEST", "3m", source([quote(today, 100)]), new Date(at));
    expect(chart.lastBarInProgress).toBe(inProgress);
  });
});

describe("chart routes", () => {
  it.each(["/api/chart/data/notreal99", "/api/quotes/notreal99/bars"])(
    "answers 404 for unknown Yahoo history at %s",
    async (path) => {
      // Use the real Yahoo client: how it raises an unknown symbol is what this route depends on.
      const yahooFetch = vi.fn<typeof fetch>((input) => {
        const { pathname } = new URL(input instanceof Request ? input.url : input);
        expect(pathname).toBe("/v8/finance/chart/NOTREAL99");

        return Promise.resolve(
          Response.json(
            {
              chart: {
                result: null,
                error: { code: "Not Found", description: "No data found, symbol may be delisted" },
              },
            },
            { status: 404 },
          ),
        );
      });

      vi.stubGlobal("fetch", yahooFetch);

      const res = await app.request(path);

      expect(res.status).toBe(404);
      await expect(res.json()).resolves.toEqual({
        error: "No price history found for NOTREAL99",
        code: "NOT_FOUND",
      });
      vi.unstubAllGlobals();
    },
  );

  it("uppercases a class-share symbol and returns the documented shape", async () => {
    const history = source([quote(Date.now() - DAY, 100)]);
    const res = await createChartRoutes(history).request("http://test/data/brk-b?range=6m");

    expect(res.status).toBe(200);
    expect(history.getHistory.mock.calls[0]?.[0]).toBe("BRK-B");
    expect(ChartSchema.parse(await res.json())).toMatchObject({ symbol: "BRK-B", range: "6m" });
  });

  it.each(["data/a%20b", "data/AAPL?range=9y"])("rejects %s before asking Yahoo", async (path) => {
    const history = source([]);
    const res = await createChartRoutes(history).request(`http://test/${path}`);

    expect(res.status).toBe(400);
    expect(history.getHistory).not.toHaveBeenCalled();
  });

  it("serves the page and every script it loads, with scripts limited to this origin", async () => {
    const page = await app.request("http://test/api/chart");
    const html = await page.text();
    const scripts = [...html.matchAll(/src="([^"]+)"/g)].map((match) => match[1] ?? "");

    expect(page.headers.get("content-type")).toContain("text/html");
    expect(page.headers.get("content-security-policy")).toContain("script-src 'self'");
    expect(scripts).toEqual(["/api/chart/assets/chart.js"]);

    const paths = [...scripts, "/api/chart/assets/lightweight-charts.js"];

    const responses = await Promise.all(
      paths.map(async (path) => {
        const response = await app.request(`http://test${path}`);

        return response;
      }),
    );

    expect(responses.map(({ status, headers }) => [status, headers.get("content-type")])).toEqual(
      paths.map(() => [200, "text/javascript; charset=utf-8"]),
    );
  });
});
