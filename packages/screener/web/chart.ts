import {
  CandlestickSeries,
  CrosshairMode,
  HistogramSeries,
  LineSeries,
  LineStyle,
  createChart,
  type AutoscaleInfo,
  type IChartApi,
} from "./lightweight-charts.js";
import type { Chart } from "../dist/services/chart.js";

type Bar = Chart["bars"][number];

interface Column {
  label: string;
  color?: string;
  text: (bar: Bar) => string;
}

interface ErrorBody {
  error?: string;
}

function element(selector: string): HTMLElement {
  const found = document.querySelector<HTMLElement>(selector);

  if (!found) {
    throw new Error(`Missing ${selector}`);
  }

  return found;
}

const status = element("#status");
const params = new URLSearchParams(location.search);

const number = new Intl.NumberFormat("en-US", {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

const compact = new Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 1 });

const show = (value: number | null) => (value === null ? "–" : number.format(value));

const averages = [
  { key: "sma20", label: "SMA 20" },
  { key: "sma50", label: "SMA 50" },
  { key: "sma200", label: "SMA 200" },
] as const;

const columns: Column[] = [
  { label: "Open", text: (bar) => show(bar.open) },
  { label: "High", text: (bar) => show(bar.high) },
  { label: "Low", text: (bar) => show(bar.low) },
  { label: "Close", text: (bar) => show(bar.close) },
  {
    label: "Volume",
    text: (bar) => (bar.volume === null ? "–" : compact.format(bar.volume)),
  },
  ...averages.map(({ key, label }) => ({
    label,
    color: `var(--${key})`,
    text: (bar: Bar) => show(bar[key]),
  })),
  // Charting sites usually smooth RSI (Wilder), so say which definition this is.
  { label: "RSI 14 (simple average)", color: "var(--rsi)", text: (bar) => show(bar.rsi14) },
];

/** Price levels from the address, so a marked-up chart can be shared as a link. */
const levels = [
  { name: "entry", title: "Entry", color: "--ink" },
  { name: "stop", title: "Stop", color: "--down" },
  { name: "target", title: "Target", color: "--up" },
].flatMap((level) => {
  const price = Number(params.get(level.name));

  return Number.isFinite(price) && price > 0 ? [{ ...level, price }] : [];
});

function renderReadout(bar: Bar) {
  const date = document.createElement("div");
  const day = document.createElement("dd");
  day.textContent = bar.time;
  date.append(day);

  const values = columns.map(({ label, color, text }) => {
    const item = document.createElement("div");
    const term = document.createElement("dt");
    const value = document.createElement("dd");
    term.textContent = label;
    value.textContent = text(bar);

    if (color !== undefined) {
      const key = document.createElement("i");
      key.style.background = color;
      item.append(key);
    }

    item.append(term, value);

    return item;
  });

  element("#readout").replaceChildren(date, ...values);
}

function renderTable(bars: Bar[]) {
  const table = document.createElement("table");
  const header = table.createTHead().insertRow();

  for (const label of ["Date", ...columns.map((column) => column.label)]) {
    const cell = document.createElement("th");
    cell.scope = "col";
    cell.textContent = label;
    header.append(cell);
  }

  const body = table.createTBody();

  for (const bar of bars.toReversed()) {
    const row = body.insertRow();

    for (const text of [bar.time, ...columns.map((column) => column.text(bar))]) {
      row.insertCell().textContent = text;
    }
  }

  element("#data table").replaceWith(table);
}

