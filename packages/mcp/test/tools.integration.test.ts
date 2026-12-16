import { z } from "zod";
import { BarSchema, TimeoutError, ValidationError } from "@trading/core";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { connectTestTools, ToolTextSchema } from "@test/mcp-test-client.js";
import type { ToolDependencies } from "@/tools/index.js";
import { registerAllTools } from "@/tools/index.js";

const orderId = "00000000-0000-4000-8000-000000000001";

const dependencies = {
  alpaca: {
    getAccountMode: vi.fn<ToolDependencies["alpaca"]["getAccountMode"]>().mockReturnValue("paper"),
    getQuote: vi.fn<ToolDependencies["alpaca"]["getQuote"]>().mockResolvedValue({
      symbol: "AAPL",
      price: 175.5,
      open: 174.0,
      high: 176.2,
      low: 173.8,
      close: 175.5,
      volume: 50000000,
      change: 1.5,
      changePercent: 0.86,
      timestamp: "2024-01-15T16:00:00.000Z",
      source: "alpaca",
      kind: "daily_bar",
      retrievedAt: "2024-01-15T16:01:00.000Z",
    }),
    getBars: vi.fn<ToolDependencies["alpaca"]["getBars"]>().mockResolvedValue([
      {
        t: "2024-01-15",
        o: 174.0,
        h: 176.2,
        l: 173.8,
        c: 175.5,
        v: 50000000,
      },
    ]),
    getMarketClock: vi.fn<ToolDependencies["alpaca"]["getMarketClock"]>().mockResolvedValue({
      isOpen: true,
      nextOpen: "2024-01-16T09:30:00-05:00",
      nextClose: "2024-01-15T16:00:00-05:00",
    }),
    getAccount: vi.fn<ToolDependencies["alpaca"]["getAccount"]>().mockResolvedValue({
      id: "account-123",
      status: "ACTIVE",
      equity: "100000.00",
      cash: "50000.00",
      buying_power: "100000.00",
    }),
    getPositions: vi.fn<ToolDependencies["alpaca"]["getPositions"]>().mockResolvedValue([
      {
        symbol: "AAPL",
        quantity: 100,
        avgCost: 150.0,
        currentPrice: 175.5,
        marketValue: 17550,
        unrealizedPL: 2550,
        unrealizedPLPercent: 17.0,
      },
    ]),
    getPortfolio: vi.fn<ToolDependencies["alpaca"]["getPortfolio"]>().mockResolvedValue({
      equity: 100000,
      cash: 50000,
      buyingPower: 100000,
      dayChange: 500,
      dayChangePercent: 0.5,
      positions: [],
    }),
    placeOrder: vi.fn<ToolDependencies["alpaca"]["placeOrder"]>().mockResolvedValue({
      id: "order-123",
      symbol: "AAPL",
      side: "buy",
      type: "limit",
      quantity: 10,
      filledQuantity: 0,
      limitPrice: 175.0,
      status: "open",
      timeInForce: "day",
      createdAt: "2024-01-15T10:00:00Z",
    }),
    getOrder: vi.fn<ToolDependencies["alpaca"]["getOrder"]>().mockResolvedValue({
      id: "order-123",
      symbol: "AAPL",
      side: "buy",
      type: "limit",
      quantity: 10,
      filledQuantity: 0,
      limitPrice: 175.0,
      status: "open",
      timeInForce: "day",
      createdAt: "2024-01-15T10:00:00Z",
    }),
    getOrderByClientOrderId: vi
      .fn<ToolDependencies["alpaca"]["getOrderByClientOrderId"]>()
      .mockResolvedValue({
        id: "order-123",
        clientOrderId: "client-123",
        symbol: "AAPL",
        side: "buy",
        type: "limit",
        quantity: 10,
        filledQuantity: 10,
        limitPrice: 175.0,
        status: "filled",
        timeInForce: "day",
        createdAt: "2024-01-15T10:00:00Z",
      }),
    getOrders: vi.fn<ToolDependencies["alpaca"]["getOrders"]>().mockResolvedValue([]),
    cancelOrder: vi.fn<ToolDependencies["alpaca"]["cancelOrder"]>().mockResolvedValue(),
  },
  polygon: {
    isConfigured: vi.fn<ToolDependencies["polygon"]["isConfigured"]>().mockReturnValue(false),
    getGainersLosers: vi
      .fn<ToolDependencies["polygon"]["getGainersLosers"]>()
      .mockResolvedValue([]),
  },
  finviz: {
    getOversold: vi.fn<ToolDependencies["finviz"]["getOversold"]>().mockResolvedValue([]),
    getOverbought: vi.fn<ToolDependencies["finviz"]["getOverbought"]>().mockResolvedValue([]),
    getUnusualVolume: vi.fn<ToolDependencies["finviz"]["getUnusualVolume"]>().mockResolvedValue([]),
    getNewHighs: vi.fn<ToolDependencies["finviz"]["getNewHighs"]>().mockResolvedValue([]),
    getNewLows: vi.fn<ToolDependencies["finviz"]["getNewLows"]>().mockResolvedValue([]),
    getMostVolatile: vi.fn<ToolDependencies["finviz"]["getMostVolatile"]>().mockResolvedValue([]),
    getGainers: vi.fn<ToolDependencies["finviz"]["getGainers"]>().mockResolvedValue([]),
    getLosers: vi.fn<ToolDependencies["finviz"]["getLosers"]>().mockResolvedValue([]),
  },
  yahoo: {
    getTrending: vi.fn<ToolDependencies["yahoo"]["getTrending"]>().mockResolvedValue([]),
    search: vi.fn<ToolDependencies["yahoo"]["search"]>().mockResolvedValue({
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
    }),
    getOptions: vi
      .fn<ToolDependencies["yahoo"]["getOptions"]>()
      .mockResolvedValue({ expirationDates: [], calls: [], puts: [] }),
    getOptionsForExpiration: vi
      .fn<ToolDependencies["yahoo"]["getOptionsForExpiration"]>()
      .mockRejectedValue(new Error("No expiration fixture configured")),
  },
} satisfies ToolDependencies;

