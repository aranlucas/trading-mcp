import { AppError } from "./app-error.js";

/** A local trading-policy refusal. The order was never sent to the broker. */
export class OrderLimitError extends AppError {
  constructor(message: string, options?: ErrorOptions) {
    super({ message, status: 422, code: "ORDER_LIMIT", expose: true, cause: options?.cause });
  }
}
