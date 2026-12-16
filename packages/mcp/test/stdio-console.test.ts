import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { expect, it } from "vitest";

it("routes console output from any module to stderr, leaving stdout to MCP frames", () => {
  const entry = fileURLToPath(new URL("../dist/index.js", import.meta.url));

  // Closing stdin ends the stdio transport, so the server exits after the script's console calls.
  const result = spawnSync(
    process.execPath,
    [
      "--input-type=module",
      "-e",
      [
        "await import(process.argv[1]);",
        'console.log("log-marker");',
        'console.info("info-marker");',
        'console.debug("debug-marker");',
        "console.dir({ dirMarker: true });",
        'console.dirxml("dirxml-marker");',
        "console.table([{ tableMarker: 1 }]);",
      ].join("\n"),
      entry,
    ],
    {
      encoding: "utf8",
      input: "",
      env: {
        PATH: process.env.PATH ?? "",
        ALPACA_API_KEY: "synthetic-only",
        ALPACA_API_SECRET: "synthetic-only",
      },
      timeout: 15_000,
    },
  );

  expect(result.status).toBe(0);
  expect(result.stdout).toBe("");

  for (const marker of [
    "log-marker",
    "info-marker",
    "debug-marker",
    "dirMarker",
    "dirxml-marker",
    "tableMarker",
  ]) {
    expect(result.stderr).toContain(marker);
  }
});
