#!/usr/bin/env -S pnpm exec tsx
/**
 * Backtests the screener strategies on real Yahoo Finance data:
 *   pnpm exec tsx packages/screener/src/scripts/run-backtest.ts
 */

import { forEachSequential, yahoo, type Bar } from "@trading/core";
import { Backtester, type BacktestResult } from "./lib/backtest.js";

async function fetchRealData(symbol: string, days: number): Promise<Bar[]> {
  const to = new Date();
  const from = new Date();
  from.setDate(from.getDate() - days);

  try {
    const result = await yahoo.getHistory(symbol, from, to);

    const bars: Bar[] = [];

    for (const q of result.quotes) {
      if (
        q.open === null ||
        q.open === undefined ||
        q.high === null ||
        q.high === undefined ||
        q.low === null ||
        q.low === undefined ||
        q.close === null ||
        q.close === undefined ||
        q.volume === null ||
        q.volume === undefined
      ) {
        continue;
      }

      bars.push({
        t: new Date(q.date).toISOString().slice(0, 10),
        o: q.open,
        h: q.high,
        l: q.low,
        c: q.close,
        v: q.volume,
      });
    }

    return bars;
  } catch (error) {
    console.error(`Failed to fetch data for ${symbol}:`, error);

    return [];
  }
}

function aggregateResults(results: BacktestResult[]) {
  const validResults = results.filter((r) => r.totalTrades > 0);

  if (validResults.length === 0) {
    return {
      totalTrades: 0,
      winningTrades: 0,
      winRate: 0,
      avgPnlPercent: 0,
      totalReturn: 0,
      maxDrawdown: 0,
      avgSharpe: 0,
    };
  }

  const totalTrades = validResults.reduce((a, b) => a + b.totalTrades, 0);
  const winningTrades = validResults.reduce((a, b) => a + b.winningTrades, 0);
  const totalReturn = validResults.reduce((a, b) => a + b.totalReturn, 0);
  const maxDrawdown = Math.max(...validResults.map((r) => r.maxDrawdown));
  const avgSharpe = validResults.reduce((a, b) => a + b.sharpeRatio, 0) / validResults.length;

  return {
    totalTrades,
    winningTrades,
    winRate: (winningTrades / totalTrades) * 100,
    avgPnlPercent: totalReturn / totalTrades,
    totalReturn,
    maxDrawdown,
    avgSharpe,
  };
}

const STOCK_UNIVERSE = [
  "AAPL",
  "MSFT",
  "GOOGL",
  "AMZN",
  "NVDA",
  "META",
  "TSLA",
  "AMD",
  "NFLX",
  "INTC",
];

