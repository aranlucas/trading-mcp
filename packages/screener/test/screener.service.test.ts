import { apiLogger, type Bar, type Quote } from "@trading/core";
import { setTimeout } from "node:timers/promises";
import { describe, it, expect, vi, beforeEach } from "vitest";

// Generate bars with a deterministic RSI tendency.
function generateBarsForRsi(targetRsi: number, periods = 30): Bar[] {
  const bars = [];
  let price = 100;

  // The implementation calculates RSI from the last 14 changes. Use a fixed
  // number of unit gains in that window so the signal boundary is predictable.
  const rsiPeriod = 14;
  const upDaysInRsiWindow = Math.round((targetRsi / 100) * rsiPeriod);

  const changes = Array.from({ length: periods - 1 }, (_, index) => {
    const rsiWindowStart = periods - 1 - rsiPeriod;

    if (index < rsiWindowStart) {
      return 0;
    }

    const dayInRsiWindow = index - rsiWindowStart;

    return dayInRsiWindow < upDaysInRsiWindow ? 1 : -1;
  });

  for (let i = 0; i < periods; i++) {
    const date = new Date(Date.UTC(2024, 0, i + 1));
    const change = i === 0 ? 0 : changes[i - 1]!;
    price = Math.max(10, price + change);

    bars.push({
      t: date.toISOString().slice(0, 10),
      o: price - change / 2,
      h: price + Math.abs(change) / 2,
      l: price - Math.abs(change) / 2 - 0.5,
      c: price,
      v: 50000000,
    });
  }

  return bars;
}

// Generate bars with a deterministic SMA alignment.
function generateBarsForSmaAlignment(
  aboveSma20: boolean,
  aboveSma50: boolean,
  periods = 60,
): Bar[] {
  const bars = [];

  // Start at 100, adjust trend based on desired alignment
  let price = 100;
  let trend: number;

  if (aboveSma20 && aboveSma50) {
    // Uptrend - price consistently above both SMAs
    trend = 0.5;
  } else if (!aboveSma20 && !aboveSma50) {
    // Downtrend - price below both SMAs
    trend = -0.5;
  } else {
    // Mixed - no trend
    trend = 0;
  }

  for (let i = 0; i < periods; i++) {
    const date = new Date(Date.UTC(2024, 0, i + 1));
    // Oscillate mixed-alignment fixtures so the RSI stays neutral instead of
    // being treated as overbought when every close is identical.
    const change = i === 0 ? 0 : trend || (i % 2 === 0 ? 1 : -1);
    price = Math.max(10, price + change);

    bars.push({
      t: date.toISOString().slice(0, 10),
      o: price - 0.5,
      h: price + 1,
      l: price - 1,
      c: price,
      v: 50000000,
    });
  }

  return bars;
}

// Bars whose average is exactly the given close.
function closesAt(close: number, periods: number): Bar[] {
  return generateBarsForSmaAlignment(true, true, periods).map((bar) => ({ ...bar, c: close }));
}

// Mock data for different scenarios
const mockSnapshots = new Map<string, Quote>([
  [
    "AAPL",
    {
      symbol: "AAPL",
      price: 175.5,
      open: 160.0,
      high: 176.2,
      low: 173.8,
      close: 174.0,
      volume: 50000000,
      change: 1.5,
      changePercent: 0.86,
      timestamp: "2024-01-15T16:00:00.000Z",
      source: "yahoo",
      kind: "market_snapshot",
      retrievedAt: "2024-01-15T16:01:00.000Z",
    },
  ],
  [
    "MSFT",
    {
      symbol: "MSFT",
      price: 380.25,
      open: 378.0,
      high: 382.0,
      low: 377.5,
      close: 378.0,
      volume: 25000000,
      change: 2.25,
      changePercent: 0.6,
      timestamp: "2024-01-15T16:00:00.000Z",
      source: "yahoo",
      kind: "market_snapshot",
      retrievedAt: "2024-01-15T16:01:00.000Z",
    },
  ],
  [
    "GOOGL",
    {
      symbol: "GOOGL",
      price: 142.8,
      open: 141.5,
      high: 143.5,
      low: 141.0,
      close: 141.5,
      volume: 18000000,
      change: 1.3,
      changePercent: 0.92,
      timestamp: "2024-01-15T16:00:00.000Z",
      source: "yahoo",
      kind: "market_snapshot",
      retrievedAt: "2024-01-15T16:01:00.000Z",
    },
  ],
  [
    "NVDA",
    {
      symbol: "NVDA",
      price: 550.0,
      open: 540.0,
      high: 555.0,
      low: 538.0,
      close: 540.0,
      volume: 35000000,
      change: 10.0,
      changePercent: 1.85,
      timestamp: "2024-01-15T16:00:00.000Z",
      source: "yahoo",
      kind: "market_snapshot",
      retrievedAt: "2024-01-15T16:01:00.000Z",
    },
  ],
  [
    "INTC",
    {
      symbol: "INTC",
      price: 45.5,
      open: 46.0,
      high: 46.5,
      low: 45.0,
      close: 46.0,
      volume: 28000000,
      change: -0.5,
      changePercent: -1.09,
      timestamp: "2024-01-15T16:00:00.000Z",
      source: "yahoo",
      kind: "market_snapshot",
      retrievedAt: "2024-01-15T16:01:00.000Z",
    },
  ],
]);

