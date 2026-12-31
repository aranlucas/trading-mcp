import type { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import type { alpaca as alpacaProvider } from "@trading/core";
import { jsonResult } from "./result.js";

export type MarketDependencies = {
  alpaca: Pick<typeof alpacaProvider, "getBars" | "getMarketClock" | "getQuote">;
};

export function registerMarketTools(server: McpServer, { alpaca }: MarketDependencies) {
  server.registerTool(
    "get_quote",
    {
      title: "Get Stock Quote",
      description:
        "Get the latest available Alpaca daily-bar snapshot with observation time and data provenance. This is not a live trade tick; unavailable fields are null.",
      inputSchema: z.object({
        symbol: z.string().describe("Stock ticker symbol (e.g., AAPL, GOOGL)"),
      }),
      annotations: { readOnlyHint: true },
    },
    ({ symbol }) => jsonResult(() => alpaca.getQuote(symbol.toUpperCase())),
  );

  server.registerTool(
    "get_bars",
    {
      title: "Get Price Bars",
      description:
        "Get historical OHLCV price bars for a symbol, adjusted for splits but not dividends",
      inputSchema: z.object({
        symbol: z.string().describe("Stock ticker symbol"),
        timeframe: z
          .enum(["1Min", "5Min", "15Min", "1Hour", "1Day"])
          .default("1Day")
          .describe("Bar timeframe"),
        limit: z.number().min(1).max(1000).default(100).describe("Number of bars"),
      }),
      annotations: { readOnlyHint: true },
    },
    ({ symbol, timeframe, limit }) =>
      jsonResult(() => alpaca.getBars(symbol.toUpperCase(), timeframe, limit)),
  );

  server.registerTool(
    "get_market_status",
    {
      title: "Get Market Status",
      description: "Check if the market is currently open and get session times",
      inputSchema: z.object({}),
      annotations: { readOnlyHint: true },
    },
    () => jsonResult(() => alpaca.getMarketClock()),
  );
}
