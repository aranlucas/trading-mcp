import { afterEach, expect, it, vi } from "vitest";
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
