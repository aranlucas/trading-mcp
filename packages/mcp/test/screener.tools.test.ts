import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { connectTestTools, ToolTextSchema } from "@test/mcp-test-client.js";
import { registerScreenerTools, type ScreenerDependencies } from "@/tools/screener.js";

type Finviz = ScreenerDependencies["finviz"];

type Yahoo = ScreenerDependencies["yahoo"];

const finviz = {
  getGainers: vi.fn<Finviz["getGainers"]>(),
  getLosers: vi.fn<Finviz["getLosers"]>(),
  getOversold: vi.fn<Finviz["getOversold"]>(),
  getOverbought: vi.fn<Finviz["getOverbought"]>(),
  getUnusualVolume: vi.fn<Finviz["getUnusualVolume"]>(),
  getNewHighs: vi.fn<Finviz["getNewHighs"]>(),
  getNewLows: vi.fn<Finviz["getNewLows"]>(),
  getMostVolatile: vi.fn<Finviz["getMostVolatile"]>(),
};

const polygon = {
  isConfigured: vi.fn<ScreenerDependencies["polygon"]["isConfigured"]>(),
  getGainersLosers: vi.fn<ScreenerDependencies["polygon"]["getGainersLosers"]>(),
};

const yahoo = { getTrending: vi.fn<Yahoo["getTrending"]>(), search: vi.fn<Yahoo["search"]>() };

const rows = ["AAA", "BBB", "CCC"].map((symbol) => ({
  symbol,
  company: `${symbol} Inc`,
  price: 10,
  changePercent: 5,
  volume: 1000,
  marketCap: "1B",
}));

const emptySearch: Awaited<ReturnType<Yahoo["search"]>> = {
  quotes: [],
  news: [],
  nav: [],
  lists: [],
  researchReports: [],
  screenerFieldResults: [],
  totalTime: 0,
  timeTakenForQuotes: 0,
  timeTakenForNews: 0,
  timeTakenForAlgowatchlist: 0,
  timeTakenForPredefinedScreener: 0,
  timeTakenForCrunchbase: 0,
  timeTakenForNav: 0,
  timeTakenForResearchReports: 0,
  timeTakenForScreenerField: 0,
  count: 0,
  explains: [],
  timeTakenForCulturalAssets: 0,
  timeTakenForSearchLists: 0,
};

describe("Screener MCP tools", () => {
  let harness: Awaited<ReturnType<typeof connectTestTools>>;

  beforeEach(async () => {
    vi.resetAllMocks();
    polygon.isConfigured.mockReturnValue(false);
    harness = await connectTestTools((server) =>
      registerScreenerTools(server, { finviz, polygon, yahoo }),
    );
  });

  afterEach(async () => {
    await harness.close();
  });

  const run = (name: string, args: Record<string, string | number>) => {
    const tool = harness.tools.get(name);

    if (!tool) {
      throw new Error(`${name} is not registered`);
    }

    return tool.handler(args);
  };

  const call = async (name: string, args: Record<string, string | number>) => {
    const result = await run(name, args);
    expect(result.isError).not.toBe(true);

    return z.json().parse(JSON.parse(ToolTextSchema.parse(result)));
  };

  it.each([
    ["get_oversold", finviz.getOversold],
    ["get_overbought", finviz.getOverbought],
    ["get_unusual_volume", finviz.getUnusualVolume],
    ["get_new_highs", finviz.getNewHighs],
    ["get_new_lows", finviz.getNewLows],
    ["get_volatile", finviz.getMostVolatile],
  ] as const)("%s returns its own Finviz screen, limited and labelled", async (name, screen) => {
    screen.mockResolvedValue(rows);

    expect(await call(name, { limit: 2 })).toEqual([
      { ...rows[0], source: "finviz" },
      { ...rows[1], source: "finviz" },
    ]);
  });

  describe.each([
    ["get_gainers", "gainers", finviz.getGainers],
    ["get_losers", "losers", finviz.getLosers],
  ] as const)("%s", (name, direction, fallback) => {
    it("prefers Polygon, applies the limit, and leaves unreported values out", async () => {
      polygon.isConfigured.mockReturnValue(true);
      polygon.getGainersLosers.mockResolvedValue([
        {
          ticker: "AAA",
          day: { c: 12, v: 500 },
          prevDay: { c: 10 },
          todaysChange: 2,
          todaysChangePerc: 20,
        },
        { ticker: "BBB" },
        { ticker: "CCC" },
      ]);

      expect(await call(name, { limit: 2 })).toEqual([
        {
          symbol: "AAA",
          price: 12,
          change: 2,
          changePercent: 20,
          volume: 500,
          source: "polygon",
        },
        { symbol: "BBB", source: "polygon" },
      ]);
      expect(polygon.getGainersLosers).toHaveBeenCalledExactlyOnceWith(direction);
      expect(fallback).not.toHaveBeenCalled();
    });

    it.each([
      ["is not configured", false],
      ["returns nothing", true],
    ])("falls back to Finviz when Polygon %s", async (_reason, configured) => {
      polygon.isConfigured.mockReturnValue(configured);
      polygon.getGainersLosers.mockResolvedValue([]);
      fallback.mockResolvedValue(rows.slice(0, 1));

      expect(await call(name, { limit: 1 })).toEqual([
        { symbol: "AAA", price: 10, changePercent: 5, volume: 1000, source: "finviz" },
      ]);
      expect(fallback).toHaveBeenCalledExactlyOnceWith(1);
    });
  });

  it("get_trending returns labelled symbols and forwards the limit", async () => {
    yahoo.getTrending.mockResolvedValue([{ symbol: "AAA" }, { symbol: "BBB" }]);

    expect(await call("get_trending", { limit: 2 })).toEqual([
      { symbol: "AAA", source: "yahoo" },
      { symbol: "BBB", source: "yahoo" },
    ]);
    expect(yahoo.getTrending).toHaveBeenCalledExactlyOnceWith(2);
  });

  it("search_symbols forwards the query and returns Yahoo's matches", async () => {
    const matches: Awaited<ReturnType<Yahoo["search"]>> = {
      ...emptySearch,
      count: 1,
      quotes: [{ symbol: "AAA", isYahooFinance: false, name: "AAA Inc", index: "", permalink: "" }],
    };

    yahoo.search.mockResolvedValue(matches);

    expect(await call("search_symbols", { query: "aaa inc" })).toMatchObject({
      count: 1,
      quotes: [{ symbol: "AAA", name: "AAA Inc" }],
    });
    expect(yahoo.search).toHaveBeenCalledExactlyOnceWith("aaa inc");
  });

  it.each([
    ["get_gainers", finviz.getGainers],
    ["get_losers", finviz.getLosers],
    ["get_oversold", finviz.getOversold],
    ["get_overbought", finviz.getOverbought],
    ["get_unusual_volume", finviz.getUnusualVolume],
    ["get_new_highs", finviz.getNewHighs],
    ["get_new_lows", finviz.getNewLows],
    ["get_volatile", finviz.getMostVolatile],
    ["get_trending", yahoo.getTrending],
    ["search_symbols", yahoo.search],
  ] as const)("%s reports a provider failure without its details", async (name, operation) => {
    operation.mockRejectedValue(new Error("synthetic-private-detail"));

    const result = await run(name, { query: "aaa" });
    expect(result.isError).toBe(true);
    expect(ToolTextSchema.parse(result)).toBe("Error: Internal server error");
  });
});
