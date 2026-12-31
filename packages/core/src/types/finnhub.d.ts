declare module "finnhub" {
  interface DateRangeOptions {
    from?: string;
    to?: string;
  }

  // The SDK callback is an untyped external boundary; endpoint schemas validate its payloads.
  // oxlint-disable-next-line anti-slop/no-unknown-parameters
  type Callback = (err: Error | null, data?: unknown) => void;

  export class DefaultApi {
    constructor(apiKey?: string);

    quote(symbol: string, callback: Callback): void;
    earningsCalendar(opts: DateRangeOptions, callback: Callback): void;
    insiderTransactions(symbol: string, opts: DateRangeOptions, callback: Callback): void;
    companyBasicFinancials(symbol: string, metric: string, callback: Callback): void;
  }
}
