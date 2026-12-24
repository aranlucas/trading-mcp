# Screen stocks over REST

The screener serves the same market data as JSON over HTTP, for scripts and dashboards. It needs no key and has no sign-in.

## Sub-features

- Status check
- One quote, several quotes, an unknown symbol
- Scan by criteria
- Gainers and losers
- Price chart page and its data
- Invalid input
- No access for web pages on other origins

## How to get to it (user POV)

Start the screener and open `/api`. `/api/openapi.json` describes the other routes.

## Driving it with curl

Preconditions: the [baseline](README.md#baseline-preconditions). `packages/screener/e2e/market-fixture.ts` answers for Yahoo. It knows `AAPL` (105, up 5%) and `MSFT` (98, down 2%).

```sh
get() { curl -s -w ' %{http_code}\n' "$API/$1" | tee -a "$EVIDENCE/rest.txt"; }
post() { curl -s -w ' %{http_code}\n' -H 'content-type: application/json' -d "$2" "$API/$1" | tee -a "$EVIDENCE/rest.txt"; }
```

Get a quote in lower case. Expect 200, `AAPL` and 105. Then an unknown symbol: 404 `NOT_FOUND`. Then an invalid one: 400:

```sh
get quotes/aapl; get quotes/NOTREAL99; get quotes/a%20b
```

Ask for both kinds at once. Expect 200 with `AAPL` only:

```sh
post quotes/batch '{"symbols":["AAPL","NOTREAL99"]}'
```

Scan. Expect `AAPL` with a `minPrice` reason and no `MSFT`. Then send broken JSON: 400 `VALIDATION_ERROR`:

```sh
post screener/scan '{"symbols":["AAPL","MSFT"],"minPrice":100}'; post screener/scan '{'
```

Get the movers. `AAPL` is the only gainer and `MSFT` the only loser:

```sh
get 'screener/movers/gainers?limit=3'; get screener/movers/losers
```

Get the chart data. Expect 200 with `AAPL`, a last close of 105 and no missing `sma200`. Then an unknown symbol: 404. Then an unknown range: 400:

```sh
curl -s "$API/chart/data/aapl?range=1y" | jq -c '{symbol, bars: (.bars | length), last: .bars[-1].close, missing: ([.bars[] | select(.sma200 == null)] | length)}' | tee -a "$EVIDENCE/rest.txt"
get chart/data/NOTREAL99; curl -s -o /dev/null -w '%{http_code}\n' "$API/chart/data/aapl?range=9y"
```

Open `$API/chart?symbol=AAPL&range=1y&entry=105&stop=98&target=120` in a browser. Expect candles, three averages, volume and RSI panes, and lines at the three prices.

Ask as a web page on another origin. Expect `no CORS header`:

```sh
curl -sI -H 'Origin: https://evil.example' $API | grep -i access-control-allow-origin || echo "no CORS header"
```

Check what left the server. Every line is a `yahoo.com` address:

```sh
grep "^market-fixture" "$EVIDENCE/screener.log" | sort | uniq -c
```

## Gotchas

- `/api/health` probes real providers. In this run the fixture refuses them, so it is not a useful check.
- The fixture has price history for `AAPL` only. `pnpm test:e2e` covers a scan that uses moving averages.
