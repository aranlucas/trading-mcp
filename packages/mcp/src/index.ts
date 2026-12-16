#!/usr/bin/env node

/**
 * Trading MCP Server
 *
 * A Model Context Protocol server for stock trading operations.
 * Integrates with Alpaca API for market data, orders, and portfolio management.
 */

import { format, inspect, type InspectOptions } from "node:util";

// MCP stdio reserves stdout for JSON-RPC frames, and one stray console.log from any dependency corrupts
// the stream. Send the console methods that write to stdout to stderr before loading anything else;
// static imports would be evaluated first, so the server modules are imported dynamically below.
// Console's count, group, table and time helpers write through console.log, so they follow it.
function writeStderr(text: string) {
  process.stderr.write(`${text}\n`);
}

Object.assign(console, {
  log: (...args: Parameters<typeof format>) => writeStderr(format(...args)),
  info: (...args: Parameters<typeof format>) => writeStderr(format(...args)),
  debug: (...args: Parameters<typeof format>) => writeStderr(format(...args)),
  dirxml: (...args: Parameters<typeof format>) => writeStderr(format(...args)),
  dir: (value: Parameters<typeof inspect>[0], options?: InspectOptions) =>
    writeStderr(inspect(value, options)),
});

async function main() {
  const { StdioServerTransport } = await import("@modelcontextprotocol/sdk/server/stdio.js");
  const { createServer } = await import("./server.js");
  const server = createServer();
  const transport = new StdioServerTransport();

  await server.connect(transport);

  // Log to stderr (stdout is reserved for MCP protocol)
  console.error("Trading MCP server running on stdio");
}

main().catch((error) => {
  console.error("Fatal error:", error);
  process.exit(1);
});
