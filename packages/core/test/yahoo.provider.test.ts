import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it, vi } from "vitest";
import { normalizeYahooQuote, yahoo, yahooFinance } from "@/providers/yahoo.js";

describe("Yahoo quote response parser", () => {
  it("rejects an invalid payload before field access", () => {
    expect(() => normalizeYahooQuote(123, "AAPL")).toThrow("Invalid Yahoo quote response");
  });
});

it("keeps yahoo-finance2 diagnostics off stdout, which carries MCP frames", () => {
  const yahooPath = fileURLToPath(new URL("../dist/providers/yahoo.js", import.meta.url));

  // Invalid query options make the library dump its validation errors before any request is sent.
  const result = spawnSync(
    process.execPath,
    [
      "--input-type=module",
      "-e",
      [
        'globalThis.fetch = () => { throw new Error("offline test"); };',
        "const { yahooFinance } = await import(process.argv[1]);",
        'await yahooFinance.search("AAPL", { quotesCount: "many" }).catch((error) => {',
        '  if (error.name !== "InvalidOptionsError") throw error;',
        "});",
      ].join("\n"),
      yahooPath,
    ],
    { encoding: "utf8", env: { ...process.env, LOG_LEVEL: "info" } },
  );

  expect(result.status).toBe(0);
  expect(result.stdout).toBe("");
  expect(result.stderr).toContain("Invalid options");
  expect(result.stderr).toContain(String.raw`\"instancePath\": \"/quotesCount\"`);
});

describe("Yahoo movers", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it.each([
    ["gainers", "day_gainers"],
    ["losers", "day_losers"],
    ["most_actives", "most_actives"],
  ] as const)("returns the raw %s quotes in provider order", async (type, scrIds) => {
    const quotes = [
      { symbol: "ZZZ", regularMarketVolume: 0, isCMEFuture: false },
      { symbol: "AAA", regularMarketPrice: 12 },
    ];

    const screen = vi.spyOn(yahooFinance, "screener").mockResolvedValue({ quotes });

    expect(await yahoo.getMovers(type)).toEqual(quotes);
    expect(screen).toHaveBeenCalledExactlyOnceWith({ scrIds });
  });

  it("keeps an empty most-active screen empty without querying gainers", async () => {
    const screen = vi.spyOn(yahooFinance, "screener").mockResolvedValue({ quotes: [] });

    expect(await yahoo.getMovers("most_actives")).toEqual([]);
    expect(screen).toHaveBeenCalledExactlyOnceWith({ scrIds: "most_actives" });
  });

  it("returns an empty array on provider failure without retrying another screen", async () => {
    const screen = vi.spyOn(yahooFinance, "screener").mockRejectedValue(new Error("offline"));

    expect(await yahoo.getMovers("losers")).toEqual([]);
    expect(screen).toHaveBeenCalledExactlyOnceWith({ scrIds: "day_losers" });
  });
});
