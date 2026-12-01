import { describe, expect, it } from "vitest";
import { normalizeYahooQuote } from "@/providers/yahoo.js";

describe("Yahoo quote response parser", () => {
  it("rejects an invalid payload before field access", () => {
    expect(() => normalizeYahooQuote(123, "AAPL")).toThrow("Invalid Yahoo quote response");
  });
});
