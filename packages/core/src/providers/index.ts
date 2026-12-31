import { LRUCache } from "lru-cache";
import { toPublicError } from "../lib/errors.js";
import { withTimeout } from "../lib/timeout.js";
import { finnhubProvider as finnhub } from "./finnhub.js";
import { finviz } from "./finviz.js";
import { fred } from "./fred.js";
import { polygon } from "./polygon.js";
import { yahoo } from "./yahoo.js";

export { normalizeYahooQuote } from "./yahoo.js";

export { INDICATORS } from "./fred.js";

export { finnhub, finviz, fred, polygon, yahoo };

export interface ProviderHealth {
  healthy: boolean;
  latencyMs?: number;
  error?: string;
}

export interface ProviderHealthStatus {
  status: "healthy" | "degraded" | "unhealthy";
  providers: Record<string, ProviderHealth>;
  timestamp: string;
}

// Each probe spends provider quota (Polygon's free tier allows 5 requests a minute) and REST
// exposes it publicly, so reuse a result briefly and let concurrent callers share one probe.
export function createHealthCheck(cacheTtlMs = 30_000): () => Promise<ProviderHealthStatus> {
  const cache = new LRUCache<"health", ProviderHealthStatus>({
    max: 1,
    ttl: cacheTtlMs,
    fetchMethod: () => probeProviderHealth(),
  });

  return () => cache.forceFetch("health");
}

export const checkProviderHealth = createHealthCheck();

async function probeProviderHealth(): Promise<ProviderHealthStatus> {
  const testSymbol = "AAPL";
  const healthCheckTimeoutMs = 3000;

  const check = async (fn: () => Promise<boolean>): Promise<ProviderHealth> => {
    const start = Date.now();

    try {
      const available = await withTimeout(fn(), healthCheckTimeoutMs);

      if (!available) {
        return {
          healthy: false,
          latencyMs: Date.now() - start,
          error: "Provider data unavailable",
        };
      }

      return { healthy: true, latencyMs: Date.now() - start };
    } catch (err) {
      return {
        healthy: false,
        latencyMs: Date.now() - start,
        error: toPublicError(err).message,
      };
    }
  };

  const notConfigured: ProviderHealth = { healthy: false, error: "Not configured" };

  const [yahooHealth, polygonHealth, finnhubHealth, fredHealth, finvizHealth] = await Promise.all([
    check(async () => Boolean(await yahoo.getQuoteNormalized(testSymbol))),
    polygon.isConfigured()
      ? check(async () => Boolean(await polygon.getPreviousClose(testSymbol)))
      : notConfigured,
    finnhub.isConfigured()
      ? check(async () => Boolean(await finnhub.getQuote(testSymbol)))
      : notConfigured,
    fred.isConfigured()
      ? check(async () => (await fred.getSeries("SP500", 1)).length > 0)
      : notConfigured,
    check(async () => Boolean(await finviz.getQuote(testSymbol))),
  ]);

  const providers = {
    yahoo: yahooHealth,
    polygon: polygonHealth,
    finnhub: finnhubHealth,
    fred: fredHealth,
    finviz: finvizHealth,
  };

  const healthyCount = Object.values(providers).filter((p) => p.healthy).length;
  const status = healthyCount >= 2 ? "healthy" : healthyCount >= 1 ? "degraded" : "unhealthy";

  return {
    status,
    providers,
    timestamp: new Date().toISOString(),
  };
}
