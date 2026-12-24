// MCP Server setup

import { fileURLToPath } from "node:url";
import { McpServer } from "@modelcontextprotocol/server";
import { loadSkills } from "@modelcontextprotocol/server/ext/skills/node";
import { registerAllTools } from "./tools/index.js";

// The same relative path works from src and dist.
const skillsFolder = fileURLToPath(new URL("../skills", import.meta.url));

/** Loads the skills once and returns a factory: serveStdio builds the server after it knows the client's protocol era. */
export async function createServerFactory(): Promise<() => McpServer> {
  // A malformed skill is skipped with a warning on stderr, so it cannot take the tools down with it.
  const skills = await loadSkills(skillsFolder);

  return () => {
    const server = new McpServer(
      {
        name: "trading-mcp",
        version: "0.1.0",
      },
      { extensions: [skills] },
    );

    registerAllTools(server);

    return server;
  };
}
