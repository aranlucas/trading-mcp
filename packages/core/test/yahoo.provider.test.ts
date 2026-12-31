import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { normalizeYahooQuote } from "@/providers/yahoo.js";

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
