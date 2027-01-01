import { z } from "zod";
import { config } from "../config.js";
import type { Bar } from "../schemas/index.js";
import type { Quote, Position, Portfolio, Order, MarketStatus } from "../types/index.js";
import {
  AppError,
  NotFoundError,
  OrderLimitError,
  ProviderError,
  ValidationError,
  toPublicError,
  type PublicError,
} from "./errors.js";
import { Alpaca, TimeFrame, TimeFrameUnit, errors, timeFrame } from "@alpacahq/alpaca-trade-api";
import { parseQuote, quoteChange } from "./quote.js";

type BrokerOrder = Awaited<ReturnType<Alpaca["trading"]["orders"]["submit"]>>;

type TimeFrameString = ReturnType<typeof timeFrame>;

class MissingAlpacaCredentialsError extends ProviderError {
  constructor() {
    super({
      provider: "alpaca",
      operation: "authenticate",
      message: "Set ALPACA_API_KEY and ALPACA_API_SECRET, then restart the server.",
    });
  }
}

let alpacaClient: Alpaca | null = null;

function getAlpaca(): Alpaca {
  if (alpacaClient) {
    return alpacaClient;
  }

  const { apiKey, apiSecret, paper } = config.alpaca;
  // The SDK requires keys at construction. Keep the module usable for keyless tools,
  // and block Alpaca HTTP requests before the placeholder credentials can be sent.
  alpacaClient = new Alpaca({
    keyId: apiKey || "unconfigured",
    secret: apiSecret || "unconfigured",
    paper,
    middleware:
      apiKey && apiSecret
        ? undefined
        : [
            {
              pre() {
                throw new MissingAlpacaCredentialsError();
              },
            },
          ],
  });

  return alpacaClient;
}

export type AccountMode = "paper" | "live";

/** The Alpaca account that broker calls reach. "live" requires both opt-ins described in config. */
export function getAccountMode(): AccountMode {
  return config.alpaca.paper ? "paper" : "live";
}

type AccountSummary = {
  id: string;
  status: string;
  equity: string;
  cash: string;
  buying_power: string;
};

const BrokerAmountSchema = z.string().regex(z.regexes.number).transform(Number).pipe(z.number());

function parseBrokerAmount(value: string): number {
  const parsed = BrokerAmountSchema.safeParse(value);

  if (!parsed.success) {
    throw new ProviderError({
      provider: "alpaca",
      operation: "normalize",
      message: "Invalid numeric value in Alpaca response",
      cause: parsed.error,
    });
  }

  return parsed.data;
}

export async function getAccount(): Promise<AccountSummary> {
  const raw = await getAlpaca().trading.account.getAccount();

  return {
    id: raw.id ?? "",
    status: raw.status ?? "",
    equity: raw.equity ?? "0",
    cash: raw.cash ?? "0",
    buying_power: raw.buyingPower ?? "0",
  };
}

export async function getPositions(): Promise<Position[]> {
  const positions = await getAlpaca().trading.positions.getAllOpenPositions();

  return positions.map((p) => ({
    symbol: p.symbol,
    quantity: parseBrokerAmount(p.qty ?? "0"),
    avgCost: parseBrokerAmount(p.avgEntryPrice ?? "0"),
    currentPrice: parseBrokerAmount(p.currentPrice ?? "0"),
    marketValue: parseBrokerAmount(p.marketValue ?? "0"),
    unrealizedPL: parseBrokerAmount(p.unrealizedPl ?? "0"),
    unrealizedPLPercent: parseBrokerAmount(p.unrealizedPlpc ?? "0") * 100,
  }));
}

// Null means unavailable, never a flat day. Equity includes deposits and withdrawals made since that close.
function equityChange(
  equity: string | undefined,
  lastEquity: string | undefined,
): Pick<Portfolio, "dayChange" | "dayChangePercent"> {
  if (equity === undefined || lastEquity === undefined) {
    return { dayChange: null, dayChangePercent: null };
  }

  const previous = parseBrokerAmount(lastEquity);
  const dayChange = parseBrokerAmount(equity) - previous;

  return { dayChange, dayChangePercent: previous > 0 ? (dayChange / previous) * 100 : null };
}

