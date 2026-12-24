# Use the server's skills

The MCP server offers written procedures, such as position sizing, through MCP's Skills extension. A client that supports it shows them next to its own skills.

## Sub-features

- Valid skill list
- Reading one skill
- The same tools for clients without the extension

## How to get to it (user POV)

Connect the MCP server in Claude Code, type `/`, and pick `<server name>:position-sizing`. Or ask "How many shares should I buy?".

## Driving it with MCP Inspector

Preconditions: the [baseline](README.md#baseline-preconditions). No key is needed.

List the skills and run Inspector's conformance checks. Expect exit 0 and one passing report per folder in `packages/mcp/skills`:

```sh
inspect --method skills/list --verify -- node packages/mcp/dist/index.js | tee "$EVIDENCE/skills.json"; echo "exit $?"
```

Read one. Expect exit 0 and the text of `packages/mcp/skills/position-sizing/SKILL.md`:

```sh
inspect --method resources/read --uri skill://position-sizing/SKILL.md -- node packages/mcp/dist/index.js | jq -j '.result.contents[0].text' | diff - packages/mcp/skills/position-sizing/SKILL.md && echo "same text"
```

## Gotchas

- A malformed skill is skipped with a warning in `mcp-stderr.log`, and the tools still work. A short list means a bad skill, not a missing feature.
- Claude Code shows MCP skills in interactive sessions only, not with `claude -p`.
