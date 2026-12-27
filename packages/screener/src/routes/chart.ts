import { readFile } from "node:fs/promises";
import { OpenAPIHono, createRoute, z } from "@hono/zod-openapi";
import { etag } from "hono/etag";
import { yahoo } from "@trading/core";
import { publicErrorResponses } from "../openapi/error-responses.js";
import { ChartRangeSchema, ChartSchema, getChart, type ChartSource } from "../services/chart.js";

// The build writes these. The same relative path reaches them from src (tsx) and from dist, and literal
// URLs let Vercel's file tracing include them in the function.
const page = new URL("../../dist/web/index.html", import.meta.url);

const scripts = {
  "chart.js": new URL("../../dist/web/chart.js", import.meta.url),
  "lightweight-charts.js": new URL("../../dist/web/lightweight-charts.js", import.meta.url),
};

// The chart library styles its own elements inline; scripts and data come only from this origin.
const contentSecurityPolicy = [
  "default-src 'none'",
  "img-src data:",
  "script-src 'self'",
  "connect-src 'self'",
  "style-src 'unsafe-inline'",
  "form-action 'self'",
  "base-uri 'none'",
  "frame-ancestors 'self'",
].join("; ");

const chartDataRoute = createRoute({
  method: "get",
  path: "/data/{symbol}",
  request: {
    params: z.object({
      // Yahoo writes class shares with a hyphen (BRK-B) and exchanges with a dot (VOD.L).
      symbol: z
        .string()
        .min(1)
        .max(15)
        .regex(/^[A-Z0-9.-]+$/i, "Invalid symbol format"),
    }),
    query: z.object({ range: ChartRangeSchema.default("1y") }),
  },
  responses: {
    200: {
      description: "Split-adjusted daily bars with moving averages and RSI, oldest first",
      content: { "application/json": { schema: ChartSchema } },
    },
    ...publicErrorResponses,
  },
});

export function createChartRoutes(source: ChartSource = yahoo) {
  const chartRoutes = new OpenAPIHono();

  chartRoutes.get("/", async (c) =>
    c.html(await readFile(page, "utf8"), 200, {
      "Content-Security-Policy": contentSecurityPolicy,
    }),
  );

  chartRoutes.use("/assets/*", etag());

  for (const [name, file] of Object.entries(scripts)) {
    chartRoutes.get(`/assets/${name}`, async (c) =>
      c.body(await readFile(file, "utf8"), 200, {
        "Content-Type": "text/javascript; charset=utf-8",
      }),
    );
  }

  chartRoutes.openapi(chartDataRoute, async (c) => {
    const { symbol } = c.req.valid("param");
    const { range } = c.req.valid("query");

    return c.json(await getChart(symbol.toUpperCase(), range, source), 200);
  });

  return chartRoutes;
}

export const chartRoutes = createChartRoutes();
