export const DEFAULT_DEPOSIT_FEE_PERCENT = 0.02;

const USD_PRECISION = 100;

function toUsdCents(amount: number): number {
  if (!Number.isFinite(amount)) {
    throw new Error("Amount must be a finite number");
  }

  return Math.round(amount * USD_PRECISION);
}

function fromUsdCents(cents: number): number {
  return cents / USD_PRECISION;
}

export function roundUsd(amount: number): number {
  return fromUsdCents(toUsdCents(amount));
}

export interface DepositQuote {
  requestedAmount: number;
  feePercent: number;
  feeAmount: number;
  invoiceAmount: number;
}

export function buildDepositQuote(
  requestedAmount: number,
  feePercent: number = DEFAULT_DEPOSIT_FEE_PERCENT,
): DepositQuote {
  if (!Number.isFinite(requestedAmount) || requestedAmount <= 0) {
    throw new Error("Requested amount must be greater than zero");
  }
  if (!Number.isFinite(feePercent) || feePercent < 0) {
    throw new Error("Fee percent must be zero or greater");
  }

  const requestedCents = toUsdCents(requestedAmount);
  const feeCents = Math.ceil(requestedCents * feePercent);

  return {
    requestedAmount: fromUsdCents(requestedCents),
    feePercent,
    feeAmount: fromUsdCents(feeCents),
    invoiceAmount: fromUsdCents(requestedCents + feeCents),
  };
}
