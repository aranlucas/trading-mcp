import { expect, it } from "vitest";
import { app } from "@/app.js";

it("documents unavailable screening fields and the required mover percentage in OpenAPI", async () => {
  const response = await app.request("http://test/api/openapi.json");
  expect(response.status).toBe(200);
  const document = await response.json();
  expect(document).toMatchObject({
    paths: {
      "/api/screener/scan": {
        post: {
          responses: {
            "200": {
              content: {
                "application/json": {
                  schema: {
                    properties: {
                      results: {
                        type: "array",
                        items: {
                          required: [
                            "symbol",
                            "price",
                            "volume",
                            "change",
                            "changePercent",
                            "source",
                            "timestamp",
                            "reasons",
                          ],
                          properties: {
                            volume: { type: "number", nullable: true },
                            change: { type: "number", nullable: true },
                            changePercent: { type: "number", nullable: true },
                          },
                        },
                      },
                    },
                  },
                },
              },
            },
          },
        },
      },
      "/api/screener/movers/{direction}": {
        get: {
          responses: {
            "200": {
              content: {
                "application/json": {
                  schema: {
                    properties: {
                      movers: {
                        type: "array",
                        items: {
                          properties: {
                            changePercent: { type: "number" },
                            change: { type: "number", nullable: true },
                          },
                        },
                      },
                    },
                  },
                },
              },
            },
          },
        },
      },
    },
  });
});

it("documents the signals response as an array of complete signal objects", async () => {
  const response = await app.request("http://test/api/openapi.json");

  expect(await response.json()).toMatchObject({
    paths: {
      "/api/screener/signals": {
        post: {
          responses: {
            "200": {
              content: {
                "application/json": {
                  schema: {
                    properties: {
                      signals: {
                        type: "array",
                        items: {
                          required: [
                            "symbol",
                            "type",
                            "direction",
                            "strength",
                            "timestamp",
                            "description",
                          ],
                          properties: { direction: { enum: ["bullish", "bearish", "neutral"] } },
                        },
                      },
                    },
                  },
                },
              },
            },
          },
        },
      },
    },
  });
});

it.each(["/api/screener/scan", "/api/quotes/batch"])(
  "returns a sanitized client error for malformed JSON at %s",
  async (path) => {
    const response = await app.request(`http://test${path}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: "{",
    });

    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ error: "Invalid request", code: "VALIDATION_ERROR" });
  },
);
