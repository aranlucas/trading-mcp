import { createMockAlpaca } from "@alpacahq/alpaca-trade-api/testing";
import { describe, expect, it } from "vitest";
import { mapOrder, parseTimeframe, mapMarketClock } from "@/lib/alpaca.js";

describe("Alpaca SDK order normalization (synthetic only)", () => {
  it("preserves SDK order types and time-in-force values beyond the submission form", () => {
    expect(
      mapOrder({ type: "trailing_stop", timeInForce: "opg", status: "accepted" }),
    ).toMatchObject({ type: "trailing_stop", timeInForce: "opg", status: "accepted" });
  });

  it("retains existing submission fallbacks when optional SDK values are absent", () => {
    expect(
      mapOrder(
        { type: "market", timeInForce: "day", filledAt: null },
        {
          symbol: "TEST",
          qty: 3,
          type: "market",
          side: "sell",
          time_in_force: "day",
        },
      ),
    ).toMatchObject({
      symbol: "TEST",
      quantity: 3,
      side: "sell",
      status: "new",
      filledQuantity: 0,
      filledAt: undefined,
    });
  });
});

describe("Alpaca timeframe boundary", () => {
  it.each(["1Day", "5Min", "23Hour", "1Week", "1Month"])("builds SDK timeframe %s", (value) => {
    expect(parseTimeframe(value)).toBe(value);
  });

  it.each(["garbage", "0Min", "1Second", "-1Day"])(
    "rejects invalid timeframe %s locally",
    (value) => {
      expect(() => parseTimeframe(value)).toThrow(Error);
    },
  );
});

// Exercise the installed SDK transport and generated deserializers on actual wire keys.
// createMockAlpaca supplies canned in-memory fetch responses and cannot reach a broker.
describe("Alpaca wire-to-domain compatibility", () => {
  const wire = {
    id: "synthetic-wire-order",
    symbol: "TEST",
    side: "sell",
    type: "stop_limit",
    qty: "2.5",
    notional: null,
    filled_qty: "1.25",
    limit_price: "123.45",
    stop_price: "125.50",
    time_in_force: "gtc",
    created_at: "2026-01-01T12:00:00Z",
    filled_at: "2026-01-01T12:01:00Z",
  };

  it.each(["partially_filled", "future_broker_state"])(
    "deserializes snake_case orders and preserves %s",
    async (status) => {
      const client = createMockAlpaca([
        { method: "GET", path: "/v2/orders/synthetic-wire-order", body: { ...wire, status } },
      ]);

      const sdkOrder = await client.trading.orders.getOrderByOrderID({ orderId: wire.id });
      expect(mapOrder(sdkOrder)).toEqual({
        id: wire.id,
        symbol: "TEST",
        side: "sell",
        type: "stop_limit",
        quantity: 2.5,
        filledQuantity: 1.25,
        limitPrice: 123.45,
        stopPrice: 125.5,
        status,
        timeInForce: "gtc",
        createdAt: String(new Date(wire.created_at)),
        filledAt: String(new Date(wire.filled_at)),
      });
    },
  );

  it.each([true, false])(
    "deserializes the legacy clock's snake_case fields (open=%s)",
    async (isOpen) => {
      const nextOpen = "2026-01-02T14:30:00Z";
      const nextClose = "2026-01-02T21:00:00Z";

      const client = createMockAlpaca([
        {
          method: "GET",
          path: "/v2/clock",
          body: {
            is_open: isOpen,
            next_open: nextOpen,
            next_close: nextClose,
            timestamp: "2026-01-01T12:00:00Z",
          },
        },
      ]);

      const sdkClock = await client.trading.clock.legacyClock();
      expect(mapMarketClock(sdkClock)).toEqual({
        isOpen,
        nextOpen: String(new Date(nextOpen)),
        nextClose: String(new Date(nextClose)),
      });
    },
  );
});
