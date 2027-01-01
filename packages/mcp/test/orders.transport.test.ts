import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/server";
import { connectTestTools, ToolTextSchema } from "./mcp-test-client.js";

const orderId = "00000000-0000-4000-8000-000000000001";

const PAPER_HOST = "https://paper-api.alpaca.markets";

beforeEach(() => {
  vi.resetModules();
  vi.stubEnv("ALPACA_API_KEY", "synthetic-only");
  vi.stubEnv("ALPACA_API_SECRET", "synthetic-only");
  vi.stubEnv("ALPACA_PAPER", "");
  vi.stubEnv("ALPACA_LIVE_TRADING_CONFIRM", "");
  vi.stubEnv("ALPACA_MAX_ORDER_QTY", "");
  vi.stubEnv("ALPACA_MAX_ORDER_NOTIONAL", "");
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

// Import after stubbing the environment: core reads its configuration when first loaded.
async function connect(register: "orders" | "portfolio" = "orders") {
  const tools: (server: McpServer) => void =
    register === "orders"
      ? (await import("@/tools/orders.js")).registerOrderTools
      : (await import("@/tools/portfolio.js")).registerPortfolioTools;

  return connectTestTools(tools);
}

async function callTool(
  name: string,
  args: Record<string, string | number>,
  register: "orders" | "portfolio" = "orders",
) {
  const mcp = await connect(register);

  try {
    const tool = mcp.tools.get(name);

    if (!tool) {
      throw new Error(`Missing tool: ${name}`);
    }

    return await tool.handler(args);
  } finally {
    await mcp.close();
  }
}

function callOrder(mcp: Awaited<ReturnType<typeof connect>>, name: string) {
  const tool = mcp.tools.get(name);

  if (!tool) {
    throw new Error(`Missing order tool: ${name}`);
  }

  return tool.handler({ orderId });
}

function requestUrl(input: Parameters<typeof fetch>[0]) {
  return new URL(input instanceof Request ? input.url : input);
}

function offlineBroker() {
  const transport = vi.fn<typeof fetch>().mockRejectedValue(new Error("Unexpected fetch"));
  vi.stubGlobal("fetch", transport);

  return transport;
}

it.each([
  { status: "filled", filledQty: "1", filledQuantity: 1 },
  { status: "canceled", filledQty: "0", filledQuantity: 0 },
])(
  "preserves the broker's $status state after a 204 cancel acknowledgment",
  async ({ status, filledQty, filledQuantity }) => {
    let reads = 0;

    const transport = vi.fn<typeof fetch>().mockImplementation((_url, init) => {
      if (init?.method === "DELETE") {
        return Promise.resolve(new Response(null, { status: 204 }));
      }

      const pending = reads++ === 0;

      return Promise.resolve(
        Response.json({
          id: orderId,
          symbol: "TEST",
          status: pending ? "pending_cancel" : status,
          qty: "1",
          filled_qty: pending ? "0" : filledQty,
        }),
      );
    });

    vi.stubGlobal("fetch", transport);
    const mcp = await connect();

    try {
      expect(JSON.parse(ToolTextSchema.parse(await callOrder(mcp, "cancel_order")))).toMatchObject({
        accountMode: "paper",
        orderId,
        status: "cancel_requested",
      });
      expect(JSON.parse(ToolTextSchema.parse(await callOrder(mcp, "get_order")))).toMatchObject({
        status: "pending_cancel",
        filledQuantity: 0,
      });
      expect(JSON.parse(ToolTextSchema.parse(await callOrder(mcp, "get_order")))).toMatchObject({
        status,
        filledQuantity,
      });
      expect(transport.mock.calls.map(([, init]) => init?.method ?? "GET")).toEqual([
        "DELETE",
        "GET",
        "GET",
      ]);
    } finally {
      await mcp.close();
    }
  },
);

it("keeps a lost cancellation response unconfirmed and private before reading a subsequent fill", async () => {
  const transport = vi.fn<typeof fetch>().mockImplementation((_url, init) => {
    if (init?.method === "DELETE") {
      return Promise.reject(new Error("synthetic-private-broker-detail"));
    }

    return Promise.resolve(
      Response.json({
        id: orderId,
        symbol: "TEST",
        status: "filled",
        qty: "1",
        filled_qty: "1",
      }),
    );
  });

  vi.stubGlobal("fetch", transport);
  const mcp = await connect();

  try {
    const result = await callOrder(mcp, "cancel_order");
    expect(result.isError).toBe(true);
    expect(JSON.parse(ToolTextSchema.parse(result))).toMatchObject({
      status: "cancel_request_unconfirmed",
    });
    expect(JSON.stringify(result)).not.toContain("synthetic-private-broker-detail");
    expect(JSON.parse(ToolTextSchema.parse(await callOrder(mcp, "get_order")))).toMatchObject({
      status: "filled",
    });
    expect(transport.mock.calls.map(([, init]) => init?.method ?? "GET")).toEqual([
      "DELETE",
      "GET",
    ]);
  } finally {
    await mcp.close();
  }
});

describe("order validation before the broker", () => {
  const order = { symbol: "TEST", side: "buy", quantity: 1 };

  it.each([
    [{ type: "limit" }, "A limit price is required for limit and stop_limit orders"],
    [{ type: "stop" }, "A stop price is required for stop and stop_limit orders"],
    [
      { type: "market", limitPrice: 150 },
      "A limit price is only allowed for limit and stop_limit orders",
    ],
    [
      { type: "limit", limitPrice: 150, stopPrice: 140 },
      "A stop price is only allowed for stop and stop_limit orders",
    ],
  ])("rejects %j with its reason without contacting the broker", async (prices, reason) => {
    const transport = offlineBroker();

    const result = await callTool("place_order", { ...order, ...prices });

    expect(result.isError).toBe(true);
    expect(JSON.parse(ToolTextSchema.parse(result))).toMatchObject({
      accountMode: "paper",
      status: "submit_rejected",
      error: { code: "VALIDATION_ERROR", message: `Invalid order parameters: ${reason}` },
    });
    expect(transport).not.toHaveBeenCalled();
  });

  it("requires an explicit type, so a forgotten type is never sent as a market order", async () => {
    const transport = offlineBroker();

    const result = await callTool("place_order", { ...order, limitPrice: 150 });

    expect(result.isError).toBe(true);
    expect(ToolTextSchema.parse(result)).toContain("type");
    expect(transport).not.toHaveBeenCalled();
  });

  it.each([".", "..", "", "synthetic-order", "../account"])(
    "rejects order ID %j before it can address another broker endpoint",
    async (invalid) => {
      const transport = offlineBroker();

      const results = await Promise.all(
        ["get_order", "cancel_order"].map((name) => callTool(name, { orderId: invalid })),
      );

      expect(results.map((result) => result.isError)).toEqual([true, true]);
      expect(transport).not.toHaveBeenCalled();
    },
  );
});

describe("account mode", () => {
  it.each([
    [{}, PAPER_HOST, "paper"],
    [{ ALPACA_PAPER: "false" }, PAPER_HOST, "paper"],
    [{ ALPACA_LIVE_TRADING_CONFIRM: "yes" }, PAPER_HOST, "paper"],
    [{ ALPACA_PAPER: "false", ALPACA_LIVE_TRADING_CONFIRM: "no" }, PAPER_HOST, "paper"],
    [
      { ALPACA_PAPER: "false", ALPACA_LIVE_TRADING_CONFIRM: "yes" },
      "https://api.alpaca.markets",
      "live",
    ],
  ])("with %j reads from %s and labels results %s", async (env, host, accountMode) => {
    vi.spyOn(console, "error").mockImplementation(() => {});

    for (const [name, value] of Object.entries(env)) {
      vi.stubEnv(name, value);
    }

    const transport = vi
      .fn<typeof fetch>()
      .mockResolvedValue(Response.json({ id: orderId, symbol: "TEST", status: "new", qty: "1" }));

    vi.stubGlobal("fetch", transport);

    const result = await callTool("get_order", { orderId });
    const [input] = transport.mock.calls[0] ?? [""];

    expect(JSON.parse(ToolTextSchema.parse(result))).toMatchObject({ accountMode, id: orderId });
    expect(requestUrl(input).origin).toBe(host);
  });

  it("labels account and position results with the account mode", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn<typeof fetch>().mockImplementation((input) =>
        Promise.resolve(
          Response.json(
            requestUrl(input).pathname === "/v2/account"
              ? {
                  id: "synthetic-account",
                  status: "ACTIVE",
                  equity: "1",
                  cash: "1",
                  buying_power: "1",
                }
              : [],
          ),
        ),
      ),
    );

    const results = await Promise.all(
      ["get_account", "get_portfolio", "get_positions"].map((name) =>
        callTool(name, {}, "portfolio"),
      ),
    );

    for (const result of results) {
      expect(
        z.object({ accountMode: z.string() }).parse(JSON.parse(ToolTextSchema.parse(result))),
      ).toEqual({ accountMode: "paper" });
    }
  });
});

