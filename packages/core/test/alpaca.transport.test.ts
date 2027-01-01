import { Alpaca } from "@alpacahq/alpaca-trade-api";
import { mockFetch } from "@alpacahq/alpaca-trade-api/testing";
import { z } from "zod";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { config } from "@/config.js";
import {
  cancelOrder,
  client,
  describeOrderSubmissionFailure,
  getBars,
  getOrder,
  getOrderByClientOrderId,
  getOrders,
  getPortfolio,
  getPositions,
  getQuote,
  getSnapshots,
  parseTimeframe,
  placeOrder,
} from "@/lib/alpaca.js";
import {
  NotFoundError,
  OrderLimitError,
  ProviderError,
  ValidationError,
  toPublicError,
} from "@/lib/errors.js";

const transport = vi.fn<ReturnType<typeof mockFetch>>();

const orderId = "00000000-0000-4000-8000-000000000001";

const wireOrder = {
  id: orderId,
  symbol: "TEST",
  side: "sell",
  type: "stop_limit",
  qty: "2.5",
  filled_qty: "1.25",
  limit_price: "101.25",
  stop_price: "100.50",
  time_in_force: "day",
  status: "partially_filled",
};

const orderRequest = {
  client_order_id: "synthetic-client-order",
  symbol: "TEST",
  side: "buy" as const,
  type: "stop_limit" as const,
  qty: 2.5,
  limit_price: 101.25,
  stop_price: 100.5,
  time_in_force: "day" as const,
};

const wirePosition = {
  symbol: "TEST",
  qty: "-2.5",
  avg_entry_price: "101.25",
  current_price: "100.50",
  market_value: "-251.25",
  unrealized_pl: "1.875",
  unrealized_plpc: "0.0074074",
};

function bar(day: string, close: number) {
  return { t: `${day}T14:30:00Z`, o: close - 1, h: close + 2, l: close - 2, c: close, v: 100 };
}

