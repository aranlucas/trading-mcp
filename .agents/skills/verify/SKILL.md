---
name: verify
description: Verify trading-mcp by driving the built stdio server with the MCP Inspector CLI and the screener REST API with curl, against in-repo broker, Finviz and Yahoo fixtures. Use before shipping a change to MCP tools, order handling, providers or REST routes; skip for docs-only or test-only changes.
---

# Verify trading-mcp

`pnpm run check` covers the suites. This drives the two built servers as their clients do. The fixtures in `packages/*/e2e/*-fixture.ts` load the real entrypoint, replace `fetch` inside the process and refuse every other address, so nothing reaches a broker or a provider. Run everything from the repository root in one shell.

**Never run an order tool with real Alpaca keys, paper or live, without the user's explicit go-ahead.** Keep every key below synthetic. `pnpm dev` and `pnpm dev:screener` load real keys, so this skill calls Portless and the built servers directly.

## Launch

Two runs can share a machine: each has its own proxy, port and state folder. In one checkout, build once and then launch. Keep the proxy in the foreground as a separate shell job so cleanup can verify both PIDs.

```sh
HUSKY=0 pnpm install --frozen-lockfile && pnpm build
setup() {
  RUN= EVIDENCE= RUN_KEY=
  RUN=$(mktemp -d) && [ -n "$RUN" ] && RUN=$(cd "$RUN" && pwd -P) || return 1
  EVIDENCE=${VERIFY_EVIDENCE:-$(mktemp -d)} && [ -n "$EVIDENCE" ] && [ ! -L "$EVIDENCE" ] &&
    mkdir -p "$EVIDENCE" && EVIDENCE=$(cd "$EVIDENCE" && pwd -P) || return 1
  case "$EVIDENCE/" in "$RUN/"*|"$(pwd -P)/"*) return 1;; esac
  RUN_KEY=$(openssl rand -hex 16) && [ -n "$RUN_KEY" ] && mkdir "$RUN/home"
}
stamp() { printf '%s\n' "$RUN_KEY" "$$" "$PWD" "$RUN" "$EVIDENCE" "$PROXY" "$SCREENER" "$PORTLESS_STATE_DIR" "$PORTLESS_PORT" "$UPSTREAM"; }
valid() {
  [ -n "$RUN_KEY" ] && [ -d "$RUN" ] && [ -d "$EVIDENCE" ] &&
    [ "$(cd "$RUN" && pwd -P)" = "$RUN" ] && [ "$(cd "$EVIDENCE" && pwd -P)" = "$EVIDENCE" ] &&
    [ -f "$RUN/.verify-run" ] && [ ! -L "$RUN/.verify-run" ] && stamp | cmp -s - "$RUN/.verify-run"
}
owned() {
  valid || return 1
  node - "$$" "$RUN/.verify-run" "$1" <<'JS'
const [, , shell, marker, pid] = process.argv
const read = (cmd, ...args) => require("child_process").execFileSync(cmd, args, {encoding:"utf8"})
const ids = [shell, String(process.pid)]
if (!/^[1-9][0-9]*$/.test(pid)) process.exit(1)
try { process.kill(+pid, 0); ids.push(pid) } catch (e) { if (e.code !== "ESRCH") throw e }
const tree = read("ps", "-p", ids.join(","), "-o", "pid=,ppid=").trim().split("\n").map(row => row.trim().split(/\s+/))
const files = read("lsof", "-nP", "-a", "-p", ids.join(","), "-d", "cwd,8", "-Fpfn").split(/^p/m)
for (const id of ids) {
  const info = files.find(row => row.startsWith(id+"\n"))
  if (!tree.some(([p,parent]) => p === id && (id !== pid || parent === shell)) ||
      !info?.includes("fcwd\nn"+process.cwd()+"\n") || (id === pid && !info.includes("f8\nn"+marker+"\n"))) process.exit(1)
}
if (ids.length === 2) process.exit(3)
JS
}
stopped() { owned "$1" && return 1; [ "$?" = 3 ]; }
stop_owned() {
  if owned "$1"; then kill "$1" || return 1; wait "$1" || :; else [ "$?" = 3 ] || return 1; fi
  stopped "$1"
}
free_ports() {
  node -e 'for (const port of process.argv.slice(1)) {
    const s=require("net").createServer().listen(+port,"127.0.0.1",()=>s.close())
  }' "$@"
}
freeport() { node -e 'const s=require("net").createServer().listen(0,"127.0.0.1",()=>{console.log(s.address().port);s.close()})'; }
portless() { HOME="$RUN" node_modules/.bin/portless "$@"; }
proxy_ok() {
  local report
  owned "$PROXY" && report=$(portless doctor) && grep -Fq "PID file points to the responding proxy process: $PROXY" <<< "$report"
}
launch() {
  setup && PORTLESS_PORT=$(freeport) && UPSTREAM=$(freeport) && [ -n "$PORTLESS_PORT" ] && [ -n "$UPSTREAM" ] &&
    [ "$UPSTREAM" != "$PORTLESS_PORT" ] && touch "$RUN/.verify-run" || return 1
  export PORTLESS_STATE_DIR="$RUN/portless" PORTLESS_PORT PORTLESS_HTTPS=0 PORTLESS_SYNC_HOSTS=0
  SCREENER=pending
  HOME="$RUN" node_modules/.bin/portless proxy start --foreground -p "$PORTLESS_PORT" 8< "$RUN/.verify-run" > "$EVIDENCE/proxy.log" 2>&1 < /dev/null & PROXY=$!
  stamp > "$RUN/.verify-run" || return 1
  for n in {1..30}; do proxy_ok && break; sleep 0.2; done
  proxy_ok || return 1
  env -i PATH="$PATH" HOME="$RUN" PORTLESS_STATE_DIR="$PORTLESS_STATE_DIR" PORTLESS_PORT="$PORTLESS_PORT" PORTLESS_HTTPS=0 PORTLESS_SYNC_HOSTS=0 \
    node_modules/.bin/portless run --no-worktree --name verify.trading-mcp --app-port "$UPSTREAM" node --import tsx packages/screener/e2e/market-fixture.ts \
    8< "$RUN/.verify-run" > "$EVIDENCE/screener.log" 2>&1 < /dev/null & SCREENER=$!
  stamp > "$RUN/.verify-run" || return 1
  for n in {1..100}; do grep -q 'API running at' "$EVIDENCE/screener.log" && break; sleep 0.2; done
  grep -q 'API running at' "$EVIDENCE/screener.log" && owned "$SCREENER" && API=$(portless get verify.trading-mcp --no-worktree) && API=$API/api && curl -sf -m 10 "$API"
}
inspect() { npx -y @modelcontextprotocol/inspector@2.20.0 --cli --format json "$@" < /dev/null 2>> "$EVIDENCE/mcp-stderr.log"; }
launch
```

