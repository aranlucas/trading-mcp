# Trading MCP

[![CI](https://github.com/aranlucas/trading-mcp/actions/workflows/ci.yml/badge.svg)](https://github.com/aranlucas/trading-mcp/actions/workflows/ci.yml)

Market research and trading tools through an MCP stdio server and a Hono REST
API, backed by a shared TypeScript core.

<p align="center">
  <img src="docs/images/readme-overview.svg" alt="MCP and REST clients share a core for market research and paper trading" width="100%" />
</p>

This is research infrastructure, not investment advice. Data can be delayed or
unavailable. Order tools can reach a real brokerage account only after two
explicit opt-ins (see [live trading](#live-trading)); keep paper trading
enabled until an explicit, separately reviewed safety policy exists. There is
no preview/execute policy yet. Every order is checked against per-order share
and dollar caps before it is sent, and submissions carry a client order ID so
an ambiguous result can be reconciled rather than replayed; see
[data contracts](docs/data-contracts.md#order-submission).

## Run locally

Use the Node version in [`.node-version`](.node-version) and the pnpm version pinned in
[`package.json`](package.json).

```bash
pnpm install --frozen-lockfile
pnpm build
```

[`.env.schema`](.env.schema) lists every variable. The `pnpm dev` commands check it
with [Varlock](https://varlock.dev) and get the keys from Infisical through
`devsecrets`, a script in the maintainer's homelab repo. Without it, set
`NO_DEVSECRETS=true` and put the keys in an ignored `.env.local`. The built servers
read only the process environment. Alpaca credentials are required for MCP quotes, technicals,
portfolio and orders, and for Alpaca-backed REST screening. The paper account
is the default; see [live trading](#live-trading) for the two-step opt-in. Keep
credentials out of source control.

REST screening defaults to keyless Yahoo data; set `SCREENER_PROVIDER=alpaca` to
use Alpaca. REST quote routes always use Yahoo. Polygon, Finnhub and FRED keys
unlock additional provider features. Telegram variables are only needed for
the optional notification script.

```bash
pnpm dev           # MCP stdio server
pnpm dev:screener  # REST server through Portless
```

The screener's development script uses [Portless](https://github.com/vercel-labs/portless)
with the name `screener.trading-mcp`. Startup reports the local URL; proxy and
TLS settings determine its scheme and port. For a direct local server after
building, run `pnpm --filter @trading/screener start` (default port `3000`,
overridden by `PORT`).

An MCP client can launch the built server with `node` and the absolute path to
`packages/mcp/dist/index.js`, supplying credentials in the child environment.
The stdio process uses the configured Alpaca account for broker-backed tools.
Client bearer tokens, OAuth scopes, discovery, and account linking are outside
this transport's contract. If Alpaca keys are missing or rejected, update the
child environment and restart the process. Keyless tools can still run. The
separate HTTP service exposes the screener REST API without application-level
authentication; browsers on other origins can read it only when listed in
`CORS_ALLOWED_ORIGINS` (comma-separated), and it allows same-origin only by default.
Stdout is reserved for the MCP protocol: the entrypoint routes console output to
stderr before loading other modules; see [architecture](ARCHITECTURE.md#runtime-boundaries).

## Live trading

Broker calls use the paper account unless both of these are set:

- `ALPACA_PAPER=false` (the exact string)
- `ALPACA_LIVE_TRADING_CONFIRM=yes` (the exact string)

Either one alone keeps the paper account and prints a warning on stderr; live
keys are then rejected by the paper endpoint, so no live order can be sent.
Account, portfolio, position and order tool results include `accountMode`
(`paper` or `live`).

Every order, in either mode, must stay within per-order caps that core
`placeOrder` enforces before contacting the broker:

| Variable                    | Default | Meaning                                    |
| --------------------------- | ------- | ------------------------------------------ |
| `ALPACA_MAX_ORDER_QTY`      | `100`   | Most shares one order may request          |
| `ALPACA_MAX_ORDER_NOTIONAL` | `1000`  | Largest estimated value of one order (USD) |

Invalid values fall back to the defaults with a stderr warning. The caps apply
to buys and sells, so closing a larger position takes several orders or a
higher cap. See [data contracts](docs/data-contracts.md#order-limits) for how an
order's value is estimated.

## API and design

The REST app is mounted at `/api`:

- `/api/` is a status check with no external calls.
- `/api/health` probes providers over the network; it is not an offline liveness check.
  Each server instance reuses a result for up to 30 seconds.
- `/api/openapi.json` describes quote, screening and signal routes.

Read [data contracts](docs/data-contracts.md) before consuming quotes, indicators,
or cancellation responses. [Architecture](ARCHITECTURE.md) explains the differing
provider paths and engineering prerequisites. The [product roadmap](ROADMAP.md)
sets proposed research-workflow priorities and acceptance criteria.

## Verification

```bash
pnpm run check
```

This builds the workspace once, then runs type checks, unit tests, the
end-to-end journeys, lint, format verification, Secretlint and Syncpack. It
leaves source files unchanged and takes about 15 seconds on a laptop with
dependencies installed. Standalone `pnpm typecheck` and `pnpm test` each build
first because workspace imports resolve through `@trading/core`'s `dist/`.

The journeys place, reconcile and cancel an order over real MCP stdio and scan
through a local REST server, using synthetic keys and in-process provider
fixtures: no browser, network or broker. To run only them, use
`pnpm build && pnpm test:e2e`.

CI runs the same checks plus one step that `check` leaves out because it needs
Docker and network access. Run it when you change the Dockerfile or
dependencies:

```bash
docker build -t trading-mcp:ci .
```

Default tests use mocks and fixtures without broker
credentials or real account/order operations. For a focused core transport run
with dependencies installed:

```bash
pnpm --filter @trading/core exec vitest run test/alpaca.transport.test.ts test/fred.provider.test.ts
```

Only run these opt-in checks when external requests are intended:

```bash
pnpm exec tsx packages/screener/src/scripts/run-backtest.ts
VERCEL_DEPLOY_URL=https://your-preview.vercel.app pnpm test:deployment
```

The backtest script is exploratory and requests live Yahoo historical data.
`test:deployment` enables read-only requests to the supplied HTTPS preview with
`RUN_DEPLOYMENT_E2E=1`. Direct Vitest invocations require the same exact `1` flag;
credentials or a URL alone do not enable them. Keep this flag out of default CI.

The [Dockerfile](Dockerfile) builds the REST service; `.dockerignore` excludes
local credentials, repository metadata and host build artifacts from the context.