describe("per-order limits", () => {
  it("refuses an order above the configured share limit without contacting the broker", async () => {
    vi.stubEnv("ALPACA_MAX_ORDER_QTY", "5");
    const transport = offlineBroker();

    const result = await callTool("place_order", {
      symbol: "TEST",
      side: "buy",
      quantity: 6,
      type: "limit",
      limitPrice: 1,
    });

    expect(result.isError).toBe(true);
    expect(JSON.parse(ToolTextSchema.parse(result))).toMatchObject({
      status: "submit_rejected",
      error: {
        code: "ORDER_LIMIT",
        message: "Quantity 6 exceeds the limit of 5 shares per order (ALPACA_MAX_ORDER_QTY).",
      },
    });
    expect(transport).not.toHaveBeenCalled();
  });

  it("values a market order at the latest trade and refuses it above the notional limit", async () => {
    vi.stubEnv("ALPACA_MAX_ORDER_NOTIONAL", "100");

    const transport = vi
      .fn<typeof fetch>()
      .mockImplementation((input) =>
        requestUrl(input).pathname === "/v2/stocks/TEST/trades/latest"
          ? Promise.resolve(
              Response.json({ symbol: "TEST", trade: { p: 50, s: 1, t: "2026-01-05T15:00:00Z" } }),
            )
          : Promise.reject(new Error("Unexpected fetch")),
      );

    vi.stubGlobal("fetch", transport);

    const result = await callTool("place_order", {
      symbol: "TEST",
      side: "buy",
      quantity: 3,
      type: "market",
    });

    expect(result.isError).toBe(true);
    expect(JSON.parse(ToolTextSchema.parse(result))).toMatchObject({
      status: "submit_rejected",
      error: { code: "ORDER_LIMIT" },
    });
    expect(ToolTextSchema.parse(result)).toContain(
      "Estimated order value $150.00 (3 shares at $50)",
    );
    expect(transport.mock.calls.map(([, init]) => init?.method ?? "GET")).toEqual(["GET"]);
  });
});

it("points a duplicate client order ID at the existing order instead of inviting a new one", async () => {
  vi.stubGlobal(
    "fetch",
    vi
      .fn<typeof fetch>()
      .mockResolvedValue(
        Response.json({ message: "client_order_id must be unique" }, { status: 422 }),
      ),
  );

  const result = await callTool("place_order", {
    symbol: "TEST",
    side: "buy",
    quantity: 1,
    type: "limit",
    limitPrice: 1,
    clientOrderId: "retry-1",
  });

  const { message } = z
    .object({ message: z.string() })
    .parse(JSON.parse(ToolTextSchema.parse(result)));

  expect(result.isError).toBe(true);
  expect(message).toContain("already exists");
  expect(message).toContain("get_order_by_client_id");
  expect(message).not.toContain("Correct the request");
});
