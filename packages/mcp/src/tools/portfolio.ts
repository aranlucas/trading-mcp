import type { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import { alpaca as alpacaProvider } from "@trading/core";
import { jsonResult } from "./result.js";

export type PortfolioDependencies = {
  alpaca: Pick<
    typeof alpacaProvider,
    "getAccount" | "getAccountMode" | "getPortfolio" | "getPositions"
  >;
};

const defaultDependencies: PortfolioDependencies = { alpaca: alpacaProvider };

export function registerPortfolioTools(
  server: McpServer,
  { alpaca }: PortfolioDependencies = defaultDependencies,
) {
  server.registerTool(
    "get_account",
    {
      title: "Get Account",
      description: "Get account information including buying power and equity",
      inputSchema: z.object({}),
      annotations: { readOnlyHint: true },
    },
    () =>
      jsonResult(async () => {
        const account = await alpaca.getAccount();

        return { accountMode: alpaca.getAccountMode(), ...account };
      }),
  );

  server.registerTool(
    "get_portfolio",
    {
      title: "Get Portfolio",
      description: "Get portfolio summary with positions and P&L",
      inputSchema: z.object({}),
      annotations: { readOnlyHint: true },
    },
    () =>
      jsonResult(async () => {
        const portfolio = await alpaca.getPortfolio();

        return { accountMode: alpaca.getAccountMode(), ...portfolio };
      }),
  );

  server.registerTool(
    "get_positions",
    {
      title: "Get Positions",
      description: "Get all open positions with current values",
      inputSchema: z.object({
        symbol: z.string().optional().describe("Filter by symbol (optional)"),
      }),
      annotations: { readOnlyHint: true },
    },
    ({ symbol }) =>
      jsonResult(async () => {
        let positions = await alpaca.getPositions();

        if (symbol) {
          positions = positions.filter((p) => p.symbol.toUpperCase() === symbol.toUpperCase());
        }

        return { accountMode: alpaca.getAccountMode(), positions };
      }),
  );
}