async function main() {
  console.log("\n" + "=".repeat(80));
  console.log("SCREENER BACKTEST - REAL YAHOO FINANCE DATA");
  console.log("=".repeat(80));

  console.log("\nFetching 2 years of real market data from Yahoo Finance...\n");

  const dataCache = new Map<string, Bar[]>();

  await forEachSequential(STOCK_UNIVERSE, async (symbol) => {
    process.stdout.write(`  Fetching ${symbol}...`);
    const bars = await fetchRealData(symbol, 730);

    if (bars.length > 0) {
      dataCache.set(symbol, bars);
      console.log(
        ` ${bars.length} bars (${bars[0]?.t ?? "unknown"} to ${bars.at(-1)?.t ?? "unknown"})`,
      );
    } else {
      console.log(" No data");
    }
  });

  if (dataCache.size === 0) {
    console.log("\nNo data available. Check your network connection.\n");
    process.exit(1);
  }

  console.log(`\nLoaded data for ${dataCache.size} symbols\n`);

  const strategies = [
    { name: "RSI < 25 (5d)", run: (b: Backtester) => b.backtestRsiOversold(25, 5) },
    { name: "RSI < 30 (5d)", run: (b: Backtester) => b.backtestRsiOversold(30, 5) },
    { name: "RSI < 30 (10d)", run: (b: Backtester) => b.backtestRsiOversold(30, 10) },
    { name: "RSI < 35 (5d)", run: (b: Backtester) => b.backtestRsiOversold(35, 5) },
    { name: "RSI > 70 (5d short)", run: (b: Backtester) => b.backtestRsiOverbought(70, 5) },
    { name: "RSI > 75 (5d short)", run: (b: Backtester) => b.backtestRsiOverbought(75, 5) },
    { name: "MA Bullish (5d)", run: (b: Backtester) => b.backtestMaBullishAlignment(5) },
    { name: "MA Bullish (10d)", run: (b: Backtester) => b.backtestMaBullishAlignment(10) },
  ];

  console.log("=".repeat(80));
  console.log("STRATEGY COMPARISON");
  console.log("=".repeat(80));

  console.log(
    "\n| Strategy           | Trades | Win Rate |  Avg PnL | Total Ret | Max DD | Sharpe |",
  );
  console.log(`|${[19, 8, 10, 10, 11, 8, 8].map((width) => "-".repeat(width)).join("|")}|`);

  const backtesters = Array.from(dataCache, ([symbol, bars]) => new Backtester(symbol, bars));

  const allResults = strategies.map(({ name, run }) => ({
    name,
    result: aggregateResults(backtesters.map(run)),
  }));

  for (const { name, result } of allResults) {
    console.log(
      `| ${name.padEnd(17)} | ${String(result.totalTrades).padStart(6)} | ${result.winRate.toFixed(1).padStart(7)}% | ${result.avgPnlPercent.toFixed(2).padStart(7)}% | ${result.totalReturn.toFixed(1).padStart(8)}% | ${result.maxDrawdown.toFixed(1).padStart(5)}% | ${result.avgSharpe.toFixed(2).padStart(6)} |`,
    );
  }

  const validResults = allResults.filter((r) => r.result.totalTrades >= 5);

  if (validResults.length > 0) {
    console.log("\n" + "=".repeat(80));
    console.log("KEY FINDINGS:");
    console.log("-".repeat(80));

    const best = (metric: "winRate" | "avgPnlPercent" | "totalReturn" | "avgSharpe") =>
      validResults.reduce((a, b) => (a.result[metric] > b.result[metric] ? a : b));

    const byWinRate = best("winRate");
    const byPnl = best("avgPnlPercent");
    const byTotal = best("totalReturn");
    const bySharpe = best("avgSharpe");

    console.log(`Best Win Rate:     ${byWinRate.name} (${byWinRate.result.winRate.toFixed(1)}%)`);
    console.log(
      `Best Avg PnL:      ${byPnl.name} (${byPnl.result.avgPnlPercent.toFixed(2)}% per trade)`,
    );
    console.log(`Best Total Return: ${byTotal.name} (${byTotal.result.totalReturn.toFixed(1)}%)`);
    console.log(`Best Sharpe:       ${bySharpe.name} (${bySharpe.result.avgSharpe.toFixed(2)})`);

    console.log("\n" + "-".repeat(80));
    console.log("VERDICT:");
    console.log("-".repeat(80));

    const profitableStrategies = validResults.filter(
      (r) => r.result.avgPnlPercent > 0 && r.result.winRate > 50,
    );

    if (profitableStrategies.length > 0) {
      console.log("WORTHWHILE strategies:\n");

      for (const s of profitableStrategies) {
        console.log(
          `   • ${s.name}: ${s.result.winRate.toFixed(1)}% win rate, ${s.result.avgPnlPercent.toFixed(2)}% avg gain`,
        );
      }
    } else {
      console.log("No clearly profitable strategies found.");
    }

    const unprofitableStrategies = validResults.filter((r) => r.result.avgPnlPercent < 0);

    if (unprofitableStrategies.length > 0) {
      console.log("\nNOT WORTHWHILE (negative expected return):\n");

      for (const s of unprofitableStrategies) {
        console.log(`   • ${s.name}: ${s.result.avgPnlPercent.toFixed(2)}% avg loss`);
      }
    }
  }

  console.log("\n" + "=".repeat(80) + "\n");
}

main().catch(console.error);
