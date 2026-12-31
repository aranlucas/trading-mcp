import type { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import {
  analyzeHistory,
  type alpaca as alpacaProvider,
  type Signal,
  type TechnicalIndicators,
} from "@trading/core";
import { jsonResult, toolError } from "./result.js";

export type TechnicalDependencies = {
  alpaca: Pick<typeof alpacaProvider, "getBars">;
};

function notEnoughData(purpose: string) {
  return {
    content: [{ type: "text" as const, text: `Error: Not enough data for ${purpose}` }],
    isError: true,
  };
}

/** Rule-based signals from at least 20 closes, ordered oldest first. */
function findSignals(symbol: string, closes: number[]): Signal[] {
  const timestamp = new Date().toISOString();
  const signals: Signal[] = [];
  const price = closes.at(-1) ?? 0;
  const { rsi14, sma20, sma50, bollingerBands, macd } = analyzeHistory(closes);

  const add = (
    type: string,
    direction: Signal["direction"],
    strength: number,
    description: string,
  ) => {
    signals.push({ symbol, type, direction, strength, timestamp, description });
  };

  if (rsi14 !== null && rsi14 < 30) {
    add(
      "RSI_OVERSOLD",
      "bullish",
      (30 - rsi14) / 30,
      `RSI at ${rsi14.toFixed(2)} indicates oversold conditions`,
    );
  } else if (rsi14 !== null && rsi14 > 70) {
    add(
      "RSI_OVERBOUGHT",
      "bearish",
      (rsi14 - 70) / 30,
      `RSI at ${rsi14.toFixed(2)} indicates overbought conditions`,
    );
  }

  if (sma20 !== null && sma50 !== null) {
    if (price > sma20 && sma20 > sma50) {
      add("MA_BULLISH", "bullish", 0.7, "Price above SMA20, SMA20 above SMA50 (bullish alignment)");
    } else if (price < sma20 && sma20 < sma50) {
      add("MA_BEARISH", "bearish", 0.7, "Price below SMA20, SMA20 below SMA50 (bearish alignment)");
    }
  }

  if (bollingerBands !== null) {
    if (price < bollingerBands.lower) {
      add("BB_LOWER", "bullish", 0.6, "Price below lower Bollinger Band (potential bounce)");
    } else if (price > bollingerBands.upper) {
      add("BB_UPPER", "bearish", 0.6, "Price above upper Bollinger Band (potential pullback)");
    }
  }

  if (macd !== null) {
    const { value, histogram } = macd;
    const strength = Math.min(1, Math.abs(histogram) / (Math.abs(value) || 1)) || 0.3;

    if (histogram > 0 && value > 0) {
      add("MACD_BULLISH", "bullish", strength, "MACD histogram above zero (bullish momentum)");
    } else if (histogram < 0 && value < 0) {
      add("MACD_BEARISH", "bearish", strength, "MACD histogram below zero (bearish momentum)");
    }
  }

  return signals;
}

export function registerTechnicalTools(server: McpServer, { alpaca }: TechnicalDependencies) {
  async function dailyCloses(symbol: string): Promise<number[]> {
    const bars = await alpaca.getBars(symbol, "1Day", 200);

    return bars.map((bar) => bar.c);
  }

  server.registerTool(
    "get_technicals",
    {
      title: "Get Technical Indicators",
      description:
        "Calculate technical indicators (RSI, MACD, SMA, EMA, Bollinger Bands) for a symbol",
      inputSchema: z.object({
        symbol: z.string().describe("Stock ticker symbol"),
      }),
      annotations: { readOnlyHint: true },
    },
    async ({ symbol: input }) => {
      const symbol = input.toUpperCase();

      try {
        const closes = await dailyCloses(symbol);

        if (closes.length < 26) {
          return notEnoughData("indicators");
        }

        return await jsonResult((): TechnicalIndicators => ({
          symbol,
          timestamp: new Date().toISOString(),
          ...analyzeHistory(closes),
        }));
      } catch (error) {
        return toolError(error);
      }
    },
  );

  server.registerTool(
    "get_signals",
    {
      title: "Get Trading Signals",
      description: "Generate trading signals based on technical analysis",
      inputSchema: z.object({
        symbol: z.string().describe("Stock ticker symbol"),
      }),
      annotations: { readOnlyHint: true },
    },
    async ({ symbol: input }) => {
      const symbol = input.toUpperCase();

      try {
        const closes = await dailyCloses(symbol);

        if (closes.length < 20) {
          return notEnoughData("signals");
        }

        return await jsonResult(() => findSignals(symbol, closes));
      } catch (error) {
        return toolError(error);
      }
    },
  );
}
