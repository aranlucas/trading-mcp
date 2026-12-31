import { OpenAPIHono, createRoute, z } from "@hono/zod-openapi";
import { HTTPException } from "hono/http-exception";
import { cors } from "hono/cors";
import { secureHeaders } from "hono/secure-headers";
import { checkProviderHealth, toPublicError } from "@trading/core";
import { screenerRoutes } from "./routes/screener.js";
import { quotesRoutes } from "./routes/quotes.js";
import { chartRoutes } from "./routes/chart.js";

export const app = new OpenAPIHono().basePath("/api");

app.use("*", secureHeaders());

// The API has no authentication, so browsers on other origins may read it only when they are listed in
// CORS_ALLOWED_ORIGINS (comma-separated, e.g. "https://app.example.com"). Unset means same-origin only.
const allowedOrigins = (process.env.CORS_ALLOWED_ORIGINS ?? "")
  .split(",")
  .map((origin) => origin.trim())
  .filter((origin) => origin !== "");

app.use("*", cors({ origin: allowedOrigins }));

app.onError((err, c) => {
  if (err instanceof HTTPException && err.status === 400) {
    return c.json({ error: "Invalid request", code: "VALIDATION_ERROR" }, 400);
  }

  const pub = toPublicError(err);

  return c.json({ error: pub.message, code: pub.code }, pub.status);
});

const statusRoute = createRoute({
  method: "get",
  path: "/",
  responses: {
    200: {
      description: "Service status",
      content: {
        "application/json": {
          schema: z.object({
            name: z.string(),
            version: z.string(),
            status: z.literal("ok"),
          }),
        },
      },
    },
  },
});

// Basic health check (no external calls)
app.openapi(statusRoute, (c) => {
  return c.json(
    {
      name: "trading-screener",
      version: "0.1.0",
      status: "ok",
    },
    200,
  );
});

const providerHealthSchema = z.object({
  healthy: z.boolean(),
  latencyMs: z.number().optional(),
  error: z.string().optional(),
});

const providerHealthStatusSchema = z.object({
  status: z.enum(["healthy", "degraded", "unhealthy"]),
  providers: z.record(z.string(), providerHealthSchema),
  timestamp: z.string(),
});

const healthRoute = createRoute({
  method: "get",
  path: "/health",
  responses: {
    200: {
      description: "Healthy/Degraded",
      content: {
        "application/json": {
          schema: providerHealthStatusSchema,
        },
      },
    },
    503: {
      description: "Unhealthy",
      content: {
        "application/json": {
          schema: providerHealthStatusSchema,
        },
      },
    },
  },
});

// Deep health check (tests all providers)
app.openapi(healthRoute, async (c) => {
  const health = await checkProviderHealth();
  const statusCode = health.status === "unhealthy" ? 503 : 200;

  return c.json(health, statusCode);
});

app.route("/screener", screenerRoutes);

app.route("/quotes", quotesRoutes);

app.route("/chart", chartRoutes);

app.doc("/openapi.json", {
  openapi: "3.0.3",
  info: {
    title: "Trading Screener API",
    version: "0.1.0",
  },
});
