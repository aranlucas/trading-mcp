# Feature map

| File | Covers |
| --- | --- |
| [orders.md](orders.md) | Placing an order, order limits, paper and live mode, missing keys |
| [screeners.md](screeners.md) | MCP tool list, Finviz screens, an empty screen, a refused one |
| [skills.md](skills.md) | Listing and reading the skills the MCP server offers |
| [rest-api.md](rest-api.md) | Status, quotes, scan, movers, invalid input, cross-origin access |

## Baseline preconditions

- `SKILL.md` Launch has run, `doctor` shows no `FAIL`, and its helpers are defined in this shell.
- No real `ALPACA_*` value appears in any command.
- Files can run in any order.

## Proof rules

- An empty list proves nothing alone. Check the `market-fixture` line that shows which request was sent.
- For a refusal, check the exit code or status and the reason.
- For an order, read `accountMode`, not only the status.