export async function getPortfolio(): Promise<Portfolio> {
  const [account, positions] = await Promise.all([
    getAlpaca().trading.account.getAccount(),
    getPositions(),
  ]);

  return {
    equity: parseBrokerAmount(account.equity ?? "0"),
    cash: parseBrokerAmount(account.cash ?? "0"),
    buyingPower: parseBrokerAmount(account.buyingPower ?? "0"),
    ...equityChange(account.equity, account.lastEquity),
    positions,
  };
}

export async function getQuote(symbol: string): Promise<Quote> {
  const bars = await getBars(symbol, TimeFrame.Day, 2);
  const prevBar = bars.at(-2);
  const lastBar = bars.at(-1);

  if (!lastBar) {
    throw new NotFoundError("No Alpaca bars available for symbol");
  }

  const price = lastBar.c;
  const prevClose = prevBar?.c;

  return parseQuote(
    {
      symbol,
      price,
      open: lastBar.o,
      high: lastBar.h,
      low: lastBar.l,
      // Align with Yahoo snapshots: `close` is previous close.
      close: prevClose,
      volume: lastBar.v,
      ...quoteChange(price, prevClose),
      timestamp: lastBar.t,
      source: "alpaca",
      kind: "daily_bar",
      retrievedAt: new Date().toISOString(),
    },
    symbol,
  );
}

export async function getBars(symbol: string, timeframe = "1Day", limit = 100): Promise<Bar[]> {
  const count = z.number().int().min(1).max(10000).safeParse(limit);

  if (!count.success) {
    throw new ValidationError(
      "Bar limit must be an integer between 1 and 10000",
      count.error.issues,
    );
  }

  const bars = await getAlpaca().marketData.getStockBarsFor(
    symbol,
    {
      timeframe: parseTimeframe(timeframe),
      // The API defaults to today's start and ascending order. Select recent history instead.
      start: new Date(0),
      sort: "desc",
      limit: count.data,
      // The API defaults to raw prices, which turn a stock split into a price crash or spike.
      adjustment: "split",
    },
    // The request limit is a page size; the SDK otherwise collects every available page.
    { maxPerSymbol: count.data },
  );

  return bars
    .toSorted((a, b) => new Date(a.timestamp).getTime() - new Date(b.timestamp).getTime())
    .map((b) => ({
      t: new Date(b.timestamp).toISOString(),
      o: b.open,
      h: b.high,
      l: b.low,
      c: b.close,
      v: b.volume,
    }));
}

// Validate the public string input through the SDK's own timeframe constructor.
export function parseTimeframe(value: string): TimeFrameString {
  const match = /^(\d+)(Min|Hour|Day|Week|Month)$/.exec(value);

  if (!match) {
    throw new ValidationError("Invalid Alpaca timeframe");
  }

  const amount = Number(match[1]);
  const unit = z.enum(TimeFrameUnit).parse(match[2]);

  try {
    return timeFrame(amount, unit);
  } catch {
    throw new ValidationError("Invalid Alpaca timeframe");
  }
}

// Alpaca accepts up to 128 characters; a conservative charset keeps IDs safe to echo and log.
export const ClientOrderIdSchema = z
  .string()
  .min(1)
  .max(128)
  .regex(/^[A-Za-z0-9._:-]+$/, "Invalid client order ID");

