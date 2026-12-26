import { NotFoundError } from "@trading/core";

interface HistorySource<T> {
  getHistory(symbol: string, from: Date): Promise<T>;
}

export async function fetchYahooHistory<T>(
  source: HistorySource<T>,
  symbol: string,
  from: Date,
): Promise<T> {
  try {
    return await source.getHistory(symbol, from);
  } catch (error) {
    // The Yahoo client raises an unknown symbol as a plain Error; its message is the only signal.
    if (error instanceof Error && error.message.startsWith("No data found")) {
      throw new NotFoundError(`No price history found for ${symbol}`);
    }

    throw error;
  }
}
