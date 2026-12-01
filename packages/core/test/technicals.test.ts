import { describe, expect, it } from "vitest";
import { analyzeHistory } from "@/lib/technicals.js";

describe("analyzeHistory", () => {
  it.each([
    ["ema12", 11, 12],
    ["rsi14", 14, 15],
    ["sma20", 19, 20],
    ["bollingerBands", 19, 20],
    ["ema26", 25, 26],
    ["macd", 33, 34],
    ["sma50", 49, 50],
    ["sma200", 199, 200],
  ] as const)("first reports %s between %i and %i closes", (indicator, tooShort, enough) => {
    const closes = Array.from({ length: enough }, (_, i) => 100 + i);

    expect(analyzeHistory(closes.slice(0, tooShort))[indicator]).toBeNull();
    expect(analyzeHistory(closes)[indicator]).toEqual(expect.anything());
  });

  it("uses only the last period for SMA and trailing RSI changes", () => {
    const history = [1_000, ...Array.from({ length: 50 }, (_, i) => 100 + i)];
    expect(analyzeHistory(history)).toMatchObject({ sma20: 139.5, sma50: 124.5, rsi14: 100 });
    expect(analyzeHistory(history.slice(1).toReversed()).rsi14).toBe(0);
  });

  it("distinguishes flat history and valid zero averages from missing data", () => {
    expect(analyzeHistory(Array.from({ length: 50 }, () => 0))).toMatchObject({
      rsi14: 50,
      sma20: 0,
      sma50: 0,
      sma200: null,
      macd: { value: 0, signal: 0, histogram: 0 },
      bollingerBands: { upper: 0, middle: 0, lower: 0 },
    });
  });

  it("seeds the MACD signal with nine actual MACD observations", () => {
    const analysis = analyzeHistory([...Array.from({ length: 33 }, () => 100), 200]);
    const expected = 100 * (2 / 13 - 2 / 27);
    expect(analysis.macd?.value).toBeCloseTo(expected, 10);
    expect(analysis.macd?.signal).toBeCloseTo(expected / 9, 10);
    expect(analysis.macd?.histogram).toBeCloseTo((expected * 8) / 9, 10);
  });

  it("does not fabricate momentum from a constant linear trend", () => {
    const analysis = analyzeHistory(Array.from({ length: 50 }, (_, i) => 100 + i));
    expect(analysis.macd?.value).toBeCloseTo(7, 10);
    expect(analysis.macd?.signal).toBeCloseTo(7, 10);
    expect(analysis.macd?.histogram).toBeCloseTo(0, 10);
  });

  it.each([NaN, Infinity, -Infinity])("rejects non-finite observations (%s)", (invalid) => {
    expect(() => analyzeHistory([...Array.from({ length: 50 }, () => 100), invalid])).toThrow(
      /finite/,
    );
  });
});
