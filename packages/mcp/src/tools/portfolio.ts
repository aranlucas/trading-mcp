import { toolError } from "./result.js";
// Portfolio and account tools

import type { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import { alpaca as alpacaProvider } from "@trading/core";

export type PortfolioDependencies = {
  alpaca: Pick<
    typeof alpacaProvider,
    "getAccount" | "getAccountMode" | "getPortfolio" | "getPositions"
  >;
};

const defaultDependencies: PortfolioDependencies = { alpaca: alpacaProvider };

export function registerPortfolioTools(
  server: McpServer,
  dependencies: PortfolioDependencies = defaultDependencies,
) {
  const { alpaca } = dependencies;

  server.registerTool(
    "get_account",
    {
      title: "Get Account",
      description: "Get account information including buying power and equity",
      inputSchema: z.object({}),
      annotations: { readOnlyHint: true },
    },
    async () => {
      try {
        const account = await alpaca.getAccount();

        return {
          content: [
            {
              type: "text" as const,
              text: JSON.stringify({ accountMode: alpaca.getAccountMode(), ...account }, null, 2),
            },
          ],
        };
      } catch (error) {
        return toolError(error);
      }
    },
  );

  server.registerTool(
    "get_portfolio",
    {
      title: "Get Portfolio",
      description: "Get portfolio summary with positions and P&L",
      inputSchema: z.object({}),
      annotations: { readOnlyHint: true },
    },
    async () => {
      try {
        const portfolio = await alpaca.getPortfolio();

        return {
          content: [
            {
              type: "text" as const,
              text: JSON.stringify({ accountMode: alpaca.getAccountMode(), ...portfolio }, null, 2),
            },
          ],
        };
      } catch (error) {
        return toolError(error);
      }
    },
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
    async ({ symbol }) => {
      try {
        let positions = await alpaca.getPositions();

        if (symbol) {
          positions = positions.filter((p) => p.symbol.toUpperCase() === symbol.toUpperCase());
        }

        return {
          content: [
            {
              type: "text" as const,
              text: JSON.stringify({ accountMode: alpaca.getAccountMode(), positions }, null, 2),
            },
          ],
        };
      } catch (error) {
        return toolError(error);
      }
    },
  );
}
