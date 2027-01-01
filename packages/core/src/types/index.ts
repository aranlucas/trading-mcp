import type { z } from "zod";
import type { QuoteSchema } from "../schemas/index.js";

export type Quote = z.infer<typeof QuoteSchema>;

export interface Position {
  symbol: string;
  quantity: number;
  avgCost: number;
  currentPrice: number;
  marketValue: number;
  unrealizedPL: number;
  unrealizedPLPercent: number;
}

export interface Portfolio {
  equity: number;
  cash: number;
  buyingPower: number;
  /** Equity change since the previous trading day's close; null when the broker omits either value. */
  dayChange: number | null;
  dayChangePercent: number | null;
  positions: Position[];
}

export interface Order {
  id: string;
  // Caller-chosen idempotency key echoed by the broker; reuse it to reconcile an ambiguous submission.
  clientOrderId?: string;
  symbol: string;
  side: "buy" | "sell";
  // Response values are broker-owned; request schemas constrain submitted orders.
  type: string;
  quantity: number;
  filledQuantity: number;
  limitPrice?: number;
  stopPrice?: number;
  status: string;
  timeInForce: string;
  createdAt: string;
  filledAt?: string;
}

export interface TechnicalIndicators {
  symbol: string;
  timestamp: string;
  rsi14: number | null;
  macd: {
    value: number;
    signal: number;
    histogram: number;
  } | null;
  sma20: number | null;
  sma50: number | null;
  sma200: number | null;
  ema12: number | null;
  ema26: number | null;
  bollingerBands: {
    upper: number;
    middle: number;
    lower: number;
  } | null;
}

export interface Signal {
  symbol: string;
  type: string;
  direction: "bullish" | "bearish" | "neutral";
  strength: number;
  timestamp: string;
  description: string;
}

export interface MarketStatus {
  isOpen: boolean;
  nextOpen?: string;
  nextClose?: string;
  currentSession?: "pre" | "regular" | "post" | "closed";
}
