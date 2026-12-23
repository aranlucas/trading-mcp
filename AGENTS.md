# Repository guidance

Read [data contracts](docs/data-contracts.md) when changing provider adapters,
quote consumers, indicators or order tools. Read [architecture](ARCHITECTURE.md)
when changing provider selection, startup, logging or trading policy. Setup and
verification commands live in [README](README.md#verification).

Before finishing a change, run `pnpm run check` (about 15 seconds). It covers
everything CI does except the container image; it does not contact live providers,
a broker or a deployment.

## Scripts: native first

Before adding a script or a package command that runs one, use the first rung
that works:

1. A flag or subcommand of an existing tool.
2. Declarative tool configuration.
3. A maintained plugin for that tool.
4. A one-line package script invoking a native command.
5. A test in the existing Vitest runner for assertions.
6. Custom code only for repository-specific behavior: its first comment names
   the native rung that could not cover it and why. Cover it in Vitest and quote
   that comment in the PR.

## Libraries first

Use existing dependencies before writing general-purpose helpers: Zod for
provider payloads and MCP inputs, Bottleneck for provider rate limiting,
`lru-cache` for bounded caching, and Pino for structured logging. Before adding a
library, verify active maintenance, adoption, types and stack compatibility.
Explain the choice in the PR; if custom code replaces a library's capability,
name the library and why it did not fit.

## Tests

Before adding a test, name the specific behavior, a credible mistake it catches,
and an independently justified expected result. Protect observable contracts.
Prefer small, fast, deterministic tests with failures that show what broke. Use
integration or end-to-end tests for interactions isolated tests cannot establish.
Keep implementation logic out of assertions and mocks. Retain checks with
distinct behavioral value and remove temporary scaffolding. Never delete or
weaken a failing test to make the suite pass.
