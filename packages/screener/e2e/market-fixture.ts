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

const DAY = 86_400;

const wave = (i: number) => 100 + i / 20 + 8 * Math.sin(i / 23) + 3 * Math.sin(i / 3.7);

// 800 weekday sessions of a repeatable wave that ends at AAPL's quoted price, opening at 14:30 UTC.
function priceHistory() {
  const today = Math.floor(Date.now() / 1000 / DAY) * DAY + 52_200;

  const timestamp = Array.from({ length: 1120 }, (_, i) => today - (1120 - i) * DAY).filter(
    (time) => ![0, 6].includes(new Date(time * 1000).getUTCDay()),
  );

  const shift = 105 - wave(timestamp.length - 1);
  const close = timestamp.map((_, i) => wave(i) + shift);
  const open = close.map((price, i) => close[i - 1] ?? price);

  const session = {
    timezone: "EST",
    start: today,
    end: today + 23_400,
    gmtoffset: -18000,
  };

  return {
    meta: {
      currency: "USD",
      symbol: "AAPL",
      exchangeName: "NMS",
      instrumentType: "EQUITY",
      firstTradeDate: 345479400,
      regularMarketTime: 1772485200,
      gmtoffset: -18000,
      timezone: "EST",
      exchangeTimezoneName: "America/New_York",
      regularMarketPrice: 105,
      priceHint: 2,
      currentTradingPeriod: { pre: session, regular: session, post: session },
      dataGranularity: "1d",
      range: "",
      validRanges: ["1d"],
    },
    timestamp,
    indicators: {
      quote: [
        {
          open,
          close,
          high: close.map((price, i) => Math.max(price, open[i] ?? price) + 1),
          low: close.map((price, i) => Math.min(price, open[i] ?? price) - 1),
          volume: close.map((_, i) => 1_000_000 + Math.round(400_000 * Math.sin(i / 2))),
        },
      ],
    },
  };
}

function yahooResponse({ hostname, pathname, searchParams }: URL): Response {
  if (hostname === "finance.yahoo.com") {
    const headers = { "set-cookie": "A1=fixture; Domain=.yahoo.com; Path=/; Max-Age=3600" };

    return new Response("", { headers });
  }

  if (pathname === "/v1/test/getcrumb") {
    return new Response("fixture-crumb");
  }

  if (pathname === "/v8/finance/chart/AAPL") {
    return Response.json({ chart: { result: [priceHistory()], error: null } });
  }

  if (pathname.startsWith("/v8/finance/chart/")) {
    const error = { code: "Not Found", description: "No data found, symbol may be delisted" };

    return Response.json({ chart: { result: null, error } }, { status: 404 });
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
