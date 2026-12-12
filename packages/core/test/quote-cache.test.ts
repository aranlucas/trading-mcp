import { afterEach, expect, it, vi } from "vitest";
import { getCached, quoteCache } from "@/lib/cache.js";
import { QuoteSchema } from "@/lib/quote.js";
import { TimeoutError, withTimeout } from "@/lib/timeout.js";
import type { Quote } from "@/types/index.js";

afterEach(() => {
  quoteCache.clear();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

it("keeps the original quote only for explicit stale reads after a refresh timeout", async () => {
  vi.useFakeTimers({ now: new Date("2025-01-02T12:00:00Z") });
  vi.spyOn(quoteCache.perf, "now").mockImplementation(() => Date.now());

  const quote = QuoteSchema.parse({
    symbol: "TEST",
    price: 42,
    source: "yahoo",
    kind: "market_snapshot",
    timestamp: "2025-01-02T11:59:30.000Z",
    retrievedAt: new Date().toISOString(),
  });

  quoteCache.set("TEST", quote);

  await vi.advanceTimersByTimeAsync(5001);
  const provider = Promise.withResolvers<Quote>();
  const refresh = getCached(quoteCache, "TEST", () => withTimeout(provider.promise, 100));
  await Promise.all([
    expect(refresh).rejects.toBeInstanceOf(TimeoutError),
    vi.advanceTimersByTimeAsync(100),
  ]);

  expect(quoteCache.get("TEST")).toBeUndefined();
  expect(quoteCache.peek("TEST", { allowStale: true })).toMatchObject({
    price: 42,
    timestamp: "2025-01-02T11:59:30.000Z",
    retrievedAt: "2025-01-02T12:00:00.000Z",
  });
});
