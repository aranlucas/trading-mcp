// Native runner configuration cannot replace Yahoo inside the server process; preload a controlled transport before the real entrypoint.
const quotes = new Map([
  ["AAPL", { change: 5, price: 105 }],
  ["MSFT", { change: -2, price: 98 }],
]);

// The Yahoo client rejects a quote that lacks any of these.
const required = {
  quoteType: "EQUITY",
  language: "en-US",
  region: "US",
  triggerable: true,
  tradeable: false,
  marketState: "CLOSED",
  market: "us_market",
  exchange: "NMS",
  fullExchangeName: "NasdaqGS",
  exchangeTimezoneName: "America/New_York",
  exchangeTimezoneShortName: "EST",
  gmtOffSetMilliseconds: -18000000,
  exchangeDataDelayedBy: 0,
  sourceInterval: 15,
  esgPopulated: false,
};

function yahooResponse({ hostname, pathname, searchParams }: URL): Response {
  if (hostname === "finance.yahoo.com") {
    const headers = { "set-cookie": "A1=fixture; Domain=.yahoo.com; Path=/; Max-Age=3600" };

    return new Response("", { headers });
  }

  if (pathname === "/v1/test/getcrumb") {
    return new Response("fixture-crumb");
  }

  if (pathname !== "/v7/finance/quote") {
    throw new Error("No such endpoint in this fixture");
  }

  // Yahoo leaves an unknown symbol out of the result.
  const result = (searchParams.get("symbols") ?? "").split(",").flatMap((symbol) => {
    const quote = quotes.get(symbol);

    return quote === undefined
      ? []
      : [
          {
            ...required,
            symbol,
            regularMarketPrice: quote.price,
            regularMarketPreviousClose: 100,
            regularMarketChange: quote.change,
            regularMarketChangePercent: quote.change,
            regularMarketVolume: 1000,
            regularMarketTime: 1772485200,
          },
        ];
  });

  return Response.json({ quoteResponse: { result, error: null } });
}

globalThis.fetch = (input) =>
  new Promise((resolve) => {
    const url = new URL(input instanceof Request ? input.url : input);
    process.stderr.write(`market-fixture ${url.hostname}${url.pathname}\n`);

    if (!url.hostname.endsWith("yahoo.com")) {
      throw new Error("External network is forbidden in this fixture");
    }

    resolve(yahooResponse(url));
  });

await import("../dist/index.js");
