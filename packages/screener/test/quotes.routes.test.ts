import { beforeEach, describe, expect, it, vi } from "vitest";

import { app } from "@/app.js";
import { createQuotesRoutes } from "@/routes/quotes.js";
import type { YahooMarketDataSource } from "@/services/market-data.js";

const yahooMock = {
  getQuote: vi.fn<YahooMarketDataSource["getQuote"]>(),
  getQuotes: vi.fn<YahooMarketDataSource["getQuotes"]>(),
  getHistory: vi.fn<YahooMarketDataSource["getHistory"]>(),
};

const quotesRoutes = createQuotesRoutes(yahooMock);

describe("quotesRoutes", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.useRealTimers();
  });

  it("GET /:symbol uppercases and returns quote", async () => {
    yahooMock.getQuote.mockResolvedValueOnce({ symbol: "AAPL", regularMarketPrice: 123.45 });

    const res = await quotesRoutes.request("http://test/aapl");

    expect(res.status).toBe(200);
    expect(yahooMock.getQuote).toHaveBeenCalledWith("AAPL");
    await expect(res.json()).resolves.toEqual({ symbol: "AAPL", regularMarketPrice: 123.45 });
  });

  it("GET /:symbol rejects invalid symbols", async () => {
    const res = await quotesRoutes.request("http://test/aa!pl");
    expect(res.status).toBe(400);
  });

  it.each(["a%20b", "aapl/bars?limit=0"])(
    "returns the public validation error without Zod details for %s",
    async (path) => {
      const res = await quotesRoutes.request(`/${path}`);

      expect(yahooMock.getQuote).not.toHaveBeenCalled();
      expect(yahooMock.getHistory).not.toHaveBeenCalled();

      expect(res.status).toBe(400);
      await expect(res.json()).resolves.toEqual({
        error: "Invalid request",
        code: "VALIDATION_ERROR",
      });
    },
  );

  it("GET /:symbol answers 404 when Yahoo has no such symbol", async () => {
    // Use the real Yahoo client: how it represents an unknown symbol is what broke this route.
    const yahooFetch = vi.fn<typeof fetch>((input) => {
      const { hostname, pathname, searchParams } = new URL(
        input instanceof Request ? input.url : input,
      );

      if (hostname === "finance.yahoo.com") {
        const headers = { "set-cookie": "A1=test; Domain=.yahoo.com; Path=/; Max-Age=3600" };

        return Promise.resolve(new Response("", { headers }));
      }

      if (pathname === "/v1/test/getcrumb") {
        return Promise.resolve(new Response("crumb"));
      }

      expect(searchParams.get("symbols")).toBe("NOTREAL99");

      return Promise.resolve(Response.json({ quoteResponse: { result: [], error: null } }));
    });

    vi.stubGlobal("fetch", yahooFetch);

    const res = await app.request("http://test/api/quotes/notreal99");

    expect(res.status).toBe(404);
    await expect(res.json()).resolves.toEqual({
      error: "No quote found for NOTREAL99",
      code: "NOT_FOUND",
    });
    vi.unstubAllGlobals();
  });

  it("POST /batch uppercases symbols and returns quotes", async () => {
    yahooMock.getQuotes.mockResolvedValueOnce([{ symbol: "AAPL" }, { symbol: "MSFT" }]);

    const res = await quotesRoutes.request("http://test/batch", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ symbols: ["aapl", "msft"] }),
    });

    expect(res.status).toBe(200);
    expect(yahooMock.getQuotes).toHaveBeenCalledWith(["AAPL", "MSFT"]);
    await expect(res.json()).resolves.toEqual([{ symbol: "AAPL" }, { symbol: "MSFT" }]);
  });

  it("GET /:symbol/bars uses limit to compute history start date", async () => {
    yahooMock.getHistory.mockResolvedValueOnce({ quotes: [] });

    vi.useFakeTimers();
    const frozen = new Date("2024-02-01T12:00:00.000Z");
    vi.setSystemTime(frozen);

    const res = await quotesRoutes.request("http://test/aapl/bars?limit=10");

    expect(res.status).toBe(200);
    expect(yahooMock.getHistory).toHaveBeenCalledTimes(1);
    expect(yahooMock.getHistory.mock.calls[0]?.[0]).toBe("AAPL");

    const start = yahooMock.getHistory.mock.calls[0]?.[1];
    expect(start).toBeInstanceOf(Date);
    expect(start?.toISOString()).toBe("2024-01-22T12:00:00.000Z");
  });
});
