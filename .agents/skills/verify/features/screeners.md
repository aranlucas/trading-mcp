# Find stocks with a screen

An MCP client can ask for gainers, losers, oversold stocks, new highs and similar lists without any key. They come from Finviz.

## Sub-features

- Portable tool list
- A screen with results
- A screen that matches nothing
- A screen that Finviz refuses

## How to get to it (user POV)

Connect the MCP server in a client and ask, for example, "Which stocks are oversold?".

## Driving it with MCP Inspector

Preconditions: the [baseline](README.md#baseline-preconditions). `packages/mcp/e2e/market-fixture.ts` answers for Finviz: one oversold stock, no new highs, and 403 for every other screen.

List the tools on the real entrypoint. Expect exit 0 and `true`:

```sh
inspect --method tools/list --strict -- node packages/mcp/dist/index.js > "$EVIDENCE/tools.json"; echo "exit $?"
jq '[.result.tools[].name] | contains(["place_order", "get_oversold"])' "$EVIDENCE/tools.json"
```

Run a screen that has a result. Expect exit 0 and `AAA`, 12.5, 3.2, 1234567:

```sh
screen() { inspect --method tools/call --tool-name $1 -- node --import tsx packages/mcp/e2e/market-fixture.ts > "$EVIDENCE/$1.json"; echo "exit $?"; jq -r 'select(.result) | .result.content[0].text' "$EVIDENCE/$1.json"; }
screen get_oversold
```

Run one that matches nothing. Expect exit 0 and `[]`:

```sh
screen get_new_highs
```

Run two that are refused. Each exits 5 and says `Finviz refused the screener request (HTTP 403).`, not an empty list:

```sh
screen get_gainers; screen get_losers
```

Check that all four requests were sent. Expect `ta_oversold`, `ta_newhigh`, `ta_topgainers`, `ta_toplosers`:

```sh
grep 'market-fixture finviz.com' "$EVIDENCE/mcp-stderr.log"
```

## Gotchas

- Anything on stdout except protocol messages breaks MCP clients. Inspector then fails to parse the reply.
- With a Polygon key, gainers and losers come from Polygon first. This journey has no key.
- The fixture page is synthetic. It cannot show that Finviz changed its page.
