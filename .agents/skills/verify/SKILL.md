---
name: verify
description: Verify trading-mcp by driving the built stdio server with the MCP Inspector CLI against the in-repo broker fixture, and the screener REST API with curl. Use before shipping a change to MCP tools, order handling, providers or REST routes; skip for docs-only or test-only changes.
---

# Verify trading-mcp

`pnpm run check` covers the suites. This drives the two built servers as their clients do. Orders go only to `packages/mcp/e2e/broker-fixture.ts`, which answers in process and refuses every address except the paper broker. Run everything from the repository root in one shell.

**Never run an order tool with real Alpaca keys, paper or live, without the user's explicit go-ahead.** The Inspector does not pass your shell's `ALPACA_*` variables to the server, so keep every key in the commands below synthetic. `pnpm dev` loads real keys; do not use it here.

## Launch

```sh
pnpm install --frozen-lockfile && pnpm build
OUT=$(mktemp -d)
PORT=3917 node packages/screener/dist/index.js > $OUT/screener.log 2>&1 & SCREENER=$!
curl -s --retry 20 --retry-delay 1 --retry-connrefused http://127.0.0.1:3917/api
API=http://127.0.0.1:3917/api
inspect() { npx -y @modelcontextprotocol/inspector@2.20.0 --cli --format json "$@"; }
# Fixture broker: every call is a new process, so no order survives to the next call.
broker() { inspect --cwd packages/mcp --method tools/call --tool-name "$1" --tool-args-json "$2" -e ALPACA_API_KEY=synthetic -e ALPACA_API_SECRET=synthetic "${@:3}" -- node --import tsx e2e/broker-fixture.ts; }
# Real entrypoint without keys: broker tools refuse, keyless tools reach live providers.
keyless() { inspect "$@" -- node packages/mcp/dist/index.js; }
```

Ready when curl prints `{"name":"trading-screener",...,"status":"ok"}`. The stdio server starts per call and logs `Trading MCP server running on stdio` to stderr.

## Drive the MCP server

1. `keyless --method tools/list --strict` exits **0** and lists `place_order`. Anything but JSON on stdout means a log line leaked into the protocol.
2. `broker place_order '{"symbol":"test","side":"buy","quantity":2,"type":"limit","limitPrice":100,"clientOrderId":"verify-1"}'` returns `accountMode` `paper`, symbol `TEST`, `clientOrderId` `verify-1`, status `new`. The fixture accepts only this order; a changed wire format makes it fail.
3. `pnpm test:e2e` runs the stateful journey: submit, reconcile by client ID, cancel, fill.
4. Without keys, `keyless --method tools/call --tool-name get_quote --tool-arg symbol=AAPL` exits **5** and names the missing variables.

Try to break an order. Each exits **5** with `submit_rejected` and its reason:

- `limit` without `limitPrice`, or `market` with one.
- `quantity` 101 at `limitPrice` 1 (share cap); `quantity` 20 at 100 (`$2000.00` over the $1000 cap).
- `type` `market`: the fixture has no price feed, so the value cap cannot be checked and nothing is submitted.

Then the live opt-in. The order from step 2 plus `-e ALPACA_PAPER=false` must still say `paper`. Adding `-e ALPACA_LIVE_TRADING_CONFIRM=yes` says `live`, and the fixture blocks the request, giving `submit_unconfirmed`.

Call the tool you changed. Keyless tools such as `search_symbols` use live Yahoo or Finviz data. An empty list from a screener tool (`get_gainers`, `get_oversold`) is not proof: the Finviz provider returns `[]` when Finviz blocks the request.

## Drive the REST API

```sh
curl -s -w ' %{http_code}\n' -X POST -H 'content-type: application/json' -d '{' $API/screener/scan
curl -s -w ' %{http_code}\n' -X POST -H 'content-type: application/json' -d '{"symbols":["AAPL"],"minPrice":1}' $API/screener/scan
curl -s -w ' %{http_code}\n' $API/quotes/a%20b
curl -s -w ' %{http_code}\n' "$API/screener/movers/gainers?limit=3"
curl -sI -H 'Origin: https://evil.example' $API | grep -i access-control-allow-origin
```

Expect 400 `VALIDATION_ERROR`; 200 with `AAPL` and a `minPrice` reason; 400; 200 with three movers; and no output from the last one. The two 200s use live Yahoo data. Offline, `pnpm test:e2e` covers the scan with fixtures.

## Clean up

```sh
kill $SCREENER; rm -rf $OUT .e2e
```

## Report

Give each command, its exit code or status and the output that proves the change. State that the broker was the fixture and which results came from live providers. If a server failed to start, quote its stderr or `$OUT/screener.log`.
