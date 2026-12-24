// Native runner configuration cannot replace Finviz inside the stdio child; preload a controlled transport before the real entrypoint.
const cells = ["1", "AAA", "AAA Inc", "Tech", "Software", "USA", "1.50B", "20.10"];

const row = [...cells, '<span class="is-positive">12.50</span>', "3.20%", "1,234,567"]
  .map((cell) => `<td><a href="quote.ashx?t=AAA" class="tab-link">${cell}</a></td>`)
  .join("");

// One stock is oversold, no stock is at a new high, and Finviz refuses every other screen.
const screens = new Map([
  ["ta_oversold", `<table><tr class="styled-row">${row}</tr></table>`],
  ["ta_newhigh", "<table></table>"],
]);

globalThis.fetch = (input) => {
  const url = new URL(input instanceof Request ? input.url : input);
  process.stderr.write(
    `market-fixture ${url.hostname}${url.pathname} ${url.searchParams.get("s") ?? ""}\n`,
  );

  if (url.hostname !== "finviz.com") {
    return Promise.reject(new Error("External network is forbidden in this fixture"));
  }

  const page = screens.get(url.searchParams.get("s") ?? "");

  return Promise.resolve(
    page === undefined ? new Response("denied", { status: 403 }) : new Response(page),
  );
};

await import("../dist/index.js");
