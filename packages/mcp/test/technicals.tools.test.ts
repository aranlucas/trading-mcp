import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import type { alpaca } from "@trading/core";
import { connectTestTools, ToolTextSchema } from "@test/mcp-test-client.js";

function barsFromCloses(closes: number[]) {
  return closes.map((c, i) => ({
    t: `2024-01-${String(i + 1).padStart(2, "0")}`,
    o: c,
    h: c,
    l: c,
    c,
    v: 1,
  }));
}

const alpacaMock = { getBars: vi.fn<typeof alpaca.getBars>() };

import { registerTechnicalTools } from "@/tools/technicals.js";

describe("Technical MCP tools", () => {
  let harness: Awaited<ReturnType<typeof connectTestTools>>;
  let registeredTools: Awaited<ReturnType<typeof connectTestTools>>["tools"];

  beforeEach(async () => {
    vi.clearAllMocks();
    harness = await connectTestTools((server) =>
      registerTechnicalTools(server, { alpaca: alpacaMock }),
    );
    registeredTools = harness.tools;
  });

  afterEach(async () => {
    await harness.close();
  });

  it("get_signals emits RSI oversold + MA bearish for downtrend", async () => {
    alpacaMock.getBars.mockResolvedValueOnce(
      barsFromCloses(Array.from({ length: 60 }, (_, i) => 160 - i)),
    );

    const tool = registeredTools.get("get_signals");
    const result = await tool!.handler({ symbol: "aapl" });

    const content = ToolTextSchema.parse(result);

    const signals = z
      .array(z.object({ type: z.string(), symbol: z.string() }))
      .parse(JSON.parse(content));

    expect(signals.some((s) => s.symbol === "AAPL")).toBe(true);
    expect(signals.some((s) => s.type === "RSI_OVERSOLD")).toBe(true);
    expect(signals.some((s) => s.type === "MA_BEARISH")).toBe(true);
  });

  it("get_signals emits RSI overbought + MA bullish for uptrend", async () => {
    alpacaMock.getBars.mockResolvedValueOnce(
      barsFromCloses(Array.from({ length: 60 }, (_, i) => 100 + i)),
    );

    const tool = registeredTools.get("get_signals");
    const result = await tool!.handler({ symbol: "aapl" });

    const content = ToolTextSchema.parse(result);
    const signals = z.array(z.object({ type: z.string() })).parse(JSON.parse(content));

    expect(signals.some((s) => s.type === "RSI_OVERBOUGHT")).toBe(true);
    expect(signals.some((s) => s.type === "MA_BULLISH")).toBe(true);
  });

  it("get_signals returns an error when history is too short", async () => {
    alpacaMock.getBars.mockResolvedValueOnce(
      barsFromCloses([100, 99, 98, 97, 96, 95, 94, 93, 92, 91]),
    );

    const tool = registeredTools.get("get_signals");
    const result = await tool!.handler({ symbol: "aapl" });

    expect(result).toHaveProperty("isError", true);
    const content = ToolTextSchema.parse(result);
    expect(content).toContain("Not enough data for signals");
  });

  it("emits RSI but no SMA50 alignment with 49 rising closes", async () => {
    alpacaMock.getBars.mockResolvedValueOnce(
      barsFromCloses(Array.from({ length: 49 }, (_, i) => 100 + i)),
    );
    const result = await registeredTools.get("get_signals")!.handler({ symbol: "AAPL" });

    expect(JSON.parse(ToolTextSchema.parse(result))).toMatchObject([{ type: "RSI_OVERBOUGHT" }]);
  });

  it.each([
    { length: 33, types: ["RSI_OVERBOUGHT", "BB_UPPER"] },
    { length: 34, types: ["RSI_OVERBOUGHT", "BB_UPPER", "MACD_BULLISH"] },
  ])(
    "reports expected signals after a price jump with $length closes",
    async ({ length, types }) => {
      alpacaMock.getBars.mockResolvedValueOnce(
        barsFromCloses([...Array.from({ length: length - 1 }, () => 100), 200]),
      );

      const result = await registeredTools.get("get_signals")!.handler({ symbol: "AAPL" });

      const signals = z
        .array(z.object({ type: z.string() }))
        .parse(JSON.parse(ToolTextSchema.parse(result)));

      expect(signals.map(({ type }) => type).toSorted()).toEqual(types.toSorted());
    },
  );

  it("does not call flat history overbought", async () => {
    alpacaMock.getBars.mockResolvedValueOnce(barsFromCloses(Array.from({ length: 50 }, () => 100)));
    const result = await registeredTools.get("get_signals")!.handler({ symbol: "AAPL" });
    const content = ToolTextSchema.parse(result);
    expect(JSON.parse(content)).toEqual([]);
  });

  it("reports unavailable SMA50 and MACD as null, not measured values", async () => {
    alpacaMock.getBars.mockResolvedValueOnce(
      barsFromCloses(Array.from({ length: 26 }, (_, i) => 100 + i)),
    );
    const result = await registeredTools.get("get_technicals")!.handler({ symbol: "aapl" });
    const content = ToolTextSchema.parse(result);
    expect(JSON.parse(content)).toMatchObject({
      symbol: "AAPL",
      rsi14: 100,
      sma50: null,
      sma200: null,
      macd: null,
    });
  });
});
