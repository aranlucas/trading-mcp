// Configuration for trading packages

export interface OrderLimits {
  /** Largest share quantity one order may request. */
  maxQuantity: number;
  /** Largest estimated value of one order, in US dollars. */
  maxNotional: number;
}

export interface AlpacaConfig {
  apiKey: string;
  apiSecret: string;
  /** False only when both live-trading opt-ins are set; see loadConfig. */
  paper: boolean;
  orderLimits: OrderLimits;
}

export interface CacheConfig {
  newsMaxAge: number; // minutes
  quotesMaxAge: number; // seconds
}

export interface Config {
  alpaca: AlpacaConfig;
  cache: CacheConfig;
}

// Conservative per-order caps for every account mode; raise them deliberately through the environment.
export const DEFAULT_ORDER_LIMITS: OrderLimits = {
  maxQuantity: 100,
  maxNotional: 1000,
};

function readOrderLimit(name: string, fallback: number): number {
  const raw = process.env[name]?.trim();

  if (!raw) {
    return fallback;
  }

  const value = Number(raw);

  if (Number.isFinite(value) && value > 0) {
    return value;
  }

  console.error(`Warning: ${name} must be a positive number. Using the default of ${fallback}.`);

  return fallback;
}

export function loadConfig(): Config {
  const alpacaKey = process.env.ALPACA_API_KEY ?? "";
  const alpacaSecret = process.env.ALPACA_API_SECRET ?? "";
  const liveRequested = process.env.ALPACA_PAPER === "false";
  const liveConfirmed = process.env.ALPACA_LIVE_TRADING_CONFIRM === "yes";

  if (!alpacaKey || !alpacaSecret) {
    console.error("Warning: ALPACA_API_KEY and ALPACA_API_SECRET not set. API calls will fail.");
  }

  // Live trading needs two separate opt-ins, so one stray variable cannot reach a real-money account.
  // Either one alone keeps the paper account, which live keys cannot authenticate against.
  if (liveRequested && !liveConfirmed) {
    console.error(
      "Warning: ALPACA_PAPER=false is ignored without ALPACA_LIVE_TRADING_CONFIRM=yes. Using the paper trading account.",
    );
  }

  if (liveConfirmed && !liveRequested) {
    console.error(
      'Warning: ALPACA_LIVE_TRADING_CONFIRM=yes has no effect unless ALPACA_PAPER is "false". Using the paper trading account.',
    );
  }

  return {
    alpaca: {
      apiKey: alpacaKey,
      apiSecret: alpacaSecret,
      paper: !(liveRequested && liveConfirmed),
      orderLimits: {
        maxQuantity: readOrderLimit("ALPACA_MAX_ORDER_QTY", DEFAULT_ORDER_LIMITS.maxQuantity),
        maxNotional: readOrderLimit("ALPACA_MAX_ORDER_NOTIONAL", DEFAULT_ORDER_LIMITS.maxNotional),
      },
    },
    cache: {
      newsMaxAge: 15,
      quotesMaxAge: 5,
    },
  };
}

export const config = loadConfig();
