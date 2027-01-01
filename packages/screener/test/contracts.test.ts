import { afterEach, expect, it, vi } from "vitest";
import { app } from "@/app.js";
import { ScreenerService } from "@/services/screener.js";

afterEach(() => vi.restoreAllMocks());

it("accepts the hyphen Yahoo uses for class shares", async () => {
  const scan = vi.spyOn(ScreenerService.prototype, "scan").mockResolvedValue([]);

  const response = await app.request("http://test/api/screener/scan", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ symbols: ["BRK-B"] }),
  });

  expect(response.status).toBe(200);
  expect(scan).toHaveBeenCalledWith({ symbols: ["BRK-B"] });
});

it.each([{ minVolume: -1 }, { minRsi: 101 }, { symbols: ["bad/ticker"] }])(
  "rejects invalid REST scan criteria: %j",
  async (criteria) => {
    const scan = vi.spyOn(ScreenerService.prototype, "scan").mockResolvedValue([]);

    const response = await app.request("http://test/api/screener/scan", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(criteria),
    });

    expect(response.status).toBe(400);
    expect(scan).not.toHaveBeenCalled();
  },
);
