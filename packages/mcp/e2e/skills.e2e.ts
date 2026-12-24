import { test, expect } from "e2e";
import { Client, type ClientOptions } from "@modelcontextprotocol/client";
import { SkillsClient } from "@modelcontextprotocol/client/ext/skills";
import { StdioClientTransport } from "@modelcontextprotocol/client/stdio";
import { fileURLToPath } from "node:url";

function startServer() {
  return new StdioClientTransport({
    command: process.execPath,
    args: [fileURLToPath(new URL("../dist/index.js", import.meta.url))],
    env: { PATH: process.env.PATH ?? "" },
    stderr: "pipe",
  });
}

function createClient(versionNegotiation: ClientOptions["versionNegotiation"]) {
  return new Client({ name: "skills-e2e", version: "1" }, { versionNegotiation });
}

// Catches a skill the server skipped at startup (it only warns), a skills folder missing from the built
// server's path, and a skill that tells the model to call a tool this server does not have.
test("a current client finds, verifies and can follow every skill", async () => {
  const client = createClient({ mode: "auto" });

  try {
    await client.connect(startServer());
    const skills = new SkillsClient(client);
    const listed = (await skills.list()).skills;

    expect(listed.map(({ uri }) => uri)).toEqual([
      "skill://position-sizing/SKILL.md",
      "skill://scaling-plan/SKILL.md",
    ]);

    const tools = new Set((await client.listTools()).tools.map(({ name }) => name));
    const files = await Promise.all(listed.map((skill) => skills.read(skill)));

    for (const file of files) {
      expect(file.verified).toBe(true);

      const named = [...(file.body ?? "").matchAll(/`([a-z]+(?:_[a-z]+)+)`/g)].map(
        ([, name]) => name,
      );

      expect(named).toContain("get_account");
      expect(named.filter((name) => !tools.has(name ?? ""))).toEqual([]);
    }
  } finally {
    await client.close();
  }
});

// Catches an upgrade that drops clients which only speak the 2025 protocol.
test("a 2025-era client still gets the tools", async () => {
  const client = createClient({ mode: "legacy" });

  try {
    await client.connect(startServer());
    expect(client.getNegotiatedProtocolVersion()).toBe("2025-11-25");
    expect((await client.listTools()).tools.map(({ name }) => name)).toContain("place_order");
  } finally {
    await client.close();
  }
});