// Mock bars for each symbol
const mockBarsNeutral = generateBarsForSmaAlignment(false, true, 60);

const mockBarsOversold = generateBarsForRsi(20, 30);

const mockBarsOverbought = generateBarsForRsi(85, 30);

function barsForSymbol(symbol: string): Bar[] {
  if (symbol === "INTC") {
    return mockBarsOversold;
  }

  if (symbol === "NVDA") {
    return mockBarsOverbought;
  }

  return mockBarsNeutral;
}

// Inject the exact market-data contract, without replacing the core module.
const alpaca = {
  getSnapshots: vi.fn<MarketDataClient["getSnapshots"]>().mockImplementation((symbols) => {
    const result = new Map<string, Quote>();

    for (const symbol of symbols) {
      const snapshot = mockSnapshots.get(symbol);

      if (snapshot) {
        result.set(symbol, snapshot);
      }
    }

    return Promise.resolve(result);
  }),
  getBars: vi
    .fn<MarketDataClient["getBars"]>()
    .mockImplementation((symbol) => Promise.resolve(barsForSymbol(symbol))),
} satisfies MarketDataClient;

import type { ScanCriteria } from "@/contracts.js";
import { ScreenerService } from "@/services/screener.js";
import type { MarketDataClient } from "@/services/market-data.js";