export const AlpacaOrderRequestSchema = z
  .object({
    symbol: z
      .string()
      .min(1)
      .max(10)
      .regex(/^[A-Z0-9.]+$/i, "Invalid symbol format"),
    qty: z.number().finite().positive(),
    side: z.enum(["buy", "sell"]),
    type: z.enum(["market", "limit", "stop", "stop_limit"]),
    time_in_force: z.enum(["day", "gtc", "ioc", "fok"]),
    limit_price: z.number().finite().positive().optional(),
    stop_price: z.number().finite().positive().optional(),
    client_order_id: ClientOrderIdSchema.optional(),
  })
  .superRefine((val, ctx) => {
    // A price the type does not use is a contradiction, not a hint: reject it rather than forward it.
    const usesLimitPrice = val.type === "limit" || val.type === "stop_limit";
    const usesStopPrice = val.type === "stop" || val.type === "stop_limit";

    if (usesLimitPrice !== (val.limit_price !== undefined)) {
      ctx.addIssue({
        code: "custom",
        path: ["limit_price"],
        message: usesLimitPrice
          ? "A limit price is required for limit and stop_limit orders"
          : "A limit price is only allowed for limit and stop_limit orders",
      });
    }

    if (usesStopPrice !== (val.stop_price !== undefined)) {
      ctx.addIssue({
        code: "custom",
        path: ["stop_price"],
        message: usesStopPrice
          ? "A stop price is required for stop and stop_limit orders"
          : "A stop price is only allowed for stop and stop_limit orders",
      });
    }
  });

type OrderRequest = z.infer<typeof AlpacaOrderRequestSchema>;

// Custom refinements name their field; built-in Zod messages need its path.
function describeIssues(issues: z.ZodIssue[]): string {
  return issues
    .map((issue) =>
      issue.code === "custom" ? issue.message : `${issue.path.join(".")}: ${issue.message}`,
    )
    .join("; ");
}

async function latestTradePrice(symbol: string): Promise<number> {
  const unavailable = `Could not get a latest trade price for ${symbol} to check the order value limit, so the order was not submitted. Retry, or use a buy limit order: its limit price bounds its value.`;

  let price: number | undefined;

  try {
    price = await getAlpaca().marketData.getLatestPrice(symbol);
  } catch (error) {
    // Missing or rejected credentials are not a pricing problem, and retrying cannot fix them.
    if (error instanceof MissingAlpacaCredentialsError || error instanceof errors.AuthError) {
      throw error;
    }

    throw new OrderLimitError(unavailable, { cause: error });
  }

  if (price === undefined || !(price > 0)) {
    throw new OrderLimitError(unavailable);
  }

  return price;
}

// The highest per-share price this order can plausibly execute at.
async function valuationPrice(order: OrderRequest): Promise<number> {
  // A buy limit or stop-limit never fills above its limit price, so the limit bounds its value exactly.
  if (order.side === "buy" && order.limit_price !== undefined) {
    return order.limit_price;
  }

  // Market and stop orders have no price ceiling, and a sell limit can fill above its limit,
  // so estimate from the latest trade, never below a price the order itself names.
  const latest = await latestTradePrice(order.symbol);

  return Math.max(latest, order.limit_price ?? 0, order.stop_price ?? 0);
}

// Enforced here rather than in a tool, so every caller that submits orders shares the same caps.
async function enforceOrderLimits(order: OrderRequest): Promise<void> {
  const { maxQuantity, maxNotional } = config.alpaca.orderLimits;

  if (order.qty > maxQuantity) {
    throw new OrderLimitError(
      `Quantity ${order.qty} exceeds the limit of ${maxQuantity} shares per order (ALPACA_MAX_ORDER_QTY).`,
    );
  }

  const price = await valuationPrice(order);
  const value = order.qty * price;

  if (value > maxNotional) {
    throw new OrderLimitError(
      `Estimated order value $${value.toFixed(2)} (${order.qty} shares at $${price}) exceeds the limit of $${maxNotional} per order (ALPACA_MAX_ORDER_NOTIONAL).`,
    );
  }
}

