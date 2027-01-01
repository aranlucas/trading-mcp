import { analyzeHistory, type Bar } from "@trading/core";

interface Trade {
  symbol: string;
  signal: string;
  entryDate: string;
  entryPrice: number;
  exitDate: string;
  exitPrice: number;
  holdingDays: number;
  pnl: number;
  pnlPercent: number;
}

export interface BacktestResult {
  strategy: string;
  symbol: string;
  totalTrades: number;
  winningTrades: number;
  losingTrades: number;
  winRate: number;
  avgPnlPercent: number;
  totalReturn: number;
  maxDrawdown: number;
  sharpeRatio: number;
  trades: Trade[];
}

export class Backtester {
  private closes: number[];

  constructor(
    private symbol: string,
    private bars: Bar[],
  ) {
    this.closes = bars.map((bar) => bar.c);
  }

  backtestRsiOversold(rsiThreshold: number, holdingPeriod: number): BacktestResult {
    return this.run(`RSI_OVERSOLD_${rsiThreshold}`, "long", 20, holdingPeriod, (i) => {
      const rsi = this.rsiAt(i);

      return rsi !== null && rsi < rsiThreshold;
    });
  }

  backtestRsiOverbought(rsiThreshold: number, holdingPeriod: number): BacktestResult {
    return this.run(`RSI_OVERBOUGHT_${rsiThreshold}`, "short", 20, holdingPeriod, (i) => {
      const rsi = this.rsiAt(i);

      return rsi !== null && rsi > rsiThreshold;
    });
  }

  backtestMaBullishAlignment(holdingPeriod: number): BacktestResult {
    return this.run(
      "MA_BULLISH_ALIGNMENT",
      "long",
      50,
      holdingPeriod,
      (i) => this.isBullishAt(i) && !this.isBullishAt(i - 1),
    );
  }

  private rsiAt(i: number): number | null {
    return analyzeHistory(this.closes.slice(i - 14, i + 1)).rsi14;
  }

  private isBullishAt(i: number): boolean {
    const { sma20, sma50 } = analyzeHistory(this.closes.slice(i - 49, i + 1));

    const price = this.closes[i];

    return (
      price !== undefined && sma20 !== null && sma50 !== null && price > sma20 && sma20 > sma50
    );
  }

  /** Enter at the close of each bar that signals, one position at a time, and exit after the holding period. */
  private run(
    strategy: string,
    side: "long" | "short",
    firstBar: number,
    holdingPeriod: number,
    signals: (i: number) => boolean,
  ): BacktestResult {
    const trades: Trade[] = [];

    for (let i = firstBar; i < this.bars.length - holdingPeriod; i++) {
      if (!signals(i)) {
        continue;
      }

      const entry = this.bars[i];
      const exit = this.bars[i + holdingPeriod];

      if (!entry || !exit) {
        throw new RangeError("Backtest trade requires entry and exit bars");
      }

      const pnl = side === "long" ? exit.c - entry.c : entry.c - exit.c;

      trades.push({
        symbol: this.symbol,
        signal: strategy,
        entryDate: entry.t,
        entryPrice: entry.c,
        exitDate: exit.t,
        exitPrice: exit.c,
        holdingDays: holdingPeriod,
        pnl,
        pnlPercent: (pnl / entry.c) * 100,
      });

      i += holdingPeriod;
    }

    return this.calculateStats(strategy, trades, holdingPeriod);
  }

  private calculateStats(strategy: string, trades: Trade[], holdingPeriod: number): BacktestResult {
    if (trades.length === 0) {
      return {
        strategy,
        symbol: this.symbol,
        totalTrades: 0,
        winningTrades: 0,
        losingTrades: 0,
        winRate: 0,
        avgPnlPercent: 0,
        totalReturn: 0,
        maxDrawdown: 0,
        sharpeRatio: 0,
        trades: [],
      };
    }

    const winningTrades = trades.filter((t) => t.pnl > 0).length;
    const totalReturn = trades.reduce((a, b) => a + b.pnlPercent, 0);
    const avgPnlPercent = totalReturn / trades.length;

    let peak = 0;
    let maxDrawdown = 0;
    let cumulative = 0;

    for (const trade of trades) {
      cumulative += trade.pnlPercent;

      peak = Math.max(peak, cumulative);
      maxDrawdown = Math.max(maxDrawdown, peak - cumulative);
    }

    const variance =
      trades.reduce((a, b) => a + (b.pnlPercent - avgPnlPercent) ** 2, 0) / trades.length;

    const stdDev = Math.sqrt(variance);
    const sharpeRatio = stdDev > 0 ? (avgPnlPercent / stdDev) * Math.sqrt(252 / holdingPeriod) : 0;

    return {
      strategy,
      symbol: this.symbol,
      totalTrades: trades.length,
      winningTrades,
      losingTrades: trades.length - winningTrades,
      winRate: (winningTrades / trades.length) * 100,
      avgPnlPercent,
      totalReturn,
      maxDrawdown,
      sharpeRatio,
      trades,
    };
  }
}
