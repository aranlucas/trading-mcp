import type { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import type { YahooOptionContract, yahoo as yahooProvider } from "@trading/core";
import { jsonResult } from "./result.js";

type OptionType = "call" | "put";

type ContractTotal = "volume" | "openInterest" | "impliedVolatility";

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

function total(contracts: YahooOptionContract[], field: ContractTotal): number {
  return contracts.reduce((sum, contract) => sum + (contract[field] ?? 0), 0);
}

function topBy(contracts: YahooOptionContract[], field: ContractTotal, limit: number) {
  return contracts.toSorted((a, b) => (b[field] ?? 0) - (a[field] ?? 0)).slice(0, limit);
}

function chain(contracts: YahooOptionContract[]) {
  return contracts.map((contract) => ({
    strike: contract.strike,
    expiration: contract.expiration,
    bid: contract.bid,
    ask: contract.ask,
    last: contract.lastPrice,
    volume: contract.volume,
    openInterest: contract.openInterest,
    impliedVolatility: contract.impliedVolatility,
    inTheMoney: contract.inTheMoney,
  }));
}

function highIV(type: OptionType, contracts: YahooOptionContract[], minIV: number) {
  const matches = contracts.filter((contract) => (contract.impliedVolatility ?? 0) >= minIV);

  return topBy(matches, "impliedVolatility", 15).map((contract) => ({
    type,
    strike: contract.strike,
    expiration: contract.expiration,
    bid: contract.bid,
    ask: contract.ask,
    iv: contract.impliedVolatility,
    volume: contract.volume,
    openInterest: contract.openInterest,
    inTheMoney: contract.inTheMoney,
  }));
}

function activity(type: OptionType, contract: YahooOptionContract, volOIRatio?: number) {
  return {
    type,
    strike: contract.strike,
    expiration: contract.expiration,
    bid: contract.bid,
    ask: contract.ask,
    last: contract.lastPrice,
    volume: contract.volume,
    openInterest: contract.openInterest,
    volOIRatio,
    iv: contract.impliedVolatility,
    inTheMoney: contract.inTheMoney,
  };
}

function unusualActivity(type: OptionType, contracts: YahooOptionContract[]) {
  return contracts
    .flatMap((contract) => {
      const { volume = 0, openInterest = 0 } = contract;

      return openInterest > 0 && volume > openInterest
        ? [{ contract, ratio: volume / openInterest }]
        : [];
    })
    .toSorted((a, b) => b.ratio - a.ratio)
    .slice(0, 10)
    .map(({ contract, ratio }) => activity(type, contract, round2(ratio)));
}

// Volume on a contract with no open interest has no ratio to rank by, so rank by volume.
function zeroOpenInterestActivity(type: OptionType, contracts: YahooOptionContract[]) {
  const traded = contracts.filter(
    (contract) => contract.openInterest === 0 && (contract.volume ?? 0) > 0,
  );

  return topBy(traded, "volume", 10).map((contract) => activity(type, contract));
}

function averageIVPercent(contracts: YahooOptionContract[]): number {
  return contracts.length === 0
    ? 0
    : Math.round((total(contracts, "impliedVolatility") / contracts.length) * 10_000) / 100;
}

function mostActiveStrikes(contracts: YahooOptionContract[]) {
  return topBy(contracts, "volume", 5).map(({ strike, volume, openInterest }) => ({
    strike,
    volume,
    oi: openInterest,
  }));
}

export type OptionsDependencies = {
  yahoo: Pick<typeof yahooProvider, "getOptions" | "getOptionsForExpiration">;
};

export function registerOptionsTools(server: McpServer, { yahoo }: OptionsDependencies) {
  server.registerTool(
    "get_options_chain",
    {
      title: "Get Options Chain",
      description:
        "Get every call and put for the nearest expiration, plus the list of all expiration dates. Use get_options_expiration for a later date. Includes implied volatility, not greeks",
      inputSchema: z.object({
        symbol: z.string().describe("Stock ticker symbol (e.g., AAPL, NVDA)"),
      }),
      annotations: { readOnlyHint: true },
    },
    ({ symbol }) =>
      jsonResult(async () => {
        const { expirationDates, calls, puts } = await yahoo.getOptions(symbol.toUpperCase());

        return {
          symbol: symbol.toUpperCase(),
          expirationDates,
          nearestExpiration: expirationDates?.[0] ?? null,
          callsCount: calls.length,
          putsCount: puts.length,
          calls: chain(calls),
          puts: chain(puts),
        };
      }),
  );

  server.registerTool(
    "get_options_expiration",
    {
      title: "Get Options for Expiration",
      description: "Get options chain for a specific expiration date",
      inputSchema: z.object({
        symbol: z.string().describe("Stock ticker symbol"),
        expiration: z.string().describe("Expiration date (YYYY-MM-DD format)"),
      }),
      annotations: { readOnlyHint: true },
    },
    ({ symbol, expiration }) =>
      jsonResult(() => yahoo.getOptionsForExpiration(symbol.toUpperCase(), expiration)),
  );

  server.registerTool(
    "get_high_iv_options",
    {
      title: "Get High IV Options",
      description: "Find options with high implied volatility (good for selling premium)",
      inputSchema: z.object({
        symbol: z.string().describe("Stock ticker symbol"),
        minIV: z.number().min(0).max(5).default(0.5).describe("Minimum IV threshold (0.5 = 50%)"),
      }),
      annotations: { readOnlyHint: true },
    },
    ({ symbol, minIV }) =>
      jsonResult(async () => {
        const { calls, puts } = await yahoo.getOptions(symbol.toUpperCase());

        return {
          symbol: symbol.toUpperCase(),
          minIVThreshold: minIV,
          highIVCalls: highIV("call", calls, minIV),
          highIVPuts: highIV("put", puts, minIV),
        };
      }),
  );

  server.registerTool(
    "get_options_activity",
    {
      title: "Get Unusual Options Activity",
      description:
        "Find options whose volume exceeds open interest. Contracts trading with zero open interest have no ratio and are listed separately",
      inputSchema: z.object({
        symbol: z.string().describe("Stock ticker symbol"),
      }),
      annotations: { readOnlyHint: true },
    },
    ({ symbol }) =>
      jsonResult(async () => {
        const { calls, puts } = await yahoo.getOptions(symbol.toUpperCase());

        return {
          symbol: symbol.toUpperCase(),
          description: "Options where today's volume exceeds open interest",
          unusualCalls: unusualActivity("call", calls),
          unusualPuts: unusualActivity("put", puts),
          zeroOpenInterestCalls: zeroOpenInterestActivity("call", calls),
          zeroOpenInterestPuts: zeroOpenInterestActivity("put", puts),
        };
      }),
  );

  server.registerTool(
    "get_options_summary",
    {
      title: "Get Options Summary",
      description: "Get put/call ratio and options activity summary for a symbol",
      inputSchema: z.object({
        symbol: z.string().describe("Stock ticker symbol"),
      }),
      annotations: { readOnlyHint: true },
    },
    ({ symbol }) =>
      jsonResult(async () => {
        const { expirationDates, calls, puts } = await yahoo.getOptions(symbol.toUpperCase());
        const volume = { calls: total(calls, "volume"), puts: total(puts, "volume") };

        const openInterest = {
          calls: total(calls, "openInterest"),
          puts: total(puts, "openInterest"),
        };

        return {
          symbol: symbol.toUpperCase(),
          expirations: expirationDates?.length ?? 0,
          nearestExpiration: expirationDates?.[0] ?? null,
          putCallRatio: {
            byVolume: volume.calls > 0 ? round2(volume.puts / volume.calls) : null,
            byOpenInterest:
              openInterest.calls > 0 ? round2(openInterest.puts / openInterest.calls) : null,
          },
          volume: { ...volume, total: volume.calls + volume.puts },
          openInterest: { ...openInterest, total: openInterest.calls + openInterest.puts },
          avgImpliedVolatility: { calls: averageIVPercent(calls), puts: averageIVPercent(puts) },
          mostActiveStrikes: { calls: mostActiveStrikes(calls), puts: mostActiveStrikes(puts) },
        };
      }),
  );
}
