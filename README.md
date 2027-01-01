# Trading MCP

[![CI](https://github.com/aranlucas/trading-mcp/actions/workflows/ci.yml/badge.svg)](https://github.com/aranlucas/trading-mcp/actions/workflows/ci.yml)

Market research and trading tools through an MCP stdio server and a Hono REST API, backed by a shared TypeScript core.

This is research infrastructure, not investment advice. Data can be delayed or unavailable. Keep paper trading enabled until an explicit, separately reviewed safety policy exists; there is no preview/execute policy yet.

![A dark blue prism refracts a beam across research papers and small counters.](docs/images/cover.jpg)

## Run locally

The MCP package declares `portless.proxy` as `false` because it exchanges messages
over standard input and output. Only the screener serves HTTP.

Use the Node version in [`.node-version`](.node-version) and the pnpm version in [`package.json`](package.json).

```bash
pnpm install --frozen-lockfile
pnpm build
pnpm dev           # MCP stdio server
pnpm dev:screener  # REST server through Portless; it prints the URL
pnpm run check     # everything CI runs except the Docker build
```

[`.env.schema`](.env.schema) lists every variable. The `pnpm dev` commands get keys from Infisical through Varlock's plugin, using a login in the macOS Keychain (set up in the maintainer's homelab repo). Without that login, set `NO_INFISICAL=true` and use an ignored `.env.local`. Built servers read only the process environment.

An MCP client launches the built server with `node /absolute/path/to/packages/mcp/dist/index.js`, with credentials in the child environment. Alpaca credentials are required for MCP quotes, technicals, portfolio and orders.

The server also offers [skills](packages/mcp/skills) through MCP's [Skills extension](https://modelcontextprotocol.io/extensions/skills/overview): `position-sizing` and `scaling-plan`. In Claude Code they appear under `/` as `<server name>:<skill>`. Clients without the extension get the tools only. To add one, create `packages/mcp/skills/<name>/SKILL.md` with the same `name` in its frontmatter, and list it in `packages/mcp/e2e/skills.e2e.ts`.

The REST API (`/api`, described at `/api/openapi.json`) uses keyless Yahoo data by default; `SCREENER_PROVIDER=alpaca` switches screening. It has no application-level authentication, and cross-origin browsers need `CORS_ALLOWED_ORIGINS`.

Open `/api/chart` for a daily candlestick chart with volume, moving averages and RSI. The address holds the symbol, range and any price levels, so it can be shared: `/api/chart?symbol=AAPL&range=1y&entry=230&stop=220&target=250`. Charts always use Yahoo data.

## Live trading

Broker calls use the paper account unless both `ALPACA_PAPER=false` and `ALPACA_LIVE_TRADING_CONFIRM=yes` are set, exactly. Either one alone keeps the paper account and prints a warning.

Every order, in either mode, must stay within these caps before the broker is contacted. Invalid values fall back to the defaults with a warning.

| Variable                    | Default | Meaning                                    |
| --------------------------- | ------- | ------------------------------------------ |
| `ALPACA_MAX_ORDER_QTY`      | `100`   | Most shares one order may request          |
| `ALPACA_MAX_ORDER_NOTIONAL` | `1000`  | Largest estimated value of one order (USD) |

Market orders are valued at the latest trade, which is an estimate. Use a buy limit order when the value must be bounded exactly.

If `place_order` returns `submit_unconfirmed`, the order may exist. Call `get_order_by_client_id` before anything else, and retry only if it returns `NOT_FOUND`, with the same `clientOrderId`. `cancel_requested` does not confirm cancellation; check `get_order`.