describe("ScreenerService", () => {
  let screener: ScreenerService;

  it("requires known volume for a requested volume filter, including a zero threshold", async () => {
    const base = mockSnapshots.get("AAPL")!;
    alpaca.getSnapshots.mockResolvedValueOnce(new Map([["AAPL", { ...base, volume: null }]]));
    expect(await screener.scan({ symbols: ["AAPL"], minVolume: 0 })).toEqual([]);
    alpaca.getSnapshots.mockResolvedValueOnce(new Map([["AAPL", { ...base, volume: 0 }]]));
    expect(await screener.scan({ symbols: ["AAPL"], minVolume: 0 })).toHaveLength(1);
  });

  it("preserves unavailable scan fields when no matching predicate was requested", async () => {
    const base = mockSnapshots.get("AAPL")!;
    alpaca.getSnapshots.mockResolvedValueOnce(
      new Map([["AAPL", { ...base, volume: null, change: null, changePercent: null }]]),
    );
    expect(await screener.scan({ symbols: ["AAPL"] })).toMatchObject([
      { symbol: "AAPL", price: base.price, volume: null, change: null, changePercent: null },
    ]);
  });

  it("uses reported mover changes when a previous close is unavailable and skips wholly unavailable changes", async () => {
    const base = mockSnapshots.get("AAPL")!;
    alpaca.getSnapshots.mockResolvedValueOnce(
      new Map([
        ["AAPL", { ...base, close: null, change: null, changePercent: 2 }],
        ["UNKNOWN", { ...base, symbol: "UNKNOWN", close: null, change: null, changePercent: null }],
      ]),
    );
    expect(await screener.getMovers("gainers")).toMatchObject([
      { symbol: "AAPL", change: null, changePercent: 2 },
    ]);
  });

  it.each([
    { criteria: { minRsi: 0 }, tooShort: 14, enough: 15 },
    { criteria: { maxRsi: 100 }, tooShort: 14, enough: 15 },
    { criteria: { aboveSma20: true }, tooShort: 19, enough: 20 },
    { criteria: { aboveSma50: true }, tooShort: 49, enough: 50 },
    { criteria: { minRsi: 0, aboveSma50: true }, tooShort: 49, enough: 50 },
  ])("requires available history for $criteria", async ({ criteria, tooShort, enough }) => {
    const scan = { symbols: ["AAPL"], ...criteria };
    alpaca.getBars
      .mockResolvedValueOnce(generateBarsForSmaAlignment(true, true, tooShort))
      .mockResolvedValueOnce(generateBarsForSmaAlignment(true, true, enough));

    expect(await screener.scan(scan)).toEqual([]);
    expect(await screener.scan(scan)).toMatchObject([{ symbol: "AAPL" }]);
  });

  it.each([
    { criterion: "aboveSma20", tooShort: 19, enough: 20 },
    { criterion: "aboveSma50", tooShort: 49, enough: 50 },
  ])(
    "selects symbols at or below the average for $criterion: false, and excludes unknown averages",
    async ({ criterion, tooShort, enough }) => {
      // AAPL trades at 175.5.
      const symbolsFor = async (bars: Bar[], wanted: boolean) => {
        alpaca.getBars.mockResolvedValue(bars);
        const results = await screener.scan({ symbols: ["AAPL"], [criterion]: wanted });

        return results.map((result) => result.symbol);
      };

      expect(await symbolsFor(closesAt(200, enough), false)).toEqual(["AAPL"]);
      expect(await symbolsFor(closesAt(175.5, enough), false)).toEqual(["AAPL"]);
      expect(await symbolsFor(closesAt(100, enough), false)).toEqual([]);
      expect(await symbolsFor(closesAt(200, tooShort), false)).toEqual([]);
      expect(await symbolsFor(closesAt(200, enough), true)).toEqual([]);
      expect(await symbolsFor(closesAt(100, enough), true)).toEqual(["AAPL"]);
    },
  );

  it("explains a match with its provider, quote time and one reason per requested criterion", async () => {
    // Closes alternate around 150, so RSI14 is 50 and both averages are 150.
    alpaca.getBars.mockResolvedValue(
      closesAt(150, 60).map((bar, i) => ({ ...bar, c: i % 2 === 0 ? 149 : 151 })),
    );

    const [result] = await screener.scan({
      symbols: ["AAPL"],
      minPrice: 100,
      maxPrice: 200,
      minVolume: 1000,
      minRsi: 40,
      maxRsi: 60,
      aboveSma20: true,
      aboveSma50: true,
    });

    expect(result).toMatchObject({ source: "yahoo", timestamp: "2024-01-15T16:00:00.000Z" });
    expect(result?.reasons).toEqual([
      { criterion: "minPrice", description: "Price 175.5 is at or above 100" },
      { criterion: "maxPrice", description: "Price 175.5 is at or below 200" },
      { criterion: "minVolume", description: "Volume 50000000 is at or above 1000" },
      { criterion: "minRsi", description: "RSI14 50 is at or above 40" },
      { criterion: "maxRsi", description: "RSI14 50 is at or below 60" },
      { criterion: "aboveSma20", description: "Price 175.5 is above SMA20 150" },
      { criterion: "aboveSma50", description: "Price 175.5 is above SMA50 150" },
    ]);
  });

  it("explains a below-average match and leaves unrequested criteria and unknown times out", async () => {
    const base = mockSnapshots.get("AAPL")!;
    const unknownTime = new Map([["AAPL", { ...base, timestamp: null }]]);
    alpaca.getSnapshots.mockResolvedValueOnce(unknownTime).mockResolvedValueOnce(unknownTime);
    alpaca.getBars.mockResolvedValue(closesAt(200, 60));

    expect(await screener.scan({ symbols: ["AAPL"], aboveSma20: false })).toMatchObject([
      {
        timestamp: null,
        reasons: [{ criterion: "aboveSma20", description: "Price 175.5 is at or below SMA20 200" }],
      },
    ]);
    expect(await screener.scan({ symbols: ["AAPL"] })).toMatchObject([{ reasons: [] }]);
  });

  it("honors zero maximum RSI and price thresholds", async () => {
    vi.mocked(alpaca.getBars).mockResolvedValue(generateBarsForSmaAlignment(true, true));
    expect(await screener.scan({ symbols: ["AAPL"], maxRsi: 0 })).toEqual([]);
    expect(await screener.scan({ symbols: ["AAPL"], maxPrice: 0 })).toEqual([]);
    vi.mocked(alpaca.getBars).mockResolvedValue(generateBarsForSmaAlignment(false, false));
    expect(await screener.scan({ symbols: ["AAPL"], maxRsi: 0 })).toHaveLength(1);
  });

  it("still permits quote-only scans without price history", async () => {
    vi.mocked(alpaca.getBars).mockResolvedValue([]);
    expect(await screener.scan({ symbols: ["AAPL"] })).toHaveLength(1);
    expect(alpaca.getBars).not.toHaveBeenCalled();
  });

  it.each([
    {
      name: "scan",
      run: (symbols: string[]) => screener.scan({ symbols, minRsi: 0 }),
    },
    { name: "getSignals", run: (symbols: string[]) => screener.getSignals(symbols) },
  ])("$name fetches history concurrently and keeps symbol order", async ({ run }) => {
    const first = Promise.withResolvers<Bar[]>();
    const second = Promise.withResolvers<Bar[]>();
    alpaca.getBars.mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise);

    const pending = run(["AAPL", "INTC"]);
    // The second request must start while the first is still unanswered.
    await vi.waitFor(() => expect(alpaca.getBars).toHaveBeenCalledTimes(2));

    second.resolve(mockBarsOversold);
    await second.promise;
    first.resolve(mockBarsOversold);

    expect((await pending).map(({ symbol }) => symbol)).toEqual(["AAPL", "INTC"]);
  });

  it("shares a cap of 10 history requests across overlapping calls and still answers for every symbol", async () => {
    const symbols = Array.from({ length: 100 }, (_, i) => `S${i}`);
    const base = mockSnapshots.get("AAPL")!;
    alpaca.getSnapshots.mockResolvedValueOnce(
      new Map(symbols.map((symbol) => [symbol, { ...base, symbol }])),
    );

    const release = Promise.withResolvers<Bar[]>();
    alpaca.getBars.mockReturnValue(release.promise);

    const pending = Promise.all([
      screener.scan({ symbols, minRsi: 0 }),
      screener.getSignals(symbols),
    ]);

    await vi.waitFor(() => expect(alpaca.getBars).toHaveBeenCalledTimes(10));
    // Nothing has been answered yet; allow time for any request beyond the cap to start.
    await setTimeout(50);
    expect(alpaca.getBars).toHaveBeenCalledTimes(10);

    release.resolve(mockBarsOversold);
    const [results, signals] = await pending;

    expect(alpaca.getBars).toHaveBeenCalledTimes(200);
    expect(results.map(({ symbol }) => symbol)).toEqual(symbols);
    expect(signals.map(({ symbol }) => symbol)).toEqual(symbols);
  });

  it.each([
    {
      name: "scan",
      run: (symbols: string[]) => screener.scan({ symbols, minRsi: 0 }),
    },
    { name: "getSignals", run: (symbols: string[]) => screener.getSignals(symbols) },
  ])("$name logs a symbol whose history request fails and keeps the others", async ({ run }) => {
    const warn = vi.spyOn(apiLogger, "warn").mockImplementation(() => {});

    // Provider errors can hold the request, including its API keys.
    const failure = Object.assign(new Error("too many requests"), {
      request: { headers: { "APCA-API-SECRET-KEY": "synthetic-secret" } },
    });

    alpaca.getBars.mockRejectedValueOnce(failure).mockResolvedValueOnce(mockBarsOversold);

    const results = await run(["AAPL", "INTC"]);

    expect(results.map(({ symbol }) => symbol)).toEqual(["INTC"]);
    expect(warn).toHaveBeenCalledExactlyOnceWith(
      { symbol: "AAPL", errorName: "Error", error: "too many requests" },
      expect.any(String),
    );
    warn.mockRestore();
  });

  it("treats a measured zero SMA as available", async () => {
    vi.mocked(alpaca.getBars).mockResolvedValue(
      generateBarsForSmaAlignment(true, true).map((bar) => ({ ...bar, c: 0 })),
    );
    expect(await screener.scan({ symbols: ["AAPL"], aboveSma50: true })).toHaveLength(1);
  });

  beforeEach(() => {
    vi.clearAllMocks();
    alpaca.getBars.mockImplementation((symbol) => Promise.resolve(barsForSymbol(symbol)));
    screener = new ScreenerService(alpaca);
  });

  describe("scan", () => {
    it("should scan default universe when no symbols provided", async () => {
      const results = await screener.scan({});

      expect(results.length).toBeGreaterThan(0);
      expect(alpaca.getSnapshots).toHaveBeenCalledTimes(1);
    });

    it("should scan specific symbols when provided", async () => {
      const criteria: ScanCriteria = {
        symbols: ["AAPL", "MSFT"],
      };

      const results = await screener.scan(criteria);

      expect(results).toHaveLength(2);
      expect(alpaca.getSnapshots).toHaveBeenCalledWith(["AAPL", "MSFT"]);
    });

    it("should filter by minimum price", async () => {
      const criteria: ScanCriteria = {
        symbols: ["AAPL", "MSFT", "GOOGL", "NVDA", "INTC"],
        minPrice: 200,
      };

      const results = await screener.scan(criteria);

      // Should filter out GOOGL (142.8), AAPL (175.5), INTC (45.5)
      expect(results.every((r) => r.price >= 200)).toBe(true);
      expect(results.map((r) => r.symbol)).toContain("MSFT");
      expect(results.map((r) => r.symbol)).toContain("NVDA");
    });

    it("should filter by maximum price", async () => {
      const criteria: ScanCriteria = {
        symbols: ["AAPL", "MSFT", "GOOGL", "NVDA", "INTC"],
        maxPrice: 200,
      };

      const results = await screener.scan(criteria);

      // Should filter out MSFT (380.25), NVDA (550)
      expect(results.every((r) => r.price <= 200)).toBe(true);
      expect(results.map((r) => r.symbol)).toContain("AAPL");
      expect(results.map((r) => r.symbol)).toContain("GOOGL");
      expect(results.map((r) => r.symbol)).toContain("INTC");
    });

    it("should filter by minimum volume", async () => {
      const criteria: ScanCriteria = {
        symbols: ["AAPL", "MSFT", "GOOGL"],
        minVolume: 30000000,
      };

      const results = await screener.scan(criteria);

      // Should filter out MSFT (25M), GOOGL (18M)
      expect(results.every((r) => r.volume !== null && r.volume >= 30000000)).toBe(true);
      expect(results.map((r) => r.symbol)).toContain("AAPL");
    });
  });

  describe("getMovers", () => {
    it("excludes losses and applies the limit after ranking gainers", async () => {
      const gainers = await screener.getMovers("gainers", 5);
      const topTwo = await screener.getMovers("gainers", 2);

      expect(gainers.map((m) => m.symbol)).toEqual(["NVDA", "GOOGL", "AAPL", "MSFT"]);
      expect(topTwo.map((m) => m.symbol)).toEqual(["NVDA", "GOOGL"]);
    });

    it("returns only losers, with the steepest decline first", async () => {
      const snapshots = new Map(mockSnapshots);
      const meta = mockSnapshots.get("INTC")!;
      snapshots.set("META", { ...meta, symbol: "META", price: 90, close: 100 });
      alpaca.getSnapshots.mockResolvedValueOnce(snapshots);

      const movers = await screener.getMovers("losers", 5);

      expect(movers.map((m) => m.symbol)).toEqual(["META", "INTC"]);
    });

    it("should compute change percent vs previous close (not open)", async () => {
      const movers = await screener.getMovers("gainers", 10);
      const aapl = movers.find((m) => m.symbol === "AAPL");
      expect(aapl).toBeDefined();

      // If computed vs open: (175.5 - 160.0)/160.0 = 9.6875% (incorrect).
      // We want: (175.5 - 174.0)/174.0 = 0.862...% (previous close base).
      expect(aapl!.changePercent).toBeCloseTo(((175.5 - 174.0) / 174.0) * 100, 6);
    });
  });

  describe("getSignals", () => {
    it("emits signals for oversold and overbought symbols in the same watchlist", async () => {
      const signals = (await screener.getSignals(["INTC", "AAPL", "NVDA"])).toSorted((a, b) =>
        a.symbol.localeCompare(b.symbol),
      );

      expect(signals).toMatchObject([
        {
          symbol: "INTC",
          type: "RSI_OVERSOLD",
          direction: "bullish",
          description: "RSI at 21.4 - oversold",
        },
        {
          symbol: "NVDA",
          type: "RSI_OVERBOUGHT",
          direction: "bearish",
          description: "RSI at 85.7 - overbought",
        },
      ]);
      expect(signals[0]?.strength).toBeCloseTo(0.2857, 3);
      expect(signals[1]?.strength).toBeCloseTo(0.5238, 3);
      expect(signals[0]?.timestamp).toEqual(expect.any(String));
      expect(signals[1]?.timestamp).toEqual(expect.any(String));
    });
  });
});
