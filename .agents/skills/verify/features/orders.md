# Place an order

An MCP client can place, look up and cancel stock orders through Alpaca. The paper account is the default, and every order is checked against caps before it is sent.

## Sub-features

- A limit order with a client order ID
- Refusals: contradictory prices, share cap, value cap, no price available
- Live mode only after two opt-ins
- A clear error without keys
- Look up, cancel and fill

## How to get to it (user POV)

Connect the MCP server in a client with Alpaca keys, then ask it to buy or sell a stock.

## Driving it with MCP Inspector

Preconditions: the [baseline](README.md#baseline-preconditions). `packages/mcp/e2e/broker-transport.ts` is the broker. It accepts one order only: buy 2 `TEST`, limit 100.

```sh
broker() { inspect --cwd packages/mcp --method tools/call --tool-name place_order --tool-args-json "$1" -e ALPACA_API_KEY=synthetic -e ALPACA_API_SECRET=synthetic "${@:2}" -- node --import tsx e2e/broker-fixture.ts; }
ORDER='{"symbol":"test","side":"buy","quantity":2,"type":"limit","limitPrice":100,"clientOrderId":"verify-1"}'
```

Place the order. Expect exit 0 and `["paper","TEST","verify-1","new"]`:

```sh
broker "$ORDER" > "$EVIDENCE/order.json"; echo "exit $?"
jq -c '.result.content[0].text | fromjson | [.accountMode, .symbol, .clientOrderId, .status]' "$EVIDENCE/order.json"
```

Place five bad orders. Each exits 5 with `submit_rejected`. The reasons are, in order: a limit price is required, a limit price is not allowed, 101 exceeds 100 shares, `$2000.00` exceeds `$1000`, and no latest price:

```sh
for change in 'del(.limitPrice)' '.type="market"' '.quantity=101 | .limitPrice=1' '.quantity=20' '.type="market" | del(.limitPrice)'; do
  broker "$(echo "$ORDER" | jq -c "$change")" > "$EVIDENCE/refused.json"; echo "exit $?"
  jq -r 'select(.result) | .result.content[0].text | fromjson | .status + ": " + .error.message' "$EVIDENCE/refused.json" | tee -a "$EVIDENCE/refused.txt"
done
```

Try live mode with one opt-in, then with both. The first says `paper` and `new`. The second says `live` and `submit_unconfirmed`, because the fixture blocks every address except the paper broker:

```sh
broker "$ORDER" -e ALPACA_PAPER=false | jq -r 'select(.result) | .result.content[0].text | fromjson | [.accountMode, .status] | @tsv'
broker "$ORDER" -e ALPACA_PAPER=false -e ALPACA_LIVE_TRADING_CONFIRM=yes | jq -r 'select(.result) | .result.content[0].text | fromjson | [.accountMode, .status] | @tsv'
```

Call a broker tool on the real entrypoint without keys. Expect exit 5 and a message that names `ALPACA_API_KEY`:

```sh
inspect --method tools/call --tool-name get_quote --tool-arg symbol=AAPL -- node packages/mcp/dist/index.js; echo "exit $?"
```

Run the journey that needs one long-lived process: submit, reconcile, cancel, fill. Two tests pass:

```sh
pnpm test:e2e > "$EVIDENCE/e2e.txt" 2>&1; echo "exit $?"; grep -E '✓|✗|Tests' "$EVIDENCE/e2e.txt"
```

## Gotchas

- Every Inspector call is a new process, so no order survives to the next call.
- Inspector does not pass your shell's `ALPACA_*` variables to the server. Only `-e` does.
- A changed wire format makes the fixture refuse the order.
