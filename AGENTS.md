# Repository guidance

Before finishing a change, run `pnpm run check` (about 15 seconds). It covers everything CI does except the container image (`docker build -t trading-mcp:ci .`, for Dockerfile or dependency changes) and contacts no live provider, broker or deployment. `run-backtest.ts` and `pnpm test:deployment` make external requests; run them only when that is intended, and keep `RUN_DEPLOYMENT_E2E` out of default CI.

For a focused pass, run `pnpm run typecheck && pnpm run test:built && pnpm run lint`. Type checking builds the workspace packages once. The other two commands reuse that output. A separate `pnpm test` builds again. If you run `pnpm run lint` on its own, run `pnpm build` first when the declarations in `packages/*/dist` are missing or stale.

## Order safety

- Live trading needs both `ALPACA_PAPER=false` and `ALPACA_LIVE_TRADING_CONFIRM=yes`. Core `placeOrder` enforces the share and dollar caps before contacting the broker, and refuses an order it cannot price.
- `place_order` requires an explicit `type`, rejects prices that don't match it, submits exactly once with a client order ID and never retries. Anything unclassified is `submit_unconfirmed`, never `submit_rejected`.
- After `submit_unconfirmed`, look the order up by client order ID. Retry only on `NOT_FOUND`, with the same ID.
- `cancel_order` acknowledges a request, not a cancellation. It does not poll, retry or place a replacement.

## Conventions

- Missing market data is `null`, never zero, and `retrievedAt` is never the price's as-of time. Reject a quote whose symbol does not match the request.
- MCP stdout carries only protocol messages; log to stderr.
- Before adding a script, use an existing tool's flag, config or plugin, a one-line package script, or a Vitest test. A custom script's first comment names the native option that could not cover it and why; test it and quote that comment in the PR.
- Use existing dependencies before writing general-purpose helpers. The PR explains a new library, or why one did not fit.
- Name the behavior and credible mistake a new test catches, with an independently justified expected result. Never delete or weaken a failing test to make the suite pass.
