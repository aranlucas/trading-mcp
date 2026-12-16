import type { z } from "zod";
import { describe, expect, it } from "vitest";
import { AlpacaOrderRequestSchema } from "@/lib/alpaca.js";

type OrderFields = Partial<z.input<typeof AlpacaOrderRequestSchema>>;

const base = { symbol: "AAPL", qty: 1, side: "buy", time_in_force: "day" } as const;

function issueMessages(request: OrderFields) {
  const parsed = AlpacaOrderRequestSchema.safeParse({ ...base, ...request });

  return parsed.success ? [] : parsed.error.issues.map((issue) => issue.message);
}

describe("AlpacaOrderRequestSchema", () => {
  it("rejects limit order without limit_price", () => {
    expect(issueMessages({ type: "limit" })).toEqual([
      "A limit price is required for limit and stop_limit orders",
    ]);
  });

  it("rejects stop order without stop_price", () => {
    expect(issueMessages({ type: "stop" })).toEqual([
      "A stop price is required for stop and stop_limit orders",
    ]);
  });

  it.each([
    [
      { type: "market", limit_price: 150 },
      "A limit price is only allowed for limit and stop_limit orders",
    ],
    [
      { type: "stop", stop_price: 140, limit_price: 150 },
      "A limit price is only allowed for limit and stop_limit orders",
    ],
    [
      { type: "market", stop_price: 140 },
      "A stop price is only allowed for stop and stop_limit orders",
    ],
    [
      { type: "limit", limit_price: 150, stop_price: 140 },
      "A stop price is only allowed for stop and stop_limit orders",
    ],
  ] as const)("rejects a price the order type does not use: %j", (request, message) => {
    expect(issueMessages(request)).toEqual([message]);
  });

  it.each([
    { type: "market" },
    { type: "limit", limit_price: 150 },
    { type: "stop", stop_price: 140 },
    { type: "stop_limit", limit_price: 150, stop_price: 140 },
  ] as const)("accepts exactly the prices the order type uses: %j", (request) => {
    expect(issueMessages(request)).toEqual([]);
  });
});