function draw(bars: Bar[]): IChartApi {
  const styles = getComputedStyle(document.documentElement);
  const color = (name: string) => styles.getPropertyValue(name).trim();

  const chart = createChart(element("#chart"), {
    autoSize: true,
    layout: {
      background: { color: color("--surface") },
      textColor: color("--muted"),
      panes: { separatorColor: color("--grid") },
    },
    grid: { vertLines: { visible: false }, horzLines: { color: color("--grid") } },
    crosshair: { mode: CrosshairMode.Normal },
    rightPriceScale: { borderColor: color("--grid") },
    timeScale: { borderColor: color("--grid") },
  });

  // Rising candles are hollow and falling ones solid, so direction does not depend on colour.
  const candles = chart.addSeries(CandlestickSeries, {
    upColor: color("--surface"),
    borderUpColor: color("--up"),
    wickUpColor: color("--up"),
    downColor: color("--down"),
    borderDownColor: color("--down"),
    wickDownColor: color("--down"),
    priceLineVisible: false,
    // Keep the marked levels in view even when price has not traded there.
    autoscaleInfoProvider: (original: () => AutoscaleInfo | null) => {
      const info = original();

      if (!info?.priceRange) {
        return info;
      }

      const prices = levels.map((level) => level.price);

      return {
        ...info,
        priceRange: {
          minValue: Math.min(info.priceRange.minValue, ...prices),
          maxValue: Math.max(info.priceRange.maxValue, ...prices),
        },
      };
    },
  });

  candles.setData(
    bars.map(({ time, open, high, low, close }) => ({ time, open, high, low, close })),
  );

  for (const { title, price, color: name } of levels) {
    candles.createPriceLine({
      price,
      title,
      color: color(name),
      lineWidth: 1,
      lineStyle: LineStyle.Dashed,
    });
  }

  const line = (key: "sma20" | "sma50" | "sma200" | "rsi14", name: string, pane: number) => {
    const series = chart.addSeries(
      LineSeries,
      {
        color: color(name),
        lineWidth: 2,
        priceLineVisible: false,
        lastValueVisible: pane > 0,
        crosshairMarkerVisible: false,
      },
      pane,
    );

    // A point without a value is a gap, which is how the library shows missing data.
    series.setData(
      bars.map((bar) => {
        const value = bar[key];

        return value === null ? { time: bar.time } : { time: bar.time, value };
      }),
    );

    return series;
  };

  for (const { key } of averages) {
    line(key, `--${key}`, 0);
  }

  const volume = chart.addSeries(
    HistogramSeries,
    { color: color("--volume"), priceFormat: { type: "volume" }, priceLineVisible: false },
    1,
  );

  volume.setData(
    bars.map((bar) =>
      bar.volume === null ? { time: bar.time } : { time: bar.time, value: bar.volume },
    ),
  );

  const rsi = line("rsi14", "--rsi", 2);

  for (const price of [30, 70]) {
    rsi.createPriceLine({
      price,
      title: "",
      axisLabelVisible: false,
      color: color("--muted"),
      lineWidth: 1,
      lineStyle: LineStyle.Dotted,
    });
  }

  const [pricePane, volumePane, rsiPane] = chart.panes();
  pricePane?.setStretchFactor(4);
  volumePane?.setStretchFactor(1);
  rsiPane?.setStretchFactor(1);

  chart.subscribeCrosshairMove(({ logical }) => {
    const bar = logical === undefined ? undefined : bars[logical];
    const shown = bar ?? bars.at(-1);

    if (shown) {
      renderReadout(shown);
    }
  });

  chart.timeScale().fitContent();

  return chart;
}

function render({ symbol, currency, bars, lastBarInProgress }: Chart) {
  const last = bars.at(-1);
  const previous = bars.at(-2);

  if (!last) {
    return;
  }

  const change = previous ? (last.close / previous.close - 1) * 100 : null;
  const signed = change === null ? "" : ` (${change < 0 ? "−" : "+"}${show(Math.abs(change))}%)`;
  document.title = `${symbol} price chart`;
  element("#title").textContent = `${symbol} ${show(last.close)} ${currency ?? ""}${signed}`;
  status.textContent = `Daily bars from Yahoo Finance, adjusted for splits. Last bar ${last.time}${
    lastBarInProgress ? ", still trading" : ""
  }.`;

  element("#result").hidden = false;
  renderReadout(last);
  let chart = draw(bars);

  // Canvas colours do not follow CSS, so redraw when the system theme changes.
  matchMedia("(prefers-color-scheme: dark)").addEventListener("change", () => {
    chart.remove();
    chart = draw(bars);
  });

  element("#data").addEventListener(
    "toggle",
    () => {
      renderTable(bars);
    },
    { once: true },
  );
}

async function load(symbol: string) {
  status.textContent = `Loading ${symbol}…`;
  const query = new URLSearchParams({ range: params.get("range") ?? "1y" });
  const response = await fetch(`/api/chart/data/${encodeURIComponent(symbol)}?${query}`);

  if (!response.ok) {
    // SAFETY: Every /api error is JSON shaped by ErrorResponseSchema or the validator, and both fields are optional here.
    const { error } = (await response.json()) as ErrorBody;
    // The validator's error is an object, not a sentence to show.
    throw new Error(response.status === 400 ? "check the symbol and range" : error);
  }

  // SAFETY: The same server build validated and typed this body as Chart.
  render((await response.json()) as Chart);
}

for (const field of document.querySelectorAll<HTMLInputElement | HTMLSelectElement>(
  "input, select",
)) {
  field.value = params.get(field.name) ?? field.value;
}

const symbol = params.get("symbol")?.trim().toUpperCase();

if (symbol) {
  try {
    await load(symbol);
  } catch (error) {
    const reason = error instanceof Error ? error.message : "unknown error";
    status.textContent = `Could not load ${symbol}: ${reason}`;
  }
}
