import { describe, expect, it } from "vitest";
import { AlpacaOrderRequestSchema } from "@/lib/alpaca.js";

describe("AlpacaOrderRequestSchema", () => {
  it("rejects limit order without limit_price", () => {
    const parsed = AlpacaOrderRequestSchema.safeParse({
      symbol: "AAPL",
      qty: 1,
      side: "buy",
      type: "limit",
      time_in_force: "day",
    });

    expect(parsed.success).toBe(false);
  });

  it("rejects stop order without stop_price", () => {
    const parsed = AlpacaOrderRequestSchema.safeParse({
      symbol: "AAPL",
      qty: 1,
      side: "buy",
      type: "stop",
      time_in_force: "day",
    });

    expect(parsed.success).toBe(false);
  });
});