describe("MCP Tools Integration", () => {
  let harness: Awaited<ReturnType<typeof connectTestTools>>;
  let registeredTools: Awaited<ReturnType<typeof connectTestTools>>["tools"];

  beforeEach(async () => {
    vi.clearAllMocks();
    harness = await connectTestTools((server) => registerAllTools(server, dependencies));
    registeredTools = harness.tools;
  });

  afterEach(async () => {
    await harness.close();
  });

  describe("Tool Registration", () => {
    it("should register all expected tools", () => {
      const expectedTools = [
        "get_quote",
        "get_bars",
        "get_market_status",
        "get_account",
        "get_portfolio",
        "get_positions",
        "place_order",
        "get_order",
        "get_order_by_client_id",
        "list_orders",
        "cancel_order",
      ];

      for (const tool of expectedTools) {
        expect(registeredTools.has(tool)).toBe(true);
      }
    });
  });

  it.each([
    ["get_quote", { symbol: "AAPL" }, dependencies.alpaca.getQuote],
    ["get_account", {}, dependencies.alpaca.getAccount],
    ["get_order", { orderId }, dependencies.alpaca.getOrder],
  ] as const)("sanitizes provider failures for %s over MCP", async (name, args, operation) => {
    operation.mockRejectedValueOnce(new Error("private broker credential"));
    const result = await registeredTools.get(name)!.handler(args);
    expect(result.isError).toBe(true);
    expect(ToolTextSchema.parse(result)).toBe("Error: Internal server error");
  });

  describe("Market Tools", () => {
    it("get_quote should return quote data", async () => {
      const tool = registeredTools.get("get_quote");
      const result = await tool!.handler({ symbol: "AAPL" });

      const content = ToolTextSchema.parse(result);
      const quote = z.object({ symbol: z.string(), price: z.number() }).parse(JSON.parse(content));
      expect(quote.symbol).toBe("AAPL");
      expect(quote.price).toBe(175.5);
    });

    it("get_bars should return historical data", async () => {
      const tool = registeredTools.get("get_bars");

      const result = await tool!.handler({
        symbol: "AAPL",
        timeframe: "1Day",
        limit: 10,
      });

      const content = ToolTextSchema.parse(result);
      const bars = z.array(BarSchema).parse(JSON.parse(content));
      expect(bars).toHaveLength(1);
      expect(bars[0]?.c).toBe(175.5);
    });

    it("get_market_status should return market clock", async () => {
      const tool = registeredTools.get("get_market_status");
      const result = await tool!.handler({});

      const content = ToolTextSchema.parse(result);
      const status = z.object({ isOpen: z.boolean() }).parse(JSON.parse(content));
      expect(status.isOpen).toBe(true);
    });
  });

  describe("Portfolio Tools", () => {
    it("get_account should return account info", async () => {
      const tool = registeredTools.get("get_account");
      const result = await tool!.handler({});

      const content = ToolTextSchema.parse(result);
      const account = z.object({ equity: z.string(), cash: z.string() }).parse(JSON.parse(content));
      expect(account.equity).toBe("100000.00");
      expect(account.cash).toBe("50000.00");
    });

    it("get_positions should return positions", async () => {
      const tool = registeredTools.get("get_positions");
      const result = await tool!.handler({});

      const content = ToolTextSchema.parse(result);

      const payload = z
        .object({
          accountMode: z.literal("paper"),
          positions: z.array(z.object({ symbol: z.string(), quantity: z.number() })),
        })
        .parse(JSON.parse(content));

      expect(payload.positions).toEqual([{ symbol: "AAPL", quantity: 100 }]);
    });
  });

  describe("Order Tools", () => {
    it("place_order refuses a request without a type instead of defaulting to market", async () => {
      const result = await registeredTools.get("place_order")!.handler({
        symbol: "AAPL",
        side: "buy",
        quantity: 10,
        limitPrice: 150,
      });

      expect(result.isError).toBe(true);
      expect(dependencies.alpaca.placeOrder).not.toHaveBeenCalled();
    });

    it("labels order results with the account mode they came from", async () => {
      dependencies.alpaca.getAccountMode.mockReturnValueOnce("live");

      const result = await registeredTools.get("place_order")!.handler({
        symbol: "AAPL",
        side: "buy",
        quantity: 10,
        type: "limit",
        limitPrice: 175,
      });

      expect(JSON.parse(ToolTextSchema.parse(result))).toMatchObject({
        accountMode: "live",
        id: "order-123",
      });
    });

    it("place_order sends the caller's client order ID, or a generated one", async () => {
      const tool = registeredTools.get("place_order")!;
      const order = { symbol: "AAPL", side: "buy", quantity: 10, type: "market" };

      await tool.handler({ ...order, clientOrderId: "client-123" });
      await tool.handler(order);

      const sent = dependencies.alpaca.placeOrder.mock.calls.map(([req]) => req.client_order_id);
      expect(sent[0]).toBe("client-123");
      expect(z.uuid().parse(sent[1])).not.toBe(sent[0]);
    });

    it.each([new Error("synthetic-private-reset"), new TimeoutError(100)])(
      "reports an unconfirmed submission with its client order ID when %s, without retrying",
      async (reason) => {
        dependencies.alpaca.placeOrder.mockRejectedValueOnce(reason);

        const result = await registeredTools.get("place_order")!.handler({
          symbol: "AAPL",
          side: "buy",
          quantity: 10,
          type: "market",
          clientOrderId: "client-123",
        });

        expect(result.isError).toBe(true);
        const text = ToolTextSchema.parse(result);
        expect(JSON.parse(text)).toMatchObject({
          clientOrderId: "client-123",
          status: "submit_unconfirmed",
        });
        expect(text).toContain("get_order_by_client_id");
        expect(text).not.toContain("synthetic-private-reset");
        expect(dependencies.alpaca.placeOrder).toHaveBeenCalledOnce();
        expect(dependencies.alpaca.getOrderByClientOrderId).not.toHaveBeenCalled();
      },
    );

    it("reports a definite rejection with its reason and the generated client order ID", async () => {
      dependencies.alpaca.placeOrder.mockRejectedValueOnce(
        new ValidationError("Invalid order parameters"),
      );

      const result = await registeredTools.get("place_order")!.handler({
        symbol: "AAPL",
        side: "buy",
        quantity: 10,
        type: "market",
      });

      expect(result.isError).toBe(true);

      const payload = z
        .object({
          clientOrderId: z.uuid(),
          status: z.literal("submit_rejected"),
          error: z.object({ message: z.literal("Invalid order parameters") }),
        })
        .parse(JSON.parse(ToolTextSchema.parse(result)));

      expect(dependencies.alpaca.placeOrder.mock.calls[0]?.[0].client_order_id).toBe(
        payload.clientOrderId,
      );
    });

    it("rejects a malformed client order ID before submitting", async () => {
      const result = await registeredTools.get("place_order")!.handler({
        symbol: "AAPL",
        side: "buy",
        quantity: 10,
        type: "market",
        clientOrderId: "has space",
      });

      expect(result.isError).toBe(true);
      expect(dependencies.alpaca.placeOrder).not.toHaveBeenCalled();
    });

    it("get_order_by_client_id reconciles a submission without placing an order", async () => {
      const result = await registeredTools.get("get_order_by_client_id")!.handler({
        clientOrderId: "client-123",
      });

      expect(JSON.parse(ToolTextSchema.parse(result))).toMatchObject({
        clientOrderId: "client-123",
        status: "filled",
      });
      expect(dependencies.alpaca.getOrderByClientOrderId).toHaveBeenCalledExactlyOnceWith(
        "client-123",
      );
      expect(dependencies.alpaca.placeOrder).not.toHaveBeenCalled();
    });

    it("reports a timed-out cancel request as unconfirmed", async () => {
      dependencies.alpaca.cancelOrder.mockRejectedValueOnce(new TimeoutError(100));
      const result = await registeredTools.get("cancel_order")!.handler({ orderId });
      expect(result.isError).toBe(true);
      expect(JSON.parse(ToolTextSchema.parse(result))).toMatchObject({
        orderId,
        status: "cancel_request_unconfirmed",
        error: { code: "TIMEOUT", message: "Request timed out" },
      });
      expect(dependencies.alpaca.cancelOrder).toHaveBeenCalledExactlyOnceWith(orderId);
      expect(dependencies.alpaca.getOrder).not.toHaveBeenCalled();
      expect(dependencies.alpaca.placeOrder).not.toHaveBeenCalled();
    });
  });
});
