import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_ORDER_LIMITS, loadConfig } from "@/config.js";

beforeEach(() => {
  vi.stubEnv("ALPACA_API_KEY", "synthetic-only");
  vi.stubEnv("ALPACA_API_SECRET", "synthetic-only");
  vi.stubEnv("ALPACA_PAPER", "");
  vi.stubEnv("ALPACA_LIVE_TRADING_CONFIRM", "");
  vi.stubEnv("ALPACA_MAX_ORDER_QTY", "");
  vi.stubEnv("ALPACA_MAX_ORDER_NOTIONAL", "");
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

function loadWithWarnings() {
  const warn = vi.spyOn(console, "error").mockImplementation(() => {});
  const config = loadConfig();

  return { alpaca: config.alpaca, warnings: warn.mock.calls.map((args) => args.join(" ")) };
}

describe("live trading opt-in", () => {
  it("uses the paper account by default", () => {
    const { alpaca, warnings } = loadWithWarnings();

    expect(alpaca.paper).toBe(true);
    expect(warnings).toEqual([]);
  });

  it("uses the live account only when ALPACA_PAPER=false and the confirmation are both set", () => {
    vi.stubEnv("ALPACA_PAPER", "false");
    vi.stubEnv("ALPACA_LIVE_TRADING_CONFIRM", "yes");
    const { alpaca, warnings } = loadWithWarnings();

    expect(alpaca.paper).toBe(false);
    expect(warnings).toEqual([]);
  });

  it.each([undefined, "", "true", "YES", "y", "yes please"])(
    "keeps the paper account and warns when ALPACA_PAPER=false has confirmation %j",
    (confirmation) => {
      vi.stubEnv("ALPACA_PAPER", "false");
      vi.stubEnv("ALPACA_LIVE_TRADING_CONFIRM", confirmation);
      const { alpaca, warnings } = loadWithWarnings();

      expect(alpaca.paper).toBe(true);
      expect(warnings).toEqual([
        "Warning: ALPACA_PAPER=false is ignored without ALPACA_LIVE_TRADING_CONFIRM=yes. Using the paper trading account.",
      ]);
    },
  );

  it.each([undefined, "true", "False", "0"])(
    "keeps the paper account and warns when the confirmation is set but ALPACA_PAPER is %j",
    (paper) => {
      vi.stubEnv("ALPACA_PAPER", paper);
      vi.stubEnv("ALPACA_LIVE_TRADING_CONFIRM", "yes");
      const { alpaca, warnings } = loadWithWarnings();

      expect(alpaca.paper).toBe(true);
      expect(warnings).toHaveLength(1);
      expect(warnings[0]).toContain("has no effect");
    },
  );
});

describe("per-order limits", () => {
  it("defaults to conservative caps", () => {
    expect(loadWithWarnings().alpaca.orderLimits).toEqual({ maxQuantity: 100, maxNotional: 1000 });
    expect(DEFAULT_ORDER_LIMITS).toEqual({ maxQuantity: 100, maxNotional: 1000 });
  });

  it("reads positive limits from the environment", () => {
    vi.stubEnv("ALPACA_MAX_ORDER_QTY", "2.5");
    vi.stubEnv("ALPACA_MAX_ORDER_NOTIONAL", " 25000 ");
    const { alpaca, warnings } = loadWithWarnings();

    expect(alpaca.orderLimits).toEqual({ maxQuantity: 2.5, maxNotional: 25000 });
    expect(warnings).toEqual([]);
  });

  it.each(["0", "-5", "abc", "Infinity", "10 shares"])(
    "falls back to the default and warns for an invalid limit %j",
    (value) => {
      vi.stubEnv("ALPACA_MAX_ORDER_QTY", value);
      vi.stubEnv("ALPACA_MAX_ORDER_NOTIONAL", value);
      const { alpaca, warnings } = loadWithWarnings();

      expect(alpaca.orderLimits).toEqual(DEFAULT_ORDER_LIMITS);
      expect(warnings).toEqual([
        "Warning: ALPACA_MAX_ORDER_QTY must be a positive number. Using the default of 100.",
        "Warning: ALPACA_MAX_ORDER_NOTIONAL must be a positive number. Using the default of 1000.",
      ]);
    },
  );
});
