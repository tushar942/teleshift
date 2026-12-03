// ─── NOWPayments API types ──────────────────────────────────────────────────────

export interface CreatePaymentOptions {
  priceAmount: number;
  priceCurrency?: string;
  payCurrency: string;
  ipnCallbackUrl?: string;
  orderId?: string;
  orderDescription?: string;
  isFixedRate?: boolean;
  isFeePaidByUser?: boolean;
}

export interface CreateInvoiceOptions {
  priceAmount: number;
  priceCurrency?: string;
  payCurrency?: string;
  orderId?: string;
  orderDescription?: string;
  ipnCallbackUrl?: string;
  successUrl?: string;
  cancelUrl?: string;
  isFixedRate?: boolean;
  isFeePaidByUser?: boolean;
}

export interface PaymentResponse {
  payment_id: string;
  payment_status: string;
  pay_address: string;
  pay_amount: number;
  pay_currency: string;
  price_amount: number;
  price_currency: string;
  order_id: string;
  order_description: string;
  purchase_id: string;
  [key: string]: unknown;
}

export interface InvoiceResponse {
  id: string | number;
  order_id: string;
  order_description: string;
  price_amount: string | number;
  price_currency: string;
  invoice_url: string;
  [key: string]: unknown;
}

export interface MinAmountResponse {
  currency_from: string;
  currency_to: string;
  min_amount: number;
  fiat_equivalent?: number;
  [key: string]: unknown;
}

export interface EstimateResponse {
  currency_from: string;
  currency_to: string;
  estimated_amount: number;
  [key: string]: unknown;
}

export interface IpnPayload {
  payment_id: number | string;
  payment_status: string;
  pay_address: string;
  price_amount: number;
  price_currency: string;
  pay_amount: number;
  pay_currency: string;
  actually_paid: number;
  outcome_amount: number;
  order_id: string;
  order_description: string;
  purchase_id: string;
  [key: string]: unknown;
}

export const DEPOSIT_CURRENCIES = [
  { code: "usdtbep20", label: "USDT (BEP20)" },
  { code: "usdttrc20", label: "USDT (TRC20)" },
  { code: "usdterc20", label: "USDT (ERC20)" },
  { code: "usdc", label: "USDC" },
  { code: "usdcsol", label: "USDC (SOL)" },
  { code: "btc", label: "BTC" },
  { code: "btcln", label: "Bitcoin Lightning" },
  { code: "eth", label: "ETH" },
  { code: "bnbbsc", label: "BNB (BSC)" },
  { code: "trx", label: "TRX" },
  { code: "ltc", label: "LTC" },
  { code: "xmr", label: "XMR" },
  { code: "sol", label: "SOL" },
  { code: "matic", label: "Polygon (MATIC)" },
  { code: "doge", label: "DOGE" },
  { code: "ton", label: "TON" },
  { code: "ada", label: "Cardano (ADA)" },
  { code: "xrp", label: "XRP" },
  { code: "bch", label: "Bitcoin Cash (BCH)" },
  { code: "dai", label: "DAI" },
  { code: "shib", label: "Shiba Inu (SHIB)" },
  { code: "avax", label: "Avalanche (AVAX)" },
  { code: "dot", label: "Polkadot (DOT)" },
  { code: "link", label: "Chainlink (LINK)" },
] as const;

export const MIN_DEPOSIT_AMOUNT = 1.0;
export const MAX_DEPOSIT_AMOUNT = 10000.0;
