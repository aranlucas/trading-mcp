import type { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import type {
  FinvizScreenerResult,
  finviz as finvizProvider,
  polygon as polygonProvider,
  yahoo as yahooProvider,
} from "@trading/core";
import { jsonResult } from "./result.js";

type FinvizScreen =
  | "getMostVolatile"
  | "getNewHighs"
  | "getNewLows"
  | "getOverbought"
  | "getOversold"
  | "getUnusualVolume";

type ScreenTool = {
  name: string;
  title: string;
  description: string;
  screen: FinvizScreen;
};

export type ScreenerDependencies = {
  polygon: Pick<typeof polygonProvider, "getGainersLosers" | "isConfigured">;
  yahoo: Pick<typeof yahooProvider, "getTrending" | "search">;
  finviz: Pick<typeof finvizProvider, "getGainers" | "getLosers" | FinvizScreen>;
};

const limitSchema = z.object({
  limit: z.number().min(1).max(50).default(20).describe("Number of results"),
});

const finvizScreens: ScreenTool[] = [
  {
    name: "get_oversold",
    title: "Get Oversold Stocks",
    description: "Get stocks with RSI below 30 (potentially undervalued)",
    screen: "getOversold",
  },
  {
    name: "get_overbought",
    title: "Get Overbought Stocks",
    description: "Get stocks with RSI above 70 (potentially overvalued)",
    screen: "getOverbought",
  },
  {
    name: "get_unusual_volume",
    title: "Get Unusual Volume",
    description: "Get stocks with unusually high trading volume",
    screen: "getUnusualVolume",
  },
  {
    name: "get_new_highs",
    title: "Get New 52-Week Highs",
    description: "Get stocks hitting new 52-week highs",
    screen: "getNewHighs",
  },
  {
    name: "get_new_lows",
    title: "Get New 52-Week Lows",
    description: "Get stocks hitting new 52-week lows",
    screen: "getNewLows",
  },
  {
    name: "get_volatile",
    title: "Get Most Volatile",
    description: "Get stocks with highest volatility",
    screen: "getMostVolatile",
  },
];

export function registerScreenerTools(
  server: McpServer,
  { yahoo, finviz, polygon }: ScreenerDependencies,
) {
  // Polygon has better data, but needs a key and can return nothing.
  async function movers(
    direction: "gainers" | "losers",
    limit: number,
    fallback: (limit: number) => Promise<FinvizScreenerResult[]>,
  ) {
    const snapshots = polygon.isConfigured() ? await polygon.getGainersLosers(direction) : [];

    if (snapshots.length > 0) {
      return snapshots.slice(0, limit).map((t) => ({
        symbol: t.ticker,
        price: t.day?.c ?? t.prevDay?.c,
        change: t.todaysChange,
        changePercent: t.todaysChangePerc,
        volume: t.day?.v,
        source: "polygon",
      }));
    }

    const results = await fallback(limit);

    return results.map((t) => ({
      symbol: t.symbol,
      price: t.price,
      changePercent: t.changePercent,
      volume: t.volume,
      source: "finviz",
    }));
  }

  server.registerTool(
    "get_gainers",
    {
      title: "Get Top Gainers",
      description: "Get stocks with the biggest gains today",
      inputSchema: limitSchema,
      annotations: { readOnlyHint: true },
    },
    ({ limit }) => jsonResult(() => movers("gainers", limit, (n) => finviz.getGainers(n))),
  );

  server.registerTool(
    "get_losers",
    {
      title: "Get Top Losers",
      description: "Get stocks with the biggest losses today",
      inputSchema: limitSchema,
      annotations: { readOnlyHint: true },
    },
    ({ limit }) => jsonResult(() => movers("losers", limit, (n) => finviz.getLosers(n))),
  );

  for (const { name, title, description, screen } of finvizScreens) {
    server.registerTool(
      name,
      { title, description, inputSchema: limitSchema, annotations: { readOnlyHint: true } },
      ({ limit }) =>
        jsonResult(async () => {
          const results = await finviz[screen]();

          return results.slice(0, limit).map((t) => ({ ...t, source: "finviz" }));
        }),
    );
  }

  server.registerTool(
    "get_trending",
    {
      title: "Get Trending Tickers",
      description: "Get currently trending stock tickers",
      inputSchema: limitSchema,
      annotations: { readOnlyHint: true },
    },
    ({ limit }) =>
      jsonResult(async () => {
        const results = await yahoo.getTrending(limit);

        return results.map((t) => ({ symbol: t.symbol, source: "yahoo" }));
      }),
  );

  server.registerTool(
    "search_symbols",
    {
      title: "Search Symbols",
      description: "Search for stock symbols by name or ticker",
      inputSchema: z.object({
        query: z.string().describe("Search query (company name or ticker)"),
      }),
      annotations: { readOnlyHint: true },
    },
    ({ query }) => jsonResult(() => yahoo.search(query)),
  );
}