export async function placeOrder(params: z.input<typeof AlpacaOrderRequestSchema>): Promise<Order> {
  const parsed = AlpacaOrderRequestSchema.safeParse(params);

  if (!parsed.success) {
    throw new ValidationError(
      `Invalid order parameters: ${describeIssues(parsed.error.issues)}`,
      parsed.error.issues,
    );
  }

  await enforceOrderLimits(parsed.data);

  // Always send an ID so an ambiguous failure can be reconciled; the SDK's submitAndWait does the same.
  const clientOrderId = parsed.data.client_order_id ?? crypto.randomUUID();

  // Use generic submit for all order types.
  const raw = await getAlpaca().trading.orders.submit({
    clientOrderId,
    symbol: parsed.data.symbol,
    qty: String(parsed.data.qty),
    side: parsed.data.side,
    type: parsed.data.type,
    timeInForce: parsed.data.time_in_force,
    limitPrice: parsed.data.limit_price !== undefined ? String(parsed.data.limit_price) : undefined,
    stopPrice: parsed.data.stop_price !== undefined ? String(parsed.data.stop_price) : undefined,
  });

  return mapOrder(raw, { ...parsed.data, client_order_id: clientOrderId });
}

export type OrderSubmissionFailure = {
  // Rejected: the broker (or local validation) refused it. Unconfirmed: the order may exist.
  status: "submit_rejected" | "submit_unconfirmed";
  error: PublicError;
};

const BROKER_MESSAGE_LIMIT = 300;

// Thrown JavaScript values are untrusted; only definite refusals expose a reason.
// oxlint-disable-next-line anti-slop/no-unknown-parameters
export function describeOrderSubmissionFailure(error: unknown): OrderSubmissionFailure {
  if (
    error instanceof ValidationError ||
    error instanceof OrderLimitError ||
    error instanceof MissingAlpacaCredentialsError
  ) {
    return { status: "submit_rejected", error: toPublicError(error) };
  }

  // A 4xx response means Alpaca processed and refused the request; no order was created.
  if (error instanceof errors.ApiError && error.status >= 400 && error.status < 500) {
    return {
      status: "submit_rejected",
      error: toPublicError(
        new AppError({
          status: error.status,
          code: "ORDER_REJECTED",
          message:
            error instanceof errors.AuthError
              ? toPublicError(error).message
              : error.message.slice(0, BROKER_MESSAGE_LIMIT),
          expose: true,
        }),
      ),
    };
  }

  return { status: "submit_unconfirmed", error: toPublicError(error) };
}

// The SDK owns deserialization. Preserve broker status strings, including future states.
// Pick removes the SDK's unrelated extension index signature from this pure mapper's input.
type BrokerOrderFields = Pick<
  BrokerOrder,
  | "id"
  | "clientOrderId"
  | "symbol"
  | "side"
  | "type"
  | "orderType"
  | "qty"
  | "filledQty"
  | "limitPrice"
  | "stopPrice"
  | "timeInForce"
  | "createdAt"
  | "filledAt"
> & { status?: string };

export function mapOrder(raw: BrokerOrderFields, fallback?: OrderRequest): Order {
  return {
    id: raw.id ?? "",
    clientOrderId: raw.clientOrderId ?? fallback?.client_order_id,
    symbol: raw.symbol ?? fallback?.symbol ?? "",
    side: raw.side ?? fallback?.side ?? "buy",
    type: raw.type ?? raw.orderType ?? fallback?.type ?? "market",
    quantity:
      raw.qty === undefined || raw.qty === null ? (fallback?.qty ?? 0) : parseBrokerAmount(raw.qty),
    filledQuantity: parseBrokerAmount(raw.filledQty ?? "0"),
    limitPrice:
      raw.limitPrice === undefined || raw.limitPrice === null
        ? undefined
        : parseBrokerAmount(raw.limitPrice),
    stopPrice:
      raw.stopPrice === undefined || raw.stopPrice === null
        ? undefined
        : parseBrokerAmount(raw.stopPrice),
    status: raw.status ?? "new",
    timeInForce: raw.timeInForce ?? fallback?.time_in_force ?? "day",
    createdAt: (raw.createdAt ?? new Date()).toISOString(),
    filledAt: raw.filledAt?.toISOString(),
  };
}