Ready when `doctor` passes. The MCP server is a new process per call, so it needs no launch.

## Doctor

Read-only. Run it after launch, and again when a result looks odd. Stop at a `FAIL`.

```sh
doctor() {
  local routes newer response
  proxy_ok && owned "$SCREENER" && routes=$(portless list --json) &&
    jq -e --argjson pid "$SCREENER" '.routes | length == 1 and .[0].pid == $pid' <<< "$routes" &&
    response=$(curl -sf -m 10 "$API") && grep -q '"name":"trading-screener"' <<< "$response" || { echo "FAIL: proxy, route or status"; return 1; }
  for p in core mcp screener; do
    [ -f "packages/$p/dist/index.js" ] &&
      newer=$(find "packages/$p/src" "packages/$p/package.json" tsconfig.base.json pnpm-lock.yaml -newer "packages/$p/dist/index.js") &&
      [ -z "$newer" ] && echo "ok: $p build" || { echo "FAIL: $p build is missing or older than its source"; return 1; }
  done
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

Use the launch shell. A failed check leaves the run for inspection. The server inherits the marker on descriptor 8. Check it and the parent before sending a signal. Only a missing PID (status 3 here) counts as stopped.

```sh
cleanup() {
  local routes
  valid && [ ! -L "$PORTLESS_STATE_DIR" ] && [ ! -L "$PORTLESS_STATE_DIR/proxy.pid" ] || return 1
  if owned "$PROXY"; then
    if [ "$SCREENER" != pending ]; then proxy_ok || return 1; fi
  else [ "$?" = 3 ] && free_ports "$PORTLESS_PORT" || return 1; fi
  if [ -e "$PORTLESS_STATE_DIR/proxy.pid" ]; then
    [ "$(cat "$PORTLESS_STATE_DIR/proxy.pid")" = "$PROXY" ] || return 1
  fi
  routes=$(portless list --json) && jq -e --arg pid "$SCREENER" '.routes == [] or (.routes | length == 1 and (.[0].pid|tostring) == $pid)' <<< "$routes" || return 1
  if [ "$SCREENER" != pending ]; then stop_owned "$SCREENER" || return 1; fi
  routes=$(portless list --json) && jq -e '.routes == []' <<< "$routes" && free_ports "$UPSTREAM" || return 1
  stop_owned "$PROXY" && free_ports "$PORTLESS_PORT" "$UPSTREAM" || return 1
  valid && rm -rf "${RUN:?}" && [ -d "$EVIDENCE" ] && echo "evidence: $EVIDENCE"
}
cleanup
```

## Report

Give each command, its exit code or status and the output that proves the change. Say that the broker, Finviz and Yahoo were fixtures. Live provider data, the container image and the deployed API are not covered.
