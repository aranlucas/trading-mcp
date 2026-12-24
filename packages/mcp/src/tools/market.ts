import { toolError } from "./result.js";
// Market data tools

import type { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import { alpaca as alpacaProvider } from "@trading/core";

export type MarketDependencies = {
  alpaca: Pick<typeof alpacaProvider, "getBars" | "getMarketClock" | "getQuote">;
};

const defaultDependencies: MarketDependencies = { alpaca: alpacaProvider };

export function registerMarketTools(
  server: McpServer,
  dependencies: MarketDependencies = defaultDependencies,
) {
  const { alpaca } = dependencies;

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
    async ({ symbol }) => {
      try {
        const quote = await alpaca.getQuote(symbol.toUpperCase());

        return {
          content: [{ type: "text" as const, text: JSON.stringify(quote, null, 2) }],
        };
      } catch (error) {
        return toolError(error);
      }
    },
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
    async ({ symbol, timeframe, limit }) => {
      try {
        const bars = await alpaca.getBars(symbol.toUpperCase(), timeframe, limit);

        return {
          content: [{ type: "text" as const, text: JSON.stringify(bars, null, 2) }],
        };
      } catch (error) {
        return toolError(error);
      }
    },
  );

  server.registerTool(
    "get_market_status",
    {
      title: "Get Market Status",
      description: "Check if the market is currently open and get session times",
      inputSchema: z.object({}),
      annotations: { readOnlyHint: true },
    },
    async () => {
      try {
        const status = await alpaca.getMarketClock();

        return {
          content: [{ type: "text" as const, text: JSON.stringify(status, null, 2) }],
        };
      } catch (error) {
        return toolError(error);
      }
    },
  );
}
