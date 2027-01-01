import { afterEach, describe, expect, it, vi } from "vitest";
import { finviz } from "@/providers/finviz.js";

type Cells = { price: string; change: string; volume: string };

// Synthetic row in the overview layout: No., Ticker, Company, Sector, Industry, Country,
// Market Cap, P/E, Price, Change, Volume.
function row(symbol: string, { price, change, volume }: Cells): string {
  const link = (content: string) =>
    `<td><a href="quote.ashx?t=${symbol}" class="tab-link">${content}</a></td>`;

  const cells = ["1", symbol, `${symbol} Inc`, "Tech", "Software", "USA", "1.50B", "20.10"];

  return `<tr class="styled-row">${[...cells, price, change, volume].map(link).join("")}</tr>`;
}

function stubScreen(...rows: string[]): void {
  vi.stubGlobal(
    "fetch",
    vi.fn<typeof fetch>().mockResolvedValue(new Response(`<table>${rows.join("")}</table>`)),
  );
}

afterEach(() => vi.unstubAllGlobals());

it("keeps reported Finviz screen values, including real zeroes", async () => {
  stubScreen(
    row("AAA", {
      price: '<span class="is-positive">12.50</span>',
      change: '<span class="is-positive">3.20%</span>',
      volume: "1,234,567",
    }),
    row("BBB", { price: '<span class="is-negative">8.00</span>', change: "0.00%", volume: "0" }),
  );

  expect(await finviz.getOversold()).toEqual([
    {
      symbol: "AAA",
      company: "AAA Inc",
      price: 12.5,
      changePercent: 3.2,
      volume: 1234567,
      marketCap: "1.50B",
    },
    {
      symbol: "BBB",
      company: "BBB Inc",
      price: 8,
      changePercent: 0,
      volume: 0,
      marketCap: "1.50B",
    },
  ]);
});

it("leaves out Finviz screen values it cannot read instead of reporting zero", async () => {
  stubScreen(row("AAA", { price: "-", change: "-", volume: "-" }));

  const [result] = await finviz.getOversold();

  expect(result).toMatchObject({ symbol: "AAA", company: "AAA Inc", marketCap: "1.50B" });
  expect(result?.price).toBeUndefined();
  expect(result?.changePercent).toBeUndefined();
  expect(result?.volume).toBeUndefined();
});

describe("Finviz screen failures", () => {
  const screens = [
    ["gainers", () => finviz.getGainers()],
    ["losers", () => finviz.getLosers()],
    ["oversold", () => finviz.getOversold()],
    ["new highs", () => finviz.getNewHighs()],
  ] as const;

  it.each(screens)(
    "reports a refused %s request instead of an empty list",
    async (_name, screen) => {
      vi.stubGlobal(
        "fetch",
        vi
          .fn<typeof fetch>()
          .mockResolvedValue(new Response("denied", { status: 403, statusText: "secret reason" })),
      );

      await expect(screen()).rejects.toMatchObject({
        expose: true,
        status: 502,
        code: "PROVIDER_ERROR",
        message: "Finviz refused the screener request (HTTP 403).",
      });
    },
  );

  it("reports an unreachable Finviz without the upstream address", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn<typeof fetch>().mockRejectedValue(new Error("connect https://finviz.com failed")),
    );

    await expect(finviz.getOversold()).rejects.toMatchObject({
      expose: true,
      status: 502,
      code: "PROVIDER_ERROR",
      message: "Finviz could not be reached.",
    });
  });

  it.each(["<title>Just a moment...</title>", "<table><tr><td>Sign in</td></tr></table>"])(
    "rejects a non-data HTTP 200 page instead of reporting no matches: %s",
    async (html) => {
      vi.stubGlobal("fetch", vi.fn<typeof fetch>().mockResolvedValue(new Response(html)));

      await expect(finviz.getOversold()).rejects.toMatchObject({
        expose: true,
        status: 502,
        code: "PROVIDER_ERROR",
        message: "Invalid Finviz screener response.",
      });
    },
  );

  it("accepts an explicit zero total on a screen with column headers", async () => {
    stubScreen("<caption>Total: 0</caption><tr><th>Ticker</th><th>Company</th></tr>");

    expect(await finviz.getOversold()).toEqual([]);
  });

  it("keeps an empty screen as an empty list", async () => {
    stubScreen();

    expect(await finviz.getOversold()).toEqual([]);
  });
});

it("decodes HTML entities in company names", async () => {
  stubScreen(
    row("T", { price: "-", change: "-", volume: "-" }).replace("T Inc", "AT&amp;T &#39;Inc&#39;"),
  );

  expect(await finviz.getOversold()).toMatchObject([{ symbol: "T", company: "AT&T 'Inc'" }]);
});
