import { afterEach, describe, expect, it, vi } from "vitest";
import { getMarketDataClient } from "@/services/market-data.js";
import type { YahooMarketDataSource } from "@/services/market-data.js";

const yahoo = {
  getHistory: vi.fn<YahooMarketDataSource["getHistory"]>(),
  getQuotes: vi.fn<YahooMarketDataSource["getQuotes"]>(),
  getQuote: vi.fn<YahooMarketDataSource["getQuote"]>(),
};

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  vi.useRealTimers();
});

describe("Yahoo market data history", () => {
  it("requests calendar headroom and returns the latest requested observations in order", async () => {
    vi.stubEnv("SCREENER_PROVIDER", "yahoo");
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-10-02T12:00:00Z"));
    vi.mocked(yahoo.getHistory).mockResolvedValueOnce({
      quotes: Array.from({ length: 70 }, (_, i) => ({
        date: new Date(Date.UTC(2026, 0, 70 - i)),
        close: 70 - i,
      })),
    });
    const client = getMarketDataClient(yahoo);
    const bars = await client.getBars("AAPL", 50);
    expect(bars).toHaveLength(50);
    expect(bars[0]?.c).toBe(21);
    expect(bars.at(-1)?.c).toBe(70);
    const from = vi.mocked(yahoo.getHistory).mock.calls[0]?.[1];
    expect(from).toBeInstanceOf(Date);
    expect((Date.now() - new Date(from!).getTime()) / 86_400_000).toBeGreaterThanOrEqual(84);
  });

  it("skips out-of-range numeric dates without losing valid history", async () => {
    vi.stubEnv("SCREENER_PROVIDER", "yahoo");
    yahoo.getHistory.mockResolvedValueOnce({
      quotes: [
        { date: 1e20, close: 999 },
        { date: 1767225600, close: 100 },
        { date: 1767312000000, close: 101 },
      ],
    });
    const bars = await getMarketDataClient(yahoo).getBars("AAPL", 10);
    expect(bars.map(({ t, c }) => ({ t, c }))).toEqual([
      { t: "2026-01-01T00:00:00.000Z", c: 100 },
      { t: "2026-01-02T00:00:00.000Z", c: 101 },
    ]);
  });

  it("does not turn a request for no observations into a provider call", async () => {
    vi.stubEnv("SCREENER_PROVIDER", "yahoo");
    vi.mocked(yahoo.getHistory).mockClear();
    expect(await getMarketDataClient(yahoo).getBars("AAPL", 0)).toEqual([]);
    expect(yahoo.getHistory).not.toHaveBeenCalled();
  });
});

describe("Yahoo screening snapshots", () => {
  it("requests each symbol once even when the batch fails and only one lookup succeeds", async () => {
    vi.stubEnv("SCREENER_PROVIDER", "yahoo");
    yahoo.getQuotes.mockRejectedValueOnce(new Error("batch unavailable"));
    yahoo.getQuote
      .mockClear()
      .mockResolvedValueOnce({ symbol: "AAPL", regularMarketPrice: 100 })
      .mockRejectedValueOnce(new Error("missing quote"));

    const snapshots = await getMarketDataClient(yahoo).getSnapshots([
      "AAPL",
      "MSFT",
      "aapl",
      "MSFT",
    ]);

    expect(yahoo.getQuote.mock.calls).toEqual([["AAPL"], ["MSFT"]]);
    expect(yahoo.getQuotes).toHaveBeenCalledWith(["AAPL", "MSFT"]);
    expect([...snapshots.keys()]).toEqual(["AAPL"]);
  });

  it("recovers only missing or invalid symbols and protects valid batch quotes", async () => {
    vi.stubEnv("SCREENER_PROVIDER", "yahoo");
    yahoo.getQuotes.mockResolvedValueOnce([
      { symbol: "AAPL", regularMarketPrice: 100 },
      { symbol: "MSFT", regularMarketPrice: 0 },
    ]);
    yahoo.getQuote
      .mockClear()
      .mockResolvedValueOnce({ symbol: "MSFT", regularMarketPrice: 200 })
      .mockResolvedValueOnce({ symbol: "AAPL", regularMarketPrice: 999 })
      .mockRejectedValueOnce(new Error("unavailable"));

    const snapshots = await getMarketDataClient(yahoo).getSnapshots([
      "AAPL",
      "MSFT",
      "msft",
      "OTHER",
      "EMPTY",
    ]);

    expect(yahoo.getQuote.mock.calls).toEqual([["MSFT"], ["OTHER"], ["EMPTY"]]);
    expect([...snapshots.keys()]).toEqual(["AAPL", "MSFT"]);
    expect(snapshots.get("AAPL")?.price).toBe(100);
    expect(snapshots.get("MSFT")?.price).toBe(200);
  });

  it("reports an outage instead of an empty result, and keeps unknown symbols empty", async () => {
    vi.stubEnv("SCREENER_PROVIDER", "yahoo");
    const outage = new Error("synthetic-private-outage");
    yahoo.getQuotes.mockRejectedValueOnce(outage).mockResolvedValueOnce([]);
    yahoo.getQuote.mockRejectedValueOnce(outage).mockRejectedValueOnce(new Error("unknown"));
    const client = getMarketDataClient(yahoo);

    await expect(client.getSnapshots(["AAPL"])).rejects.toMatchObject({
      status: 502,
      message: "Yahoo quotes are unavailable.",
    });
    expect((await client.getSnapshots(["NOTREAL99"])).size).toBe(0);
  });

  it("uses the shared quote contract and excludes unusable prices and unrequested symbols", async () => {
    vi.stubEnv("SCREENER_PROVIDER", "yahoo");
    yahoo.getQuote
      .mockRejectedValueOnce(new Error("missing"))
      .mockRejectedValueOnce(new Error("zero"));
    yahoo.getQuotes.mockResolvedValueOnce([
      { symbol: "MISSING" },
      { symbol: "ZERO", regularMarketPrice: 0 },
      { symbol: "UNREQUESTED", regularMarketPrice: 2 },
      { symbol: "AAPL", regularMarketPrice: 100, regularMarketVolume: 0, regularMarketChange: 0 },
    ]);

    const snapshots = await getMarketDataClient(yahoo).getSnapshots(["MISSING", "ZERO", "AAPL"]);

    expect([...snapshots.keys()]).toEqual(["AAPL"]);
    expect(snapshots.get("AAPL")).toMatchObject({
      price: 100,
      close: null,
      open: null,
      high: null,
      low: null,
      timestamp: null,
      volume: 0,
      change: 0,
      changePercent: null,
      source: "yahoo",
      kind: "market_snapshot",
    });
  });
});
