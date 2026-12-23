import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { connectTestTools, ToolTextSchema } from "@test/mcp-test-client.js";
import { registerOptionsTools, type OptionsDependencies } from "@/tools/options.js";

type Chain = Awaited<ReturnType<OptionsDependencies["yahoo"]["getOptions"]>>;

type Contract = Chain["calls"][number];

type ChainCase = {
  behavior: string;
  name: string;
  args: Record<string, string | number>;
  expected: Record<string, z.infer<ReturnType<typeof z.json>>>;
};

const expiration = "2026-01-16T00:00:00.000Z";

function contract(
  strike: number,
  impliedVolatility: number,
  fields: Partial<Contract> = {},
): Contract {
  return {
    contractSymbol: `TEST-${strike}`,
    strike,
    impliedVolatility,
    lastPrice: 5,
    change: 0,
    contractSize: "REGULAR",
    expiration: new Date(expiration),
    lastTradeDate: new Date("2026-01-02T20:00:00.000Z"),
    inTheMoney: false,
    ...fields,
  };
}

const chain: Chain = {
  expirationDates: [new Date(expiration), new Date("2026-02-20T00:00:00.000Z")],
  calls: [
    contract(100, 0.4, { bid: 4.9, ask: 5.1, volume: 300, openInterest: 100, inTheMoney: true }),
    contract(110, 0.5, { volume: 50, openInterest: 100 }),
    contract(120, 0.9, { volume: 450, openInterest: 200 }),
  ],
  puts: [
    // Yahoo omits these fields for contracts that have not traded.
    contract(80, 0.6),
    contract(90, 0.8, { bid: 1, ask: 1.2, volume: 400, openInterest: 100 }),
  ],
};

const yahoo = {
  getOptions: vi.fn<OptionsDependencies["yahoo"]["getOptions"]>(),
  getOptionsForExpiration: vi.fn<OptionsDependencies["yahoo"]["getOptionsForExpiration"]>(),
};

function zeroInterestRow(type: string, strike: number, volume: number) {
  return {
    type,
    strike,
    expiration,
    last: 5,
    volume,
    openInterest: 0,
    iv: 0.7,
    inTheMoney: false,
  };
}