beforeEach(() => {
  transport.mockReset();
  transport.mockRejectedValue(new Error("Unexpected synthetic request"));

  // Keep the installed SDK's serialization, pagination and errors with an in-memory transport.
  const syntheticClient = new Alpaca({
    keyId: "synthetic-key",
    secret: "synthetic-secret",
    paper: true,
    rateLimit: false,
    fetchApi: transport,
  });

  vi.spyOn(client, "trading", "get").mockReturnValue(syntheticClient.trading);
  vi.spyOn(client, "marketData", "get").mockReturnValue(syntheticClient.marketData);
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("Alpaca history through the installed SDK", () => {
  it("collects the requested latest bars across short pages, then stops and returns chronological data", async () => {
    transport.mockImplementation(
      mockFetch([
        {
          path: "/v2/stocks/bars",
          respond: ({ url }) => {
            const token = url.searchParams.get("page_token");

            if (!token) {
              return { bars: { TEST: [bar("2026-01-05", 105)] }, next_page_token: "page-2" };
            }

            if (token === "page-2") {
              return { bars: { TEST: [bar("2026-01-02", 100)] }, next_page_token: "page-3" };
            }

            return { bars: { TEST: [bar("2026-01-01", 99)] }, next_page_token: null };
          },
        },
      ]),
    );
    const bars = await getBars("TEST", "1Day", 2);

    expect(bars.map(({ t, c }) => ({ t, c }))).toEqual([
      { t: "2026-01-02T14:30:00.000Z", c: 100 },
      { t: "2026-01-05T14:30:00.000Z", c: 105 },
    ]);
    expect(transport).toHaveBeenCalledTimes(2);
    const url = new URL(transport.mock.calls[0]?.[0] ?? "");
    expect(url.searchParams.get("start")).toBe("1970-01-01T00:00:00.000Z");
    expect(url.searchParams.get("sort")).toBe("desc");
    expect(url.searchParams.get("limit")).toBe("2");
  });

  it("uses only the latest two daily bars for price and previous close without requesting older pages", async () => {
    transport.mockImplementation(
      mockFetch([
        {
          path: "/v2/stocks/bars",
          body: {
            bars: { TEST: [bar("2026-01-05", 105), bar("2026-01-02", 100)] },
            next_page_token: "unneeded-page",
          },
        },
      ]),
    );

    expect(await getQuote("TEST")).toMatchObject({
      price: 105,
      close: 100,
      change: 5,
      changePercent: 5,
      timestamp: "2026-01-05T14:30:00.000Z",
    });
    expect(transport).toHaveBeenCalledTimes(1);
  });

  it("compares a split-day price with the previous close on the same share basis", async () => {
    // A 10-for-1 split between two sessions. Alpaca serves raw prices unless the request asks otherwise.
    transport.mockImplementation(
      mockFetch([
        {
          path: "/v2/stocks/bars",
          respond: ({ url }) => ({
            bars: {
              TEST: [
                bar("2026-01-05", 105),
                bar("2026-01-02", url.searchParams.get("adjustment") === "split" ? 100 : 1000),
              ],
            },
            next_page_token: null,
          }),
        },
      ]),
    );

    expect(await getQuote("TEST")).toMatchObject({ price: 105, close: 100, changePercent: 5 });
  });

  it.each([0, -1, 1.5, Number.NaN, Number.POSITIVE_INFINITY, 10001])(
    "rejects invalid bar count %s before requesting data",
    async (limit) => {
      await expect(getBars("TEST", "1Day", limit)).rejects.toBeInstanceOf(ValidationError);
      expect(transport).not.toHaveBeenCalled();
    },
  );

  it("classifies SDK-rejected timeframe amounts as local validation errors", () => {
    expect(() => parseTimeframe("60Min")).toThrow(ValidationError);
  });

  it("does not fabricate zero-price snapshots for symbols with no bars", async () => {
    transport.mockImplementation(
      mockFetch([
        {
          path: "/v2/stocks/bars",
          respond: ({ url }) => ({
            bars:
              url.searchParams.get("symbols") === "TEST" ? { TEST: [bar("2026-01-05", 105)] } : {},
            next_page_token: null,
          }),
        },
      ]),
    );

    await expect(getQuote("EMPTY")).rejects.toBeInstanceOf(NotFoundError);
    const snapshots = await getSnapshots(["TEST", "EMPTY"]);
    expect([...snapshots.keys()]).toEqual(["TEST"]);
    expect(snapshots.get("TEST")).toMatchObject({
      price: 105,
      close: null,
      change: null,
      changePercent: null,
      source: "alpaca",
      kind: "daily_bar",
    });
  });

  it("reports rejected credentials instead of an empty set of snapshots", async () => {
    transport.mockImplementation(
      mockFetch([{ path: "/v2/stocks/bars", status: 401, body: { message: "unauthorized." } }]),
    );

    const failure = await getSnapshots(["TEST", "OTHER"]).catch(toPublicError);

    expect(failure).toMatchObject({ status: 502, code: "PROVIDER_ERROR" });
  });

  it("returns no snapshot for a symbol Alpaca does not accept", async () => {
    transport.mockImplementation(
      mockFetch([{ path: "/v2/stocks/bars", status: 400, body: { message: "invalid symbol" } }]),
    );

    expect((await getSnapshots(["BAD"])).size).toBe(0);
  });

  it("propagates a later-page failure instead of returning incomplete history", async () => {
    transport.mockImplementation(
      mockFetch([
        {
          path: "/v2/stocks/bars",
          respond: ({ url }) =>
            url.searchParams.has("page_token")
              ? Response.json({ code: 50310000, message: "Synthetic outage" }, { status: 503 })
              : { bars: { TEST: [bar("2026-01-05", 105)] }, next_page_token: "page-2" },
        },
      ]),
    );

    await expect(getBars("TEST", "1Day", 2)).rejects.toMatchObject({ status: 503 });
    // The SDK retries the failed GET twice; the successful first page is not replayed.
    expect(transport).toHaveBeenCalledTimes(4);
  });
});

describe("Alpaca financial response boundaries", () => {
  it("preserves signed fractional positions and zero balances in the portfolio", async () => {
    transport.mockImplementation(
      mockFetch([
        { path: "/v2/account", body: { equity: "1000.25", cash: "0", buying_power: "2000.50" } },
        { path: "/v2/positions", body: [wirePosition] },
      ]),
    );

    expect(await getPortfolio()).toMatchObject({
      equity: 1000.25,
      cash: 0,
      buyingPower: 2000.5,
      positions: [
        {
          symbol: "TEST",
          quantity: -2.5,
          avgCost: 101.25,
          currentPrice: 100.5,
          marketValue: -251.25,
          unrealizedPL: 1.875,
          unrealizedPLPercent: 0.74074,
        },
      ],
    });
  });

  it.each([
    [
      { equity: "990", last_equity: "1000" },
      { dayChange: -10, dayChangePercent: -1 },
    ],
    [
      { equity: "1000", last_equity: "0" },
      { dayChange: 1000, dayChangePercent: null },
    ],
    [{ equity: "1000" }, { dayChange: null, dayChangePercent: null }],
    [{ last_equity: "1000" }, { dayChange: null, dayChangePercent: null }],
  ])("derives the day change from the previous close's equity: %j", async (account, expected) => {
    transport.mockImplementation(
      mockFetch([
        { path: "/v2/account", body: { cash: "0", buying_power: "0", ...account } },
        { path: "/v2/positions", body: [] },
      ]),
    );

    expect(await getPortfolio()).toMatchObject(expected);
  });

  it("lists more open orders than the broker's default page of 50", async () => {
    transport.mockImplementation(
      mockFetch([
        {
          path: "/v2/orders",
          respond: ({ url }) =>
            Response.json(
              Array.from({ length: 60 }, () => wireOrder).slice(
                0,
                Number(url.searchParams.get("limit") ?? 50),
              ),
            ),
        },
      ]),
    );

    expect(await getOrders()).toHaveLength(60);
  });

  it("reports an unknown order ID as not found", async () => {
    transport.mockImplementation(
      mockFetch([
        {
          path: `/v2/orders/${orderId}`,
          status: 404,
          body: { code: 40410000, message: "order not found" },
        },
      ]),
    );

    await expect(getOrder(orderId)).rejects.toBeInstanceOf(NotFoundError);
  });

  it("rejects partially numeric account values as upstream failures", async () => {
    transport.mockImplementation(
      mockFetch([
        { path: "/v2/account", body: { equity: "1000oops", cash: "0", buying_power: "0" } },
        { path: "/v2/positions", body: [] },
      ]),
    );

    await expect(getPortfolio().catch(toPublicError)).resolves.toEqual({
      status: 502,
      code: "PROVIDER_ERROR",
      message: "Invalid numeric value in Alpaca response",
    });
  });

  it.each(["12oops", "Infinity", "", " "])(
    "rejects malformed position amounts (%j) instead of publishing plausible or nonfinite numbers",
    async (qty) => {
      transport.mockImplementation(
        mockFetch([{ path: "/v2/positions", body: [{ ...wirePosition, qty }] }]),
      );

      await expect(getPositions()).rejects.toBeInstanceOf(ProviderError);
    },
  );

  it("rejects malformed order prices through both retrieval and listing", async () => {
    transport.mockImplementation(
      mockFetch([
        { path: `/v2/orders/${orderId}`, body: { ...wireOrder, limit_price: "101.25oops" } },
        { path: "/v2/orders", body: [{ ...wireOrder, limit_price: "101.25oops" }] },
      ]),
    );

    await expect(getOrder(orderId)).rejects.toBeInstanceOf(ProviderError);
    await expect(getOrders()).rejects.toBeInstanceOf(ProviderError);
  });
});

describe("Alpaca order request and failure contracts", () => {
  it("serializes fractional amounts and returns the broker's actual order state", async () => {
    transport.mockImplementation(
      mockFetch([{ method: "POST", path: "/v2/orders", body: wireOrder }]),
    );

    expect(await placeOrder(orderRequest)).toMatchObject({
      id: orderId,
      clientOrderId: "synthetic-client-order",
      quantity: 2.5,
      filledQuantity: 1.25,
      limitPrice: 101.25,
      stopPrice: 100.5,
      status: "partially_filled",
    });
    expect(transport).toHaveBeenCalledTimes(1);
    const body = transport.mock.calls[0]?.[1]?.body;
    expect(JSON.parse(z.string().parse(body))).toEqual({
      client_order_id: "synthetic-client-order",
      symbol: "TEST",
      qty: "2.5",
      side: "buy",
      type: "stop_limit",
      time_in_force: "day",
      limit_price: "101.25",
      stop_price: "100.5",
    });
  });

  it.each([
    { qty: 0 },
    { qty: -1 },
    { qty: Number.NaN },
    { qty: Number.POSITIVE_INFINITY },
    { limit_price: 0 },
    { stop_price: Number.POSITIVE_INFINITY },
    { limit_price: undefined },
    { stop_price: undefined },
    { client_order_id: "" },
    { client_order_id: "has space" },
    { client_order_id: "x".repeat(129) },
  ])("rejects invalid amounts or missing prices without submitting: %j", async (invalid) => {
    await expect(placeOrder({ ...orderRequest, ...invalid })).rejects.toBeInstanceOf(
      ValidationError,
    );
    expect(transport).not.toHaveBeenCalled();
  });

  it("generates and returns a client order ID when the caller omits one", async () => {
    transport.mockImplementation(
      mockFetch([{ method: "POST", path: "/v2/orders", body: wireOrder }]),
    );

    const { client_order_id: _omitted, ...withoutId } = orderRequest;

    const order = await placeOrder(withoutId);

    const sent = z
      .object({ client_order_id: z.uuid() })
      .parse(JSON.parse(z.string().parse(transport.mock.calls[0]?.[1]?.body)));

    expect(order.clientOrderId).toBe(sent.client_order_id);
    expect(transport).toHaveBeenCalledTimes(1);
  });

  it("retains broker rejection details without resubmitting an order", async () => {
    transport.mockImplementation(
      mockFetch([
        {
          method: "POST",
          path: "/v2/orders",
          status: 422,
          headers: { "X-Request-ID": "synthetic-request" },
          body: { code: 42210000, message: "Synthetic rejection" },
        },
      ]),
    );

    await expect(placeOrder(orderRequest)).rejects.toMatchObject({
      status: 422,
      code: 42210000,
      message: "Synthetic rejection",
      requestId: "synthetic-request",
    });
    expect(transport).toHaveBeenCalledTimes(1);
  });

  it.each([
    ["a broker 422", { status: 422, body: { code: 42210000, message: "insufficient qty" } }],
    [
      "a duplicate client order ID",
      { status: 422, body: { message: "client_order_id must be unique" } },
    ],
    [
      "an insufficient buying power 403",
      { status: 403, body: { message: "insufficient buying power" } },
    ],
  ])("classifies %s as a definite rejection exposing the broker reason", async (_case, reply) => {
    transport.mockImplementation(mockFetch([{ method: "POST", path: "/v2/orders", ...reply }]));

    const failure = await placeOrder(orderRequest).catch(describeOrderSubmissionFailure);

    expect(failure).toEqual({
      status: "submit_rejected",
      error: { status: reply.status, code: "ORDER_REJECTED", message: reply.body.message },
    });
    expect(transport).toHaveBeenCalledTimes(1);
  });

  it("classifies local validation as a rejection that never reached the broker", async () => {
    const failure = await placeOrder({ ...orderRequest, qty: 0 }).catch(
      describeOrderSubmissionFailure,
    );

    expect(failure).toMatchObject({ status: "submit_rejected", error: { status: 400 } });
    expect(transport).not.toHaveBeenCalled();
  });

  it.each([
    [
      "a lost connection",
      () => transport.mockRejectedValue(new TypeError("synthetic-private-reset")),
    ],
    [
      "a 503",
      () =>
        transport.mockResolvedValue(
          Response.json({ message: "synthetic-private-unavailable" }, { status: 503 }),
        ),
    ],
  ])("classifies %s as unconfirmed without exposing its detail", async (_case, arrange) => {
    arrange();

    const failure = await placeOrder(orderRequest).catch(describeOrderSubmissionFailure);

    expect(failure).toMatchObject({ status: "submit_unconfirmed" });
    expect(JSON.stringify(failure)).not.toContain("synthetic-private");
    expect(transport).toHaveBeenCalledTimes(1);
  });

  it("reconciles an order by the client order ID it was submitted with", async () => {
    transport.mockImplementation(
      mockFetch([
        {
          method: "GET",
          path: "/v2/orders:by_client_order_id",
          body: { ...wireOrder, client_order_id: "synthetic-client-order" },
        },
      ]),
    );

    expect(await getOrderByClientOrderId("synthetic-client-order")).toMatchObject({
      id: orderId,
      clientOrderId: "synthetic-client-order",
      status: "partially_filled",
    });
    const url = new URL(String(transport.mock.calls[0]?.[0]));
    expect(url.searchParams.get("client_order_id")).toBe("synthetic-client-order");
  });

  it("reports an unknown client order ID as not found and rejects malformed IDs locally", async () => {
    transport.mockImplementation(
      mockFetch([
        {
          method: "GET",
          path: "/v2/orders:by_client_order_id",
          status: 404,
          body: { message: "order not found" },
        },
      ]),
    );

    await expect(getOrderByClientOrderId("synthetic-missing")).rejects.toBeInstanceOf(
      NotFoundError,
    );
    await expect(getOrderByClientOrderId("has space")).rejects.toBeInstanceOf(ValidationError);
    expect(transport).toHaveBeenCalledTimes(1);
  });

  it("does not retry cancel DELETE after a 503 with the installed SDK default policy", async () => {
    transport
      .mockResolvedValueOnce(Response.json({ message: "synthetic-unavailable" }, { status: 503 }))
      .mockResolvedValueOnce(new Response(null, { status: 204 }));
    await expect(cancelOrder(orderId)).rejects.toMatchObject({ status: 503 });
    expect(transport).toHaveBeenCalledOnce();
    expect(transport.mock.calls[0]?.[1]?.method).toBe("DELETE");
  });

  it("does not turn a failed cancellation into success", async () => {
    transport.mockImplementation(
      mockFetch([
        {
          method: "DELETE",
          path: `/v2/orders/${orderId}`,
          status: 422,
          body: { code: 42210000, message: "Order cannot be canceled" },
        },
      ]),
    );

    await expect(cancelOrder(orderId)).rejects.toMatchObject({ status: 422 });
    expect(transport).toHaveBeenCalledTimes(1);
  });

  it.each([".", "..", "", "synthetic-order", "../account", `${orderId}/x`])(
    "rejects order ID %j before it can address another endpoint",
    async (invalid) => {
      await expect(getOrder(invalid)).rejects.toBeInstanceOf(ValidationError);
      await expect(cancelOrder(invalid)).rejects.toBeInstanceOf(ValidationError);
      expect(transport).not.toHaveBeenCalled();
    },
  );
});

function latestTrade(price?: number) {
  return {
    method: "GET",
    path: "/v2/stocks/TEST/trades/latest",
    body: { symbol: "TEST", trade: { p: price, s: 1, t: "2026-01-05T15:00:00Z", c: [], i: 1 } },
  };
}

function methods() {
  return transport.mock.calls.map(([, init]) => init?.method ?? "GET");
}

describe("per-order limits", () => {
  const configuredLimits = config.alpaca.orderLimits;

  const limitOrder = {
    client_order_id: "synthetic-client-order",
    symbol: "TEST",
    side: "buy" as const,
    type: "limit" as const,
    time_in_force: "day" as const,
  };

  const submitted = { method: "POST", path: "/v2/orders", body: wireOrder };

  beforeEach(() => {
    config.alpaca.orderLimits = { maxQuantity: 10, maxNotional: 500 };
  });

  afterEach(() => {
    config.alpaca.orderLimits = configuredLimits;
  });

  it("refuses a quantity above the share limit without contacting Alpaca", async () => {
    const refusal = placeOrder({ ...limitOrder, qty: 11, limit_price: 1 });

    await expect(refusal).rejects.toBeInstanceOf(OrderLimitError);
    await expect(refusal).rejects.toThrow(
      "Quantity 11 exceeds the limit of 10 shares per order (ALPACA_MAX_ORDER_QTY).",
    );
    expect(transport).not.toHaveBeenCalled();
  });

  it("bounds a buy limit by its limit price without requesting market data", async () => {
    transport.mockImplementation(mockFetch([submitted]));

    await expect(placeOrder({ ...limitOrder, qty: 5, limit_price: 100.01 })).rejects.toThrow(
      "Estimated order value $500.05 (5 shares at $100.01) exceeds the limit of $500 per order (ALPACA_MAX_ORDER_NOTIONAL).",
    );
    expect(transport).not.toHaveBeenCalled();

    await placeOrder({ ...limitOrder, qty: 5, limit_price: 100 });
    expect(methods()).toEqual(["POST"]);
  });

  it("values a market order at the latest trade before submitting it", async () => {
    transport.mockImplementation(mockFetch([latestTrade(60), submitted]));
    const marketOrder = { ...limitOrder, type: "market" as const };

    await expect(placeOrder({ ...marketOrder, qty: 9 })).rejects.toBeInstanceOf(OrderLimitError);
    expect(methods()).toEqual(["GET"]);

    await placeOrder({ ...marketOrder, qty: 8 });
    expect(methods()).toEqual(["GET", "GET", "POST"]);
  });

  it.each([
    [
      "a marketable sell limit at the latest trade, not its lower limit",
      { side: "sell", type: "limit", limit_price: 1 },
    ],
    ["a market sell at the latest trade", { side: "sell", type: "market" }],
    [
      "a buy stop at its stop price when that is above the market",
      { type: "stop", stop_price: 120 },
    ],
  ] as const)("values %s", async (_case, order) => {
    transport.mockImplementation(
      mockFetch([latestTrade(order.type === "stop" ? 10 : 120), submitted]),
    );

    await expect(placeOrder({ ...limitOrder, ...order, qty: 5 })).rejects.toThrow(
      "Estimated order value $600.00 (5 shares at $120)",
    );
    expect(methods()).toEqual(["GET"]);
  });

  it.each([
    [
      "an unknown symbol",
      {
        method: "GET",
        path: "/v2/stocks/TEST/trades/latest",
        status: 404,
        body: { message: "not found" },
      },
    ],
    ["a trade without a price", latestTrade()],
  ])(
    "refuses a market order it cannot value after %s, as a definite rejection",
    async (_case, route) => {
      transport.mockImplementation(mockFetch([route, submitted]));

      const failure = await placeOrder({ ...limitOrder, type: "market", qty: 1 }).catch(
        describeOrderSubmissionFailure,
      );

      expect(failure).toMatchObject({
        status: "submit_rejected",
        error: { status: 422, code: "ORDER_LIMIT" },
      });
      expect(JSON.stringify(failure)).toContain("Could not get a latest trade price for TEST");
      expect(methods()).not.toContain("POST");
    },
  );

  it("reports credentials rejected during the price check as credentials, not a retryable price gap", async () => {
    transport.mockImplementation(
      mockFetch([
        {
          method: "GET",
          path: "/v2/stocks/TEST/trades/latest",
          status: 401,
          body: { message: "unauthorized." },
        },
        submitted,
      ]),
    );

    const failure = await placeOrder({ ...limitOrder, type: "market", qty: 1 }).catch(
      describeOrderSubmissionFailure,
    );

    expect(failure).toMatchObject({ status: "submit_rejected", error: { status: 401 } });
    expect(JSON.stringify(failure)).toContain("Alpaca rejected the configured credentials");
    expect(methods()).not.toContain("POST");
  });
});