// Alpaca order IDs are UUIDs. Anything else is refused before it reaches a URL: the SDK interpolates
// the ID into /v2/orders/{id}, and "." would normalize to /v2/orders/ (".." to /v2/).
export const OrderIdSchema = z.uuid();

function parseOrderId(orderId: string): string {
  const parsed = OrderIdSchema.safeParse(orderId);

  if (!parsed.success) {
    throw new ValidationError("Invalid order ID: expected a UUID", parsed.error.issues);
  }

  return parsed.data;
}

export async function getOrder(orderId: string): Promise<Order> {
  const id = parseOrderId(orderId);

  try {
    return mapOrder(await getAlpaca().trading.orders.getOrderByOrderID({ orderId: id }));
  } catch (error) {
    if (error instanceof errors.ApiError && error.status === 404) {
      throw new NotFoundError("No order found for this order ID");
    }

    throw error;
  }
}

/** Reconcile a submission by the client order ID sent with it. */
export async function getOrderByClientOrderId(clientOrderId: string): Promise<Order> {
  const parsed = ClientOrderIdSchema.safeParse(clientOrderId);

  if (!parsed.success) {
    throw new ValidationError("Invalid client order ID", parsed.error.issues);
  }

  try {
    return mapOrder(
      await getAlpaca().trading.orders.getOrderByClientOrderId({ clientOrderId: parsed.data }),
    );
  } catch (error) {
    if (error instanceof errors.ApiError && error.status === 404) {
      throw new NotFoundError("No order found for this client order ID");
    }

    throw error;
  }
}

/** Request cancellation. Resolution acknowledges acceptance, not a terminal order state. */
export async function cancelOrder(orderId: string): Promise<void> {
  await getAlpaca().trading.orders.deleteOrderByOrderID({ orderId: parseOrderId(orderId) });
}

/** The most recent orders, up to the 500 that Alpaca returns at once. */
export async function getOrders(status = "open"): Promise<Order[]> {
  const raw = await getAlpaca().trading.orders.getAllOrders({
    status: z.enum(["open", "closed", "all"]).parse(status),
    // The API returns only 50 orders unless the request asks for more.
    limit: 500,
  });

  return raw.map((order) => mapOrder(order));
}

export async function getMarketClock(): Promise<MarketStatus> {
  return mapMarketClock(await getAlpaca().trading.clock.legacyClock());
}

export function mapMarketClock(
  raw: Awaited<ReturnType<Alpaca["trading"]["clock"]["legacyClock"]>>,
): MarketStatus {
  return {
    isOpen: raw.isOpen,
    nextOpen: raw.nextOpen.toISOString(),
    nextClose: raw.nextClose.toISOString(),
  };
}

// An unknown symbol has no bars, and Alpaca refuses a malformed one.
// oxlint-disable-next-line anti-slop/no-unknown-parameters
function isUnusableSymbol(error: unknown): boolean {
  return (
    error instanceof NotFoundError ||
    (error instanceof errors.ApiError && [400, 404, 422].includes(error.status))
  );
}

// Symbols whose quote fails are left out. When none succeeds because Alpaca failed, throw: an empty
// result would read as "nothing matched".
export async function getSnapshots(symbols: string[]): Promise<Map<string, Quote>> {
  const results = new Map<string, Quote>();
  const failures: unknown[] = [];

  await Promise.all(
    symbols.map(async (symbol) => {
      try {
        const quote = await getQuote(symbol);
        results.set(symbol, quote);
      } catch (error) {
        if (!isUnusableSymbol(error)) {
          failures.push(error);
        }
      }
    }),
  );

  if (results.size === 0 && failures.length > 0) {
    throw failures[0];
  }

  return results;
}

export const client = getAlpaca();
