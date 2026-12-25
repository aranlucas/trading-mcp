---
name: verify
description: Verify trading-mcp by driving the built stdio server with the MCP Inspector CLI and the screener REST API with curl, against in-repo broker, Finviz and Yahoo fixtures. Use before shipping a change to MCP tools, order handling, providers or REST routes; skip for docs-only or test-only changes.
---

# Verify trading-mcp

`pnpm run check` covers the suites. This drives the two built servers as their clients do. The fixtures in `packages/*/e2e/*-fixture.ts` load the real entrypoint, replace `fetch` inside the process and refuse every other address, so nothing reaches a broker or a provider. Run everything from the repository root in one shell.

**Never run an order tool with real Alpaca keys, paper or live, without the user's explicit go-ahead.** Keep every key below synthetic. `pnpm dev` and `pnpm dev:screener` load real keys, so this skill calls Portless and the built servers directly.

## Launch

Two runs can share a machine: each has its own proxy, port and state folder. In one checkout, build once and then launch.

```sh
HUSKY=0 pnpm install --frozen-lockfile && pnpm build
RUN=$(mktemp -d) && : > "$RUN/.verify-run" || RUN=; EVIDENCE=${VERIFY_EVIDENCE:-$(mktemp -d)}; mkdir -p "$EVIDENCE"; echo "evidence: $EVIDENCE"
export PORTLESS_STATE_DIR=$RUN/portless PORTLESS_HTTPS=0 PORTLESS_SYNC_HOSTS=0
export PORTLESS_PORT=$(node -e 'const s=require("net").createServer().listen(0,"127.0.0.1",()=>{console.log(s.address().port);s.close()})')
portless() { node_modules/.bin/portless "$@"; }
# A clean environment keeps ALPACA_*, SCREENER_PROVIDER and other shell settings out of the server.
screener() { exec env -i PATH="$PATH" HOME="$RUN" PORTLESS_STATE_DIR="$PORTLESS_STATE_DIR" PORTLESS_PORT="$PORTLESS_PORT" PORTLESS_HTTPS=0 PORTLESS_SYNC_HOSTS=0 node_modules/.bin/portless run --no-worktree --name verify.trading-mcp node --import tsx packages/screener/e2e/market-fixture.ts; }
screener > "$EVIDENCE/screener.log" 2>&1 < /dev/null & SCREENER=$!
until grep -q 'API running at' "$EVIDENCE/screener.log" || ! kill -0 $SCREENER; do sleep 0.2; done
API=$(portless get verify.trading-mcp --no-worktree)/api
curl -sf --retry 20 --retry-delay 1 --retry-all-errors $API; echo
inspect() { npx -y @modelcontextprotocol/inspector@2.20.0 --cli --format json "$@" < /dev/null 2>> "$EVIDENCE/mcp-stderr.log"; }
```

Ready when `doctor` passes. The MCP server is a new process per call, so it needs no launch.

## Doctor

Read-only. Run it after launch, and again when a result looks odd. Stop at a `FAIL`.

```sh
doctor() {
  portless doctor > "$EVIDENCE/portless.txt" && echo "ok: proxy is ours" || echo "FAIL: proxy, read $EVIDENCE/portless.txt"
  portless list --json | jq -e --argjson pid $SCREENER '.routes | length == 1 and .[0].pid == $pid' > /dev/null && echo "ok: route is ours" || echo "FAIL: route"
  curl -s $API | grep -q '"name":"trading-screener"' && echo "ok: status" || echo "FAIL: status, read $EVIDENCE/screener.log"
  for p in core mcp screener; do [ -f packages/$p/dist/index.js ] && [ -z "$(find packages/$p/src packages/$p/package.json tsconfig.base.json pnpm-lock.yaml -newer packages/$p/dist/index.js)" ] && echo "ok: $p build" || echo "FAIL: $p build is missing or older than its source"; done
  echo "source: $(git rev-parse --short HEAD), $(git status --short | wc -l | tr -d ' ') uncommitted files, node $(node --version)"
}
doctor
```

After a rebuild, restart the screener: it keeps the old code in memory.

## Drive

Follow the [feature files](features/README.md). Run the ones your change touches, or all of them before a release. Inspector exits 0 on success, 5 when a tool returns an error and 6 when `--strict` finds an unportable schema.

## Evidence

Everything goes to `$EVIDENCE`, outside the repository: tool results, `mcp-stderr.log` and `screener.log`. Each request that a server tried to send is a `market-fixture` line in those logs, so they also show what was not sent.

## Clean up

```sh
kill $SCREENER; wait $SCREENER
portless list --json | jq -e '.routes == []' > /dev/null && echo "no routes left"
[ -s "$PORTLESS_STATE_DIR/proxy.pid" ] && portless proxy stop
[ -f "${RUN:?}/.verify-run" ] && rm -rf "$RUN"
ls "$EVIDENCE"; echo "evidence kept: $EVIDENCE"
```

`wait` returns 143, because the server ends on the signal.

## Report

Give each command, its exit code or status and the output that proves the change. Say that the broker, Finviz and Yahoo were fixtures. Live provider data, the container image and the deployed API are not covered.