describe("Options MCP tools", () => {
  let harness: Awaited<ReturnType<typeof connectTestTools>>;

  beforeEach(async () => {
    vi.resetAllMocks();
    yahoo.getOptions.mockResolvedValue(chain);
    harness = await connectTestTools((server) => registerOptionsTools(server, { yahoo }));
  });

  afterEach(async () => {
    await harness.close();
  });

  const run = (name: string, args: Record<string, string | number>) => {
    const tool = harness.tools.get(name);

    if (!tool) {
      throw new Error(`${name} is not registered`);
    }

    return tool.handler(args);
  };

  const call = async (name: string, args: Record<string, string | number>) => {
    const result = await run(name, args);
    expect(result.isError).not.toBe(true);

    return z.json().parse(JSON.parse(ToolTextSchema.parse(result)));
  };

  it.each<ChainCase>([
    {
      behavior: "maps contracts and leaves unreported fields out",
      name: "get_options_chain",
      args: { symbol: "test" },
      expected: {
        symbol: "TEST",
        expirationDates: [expiration, "2026-02-20T00:00:00.000Z"],
        nearestExpiration: expiration,
        callsCount: 3,
        putsCount: 2,
        calls: [
          {
            strike: 100,
            expiration,
            bid: 4.9,
            ask: 5.1,
            last: 5,
            volume: 300,
            openInterest: 100,
            impliedVolatility: 0.4,
            inTheMoney: true,
          },
          { strike: 110, volume: 50, openInterest: 100, impliedVolatility: 0.5 },
          { strike: 120, volume: 450, openInterest: 200, impliedVolatility: 0.9 },
        ],
        puts: [
          { strike: 80, expiration, last: 5, impliedVolatility: 0.6, inTheMoney: false },
          { strike: 90, bid: 1, ask: 1.2, volume: 400, openInterest: 100 },
        ],
      },
    },
    {
      behavior: "includes the default 50% threshold and ranks by IV",
      name: "get_high_iv_options",
      args: { symbol: "test" },
      expected: {
        symbol: "TEST",
        minIVThreshold: 0.5,
        highIVCalls: [
          { type: "call", strike: 120, iv: 0.9 },
          { type: "call", strike: 110, iv: 0.5 },
        ],
        highIVPuts: [
          { type: "put", strike: 90, iv: 0.8 },
          { type: "put", strike: 80, iv: 0.6 },
        ],
      },
    },
    {
      behavior: "honors a caller's IV threshold",
      name: "get_high_iv_options",
      args: { symbol: "test", minIV: 0.85 },
      expected: { minIVThreshold: 0.85, highIVCalls: [{ strike: 120 }], highIVPuts: [] },
    },
    {
      behavior: "keeps only volume above open interest, highest ratio first",
      name: "get_options_activity",
      args: { symbol: "test" },
      expected: {
        symbol: "TEST",
        unusualCalls: [
          { type: "call", strike: 100, volume: 300, openInterest: 100, volOIRatio: 3, iv: 0.4 },
          { type: "call", strike: 120, volume: 450, openInterest: 200, volOIRatio: 2.25, iv: 0.9 },
        ],
        unusualPuts: [
          { type: "put", strike: 90, volume: 400, openInterest: 100, volOIRatio: 4, iv: 0.8 },
        ],
      },
    },
    {
      behavior: "totals the chain and divides puts by calls",
      name: "get_options_summary",
      args: { symbol: "test" },
      expected: {
        symbol: "TEST",
        expirations: 2,
        nearestExpiration: expiration,
        putCallRatio: { byVolume: 0.5, byOpenInterest: 0.25 },
        volume: { calls: 800, puts: 400, total: 1200 },
        openInterest: { calls: 400, puts: 100, total: 500 },
        avgImpliedVolatility: { calls: 60, puts: 70 },
        mostActiveStrikes: {
          calls: [
            { strike: 120, volume: 450, oi: 200 },
            { strike: 100, volume: 300, oi: 100 },
            { strike: 110, volume: 50, oi: 100 },
          ],
          puts: [{ strike: 90, volume: 400, oi: 100 }, { strike: 80 }],
        },
      },
    },
  ])("$name $behavior", async ({ name, args, expected }) => {
    expect(await call(name, args)).toMatchObject(expected);
    expect(yahoo.getOptions).toHaveBeenCalledExactlyOnceWith("TEST");
  });

  it("get_options_chain returns every contract it counts, and leaves unreported fields out", async () => {
    yahoo.getOptions.mockResolvedValue({
      ...chain,
      calls: Array.from({ length: 21 }, (_, i) => contract(i + 1, 0.3)),
    });

    const result = z
      .object({
        callsCount: z.number(),
        putsCount: z.number(),
        calls: z.array(z.json()),
        puts: z.array(z.json()),
      })
      .parse(await call("get_options_chain", { symbol: "TEST" }));

    expect(result).toMatchObject({ callsCount: 21, putsCount: 2 });
    expect(result.calls).toHaveLength(21);
    expect(result.calls[20]).toMatchObject({ strike: 21 });
    expect(result.puts[0]).not.toHaveProperty("bid");
    expect(result.puts[0]).not.toHaveProperty("volume");
  });

  it("get_options_activity lists volume on zero open interest separately, without a ratio", async () => {
    const traded = [
      contract(130, 0.7, { volume: 20, openInterest: 0 }),
      contract(140, 0.7, { volume: 900, openInterest: 0 }),
      contract(150, 0.7, { volume: 0, openInterest: 0 }),
      // Unreported open interest is unknown, not zero.
      contract(160, 0.7, { volume: 500 }),
    ];

    yahoo.getOptions.mockResolvedValue({
      ...chain,
      calls: [...chain.calls, ...traded],
      puts: [...chain.puts, ...traded],
    });

    const result = z
      .object({
        unusualCalls: z.array(z.object({ strike: z.number(), volOIRatio: z.number() })),
        unusualPuts: z.array(z.object({ strike: z.number(), volOIRatio: z.number() })),
        zeroOpenInterestCalls: z.json(),
        zeroOpenInterestPuts: z.json(),
      })
      .parse(await call("get_options_activity", { symbol: "TEST" }));

    expect(result).toEqual({
      unusualCalls: [
        { strike: 100, volOIRatio: 3 },
        { strike: 120, volOIRatio: 2.25 },
      ],
      unusualPuts: [{ strike: 90, volOIRatio: 4 }],
      zeroOpenInterestCalls: [zeroInterestRow("call", 140, 900), zeroInterestRow("call", 130, 20)],
      zeroOpenInterestPuts: [zeroInterestRow("put", 140, 900), zeroInterestRow("put", 130, 20)],
    });
  });

  it("get_options_summary reports an undefined put/call ratio as unavailable, not zero", async () => {
    yahoo.getOptions.mockResolvedValue({ ...chain, calls: [] });

    expect(await call("get_options_summary", { symbol: "TEST" })).toMatchObject({
      putCallRatio: { byVolume: null, byOpenInterest: null },
      volume: { calls: 0, puts: 400, total: 400 },
    });
  });

  it("get_options_expiration requests the given date and returns that chain", async () => {
    // SAFETY: the tool passes Yahoo's response through; the underlying quote is irrelevant here.
    yahoo.getOptionsForExpiration.mockResolvedValue({
      underlyingSymbol: "TEST",
      expirationDates: [new Date(expiration)],
      strikes: [100],
    } as Awaited<ReturnType<OptionsDependencies["yahoo"]["getOptionsForExpiration"]>>);

    expect(
      await call("get_options_expiration", { symbol: "test", expiration: "2026-01-16" }),
    ).toEqual({ underlyingSymbol: "TEST", expirationDates: [expiration], strikes: [100] });
    expect(yahoo.getOptionsForExpiration).toHaveBeenCalledExactlyOnceWith("TEST", "2026-01-16");
  });

  it.each([
    "get_options_chain",
    "get_options_expiration",
    "get_high_iv_options",
    "get_options_activity",
    "get_options_summary",
  ])("%s reports a provider failure without its details", async (name) => {
    yahoo.getOptions.mockRejectedValue(new Error("synthetic-private-detail"));
    yahoo.getOptionsForExpiration.mockRejectedValue(new Error("synthetic-private-detail"));

    const result = await run(name, { symbol: "TEST", expiration: "2026-01-16" });

    expect(result.isError).toBe(true);
    expect(ToolTextSchema.parse(result)).toBe("Error: Internal server error");
  });
});
