import "dotenv/config";

function required(name: string): string {
  const value = process.env[name];
  if (!value) {
    throw new Error(`Missing required environment variable: ${name}`);
  }
  return value;
}

function optional(name: string, fallback: string = ""): string {
  return process.env[name] ?? fallback;
}

export const config = {
  // Server
  PORT: parseInt(required("PORT"), 10),
  NODE_ENV: optional("NODE_ENV", "development"),
  LOG_LEVEL: optional("LOG_LEVEL", "info"),

  // Database
  DATABASE_URL: required("DATABASE_URL"),

  // Telegram
  TELEGRAM_BOT_TOKEN: required("8972034950:AAGNCgdQK7gnycBwJZ_56IbrIsYdYJ33iIc"),
  TELEGRAM_ADMIN_ID: optional("7047049923"),

  // Manual crypto addresses (fallback)
  USDT_ADDRESS: optional("USDT_ADDRESS", "Not configured"),
  BTC_ADDRESS: optional("BTC_ADDRESS", "Not configured"),
  TON_ADDRESS: optional("TON_ADDRESS", "Not configured"),

  // NOWPayments
  NOWPAYMENTS_API_KEY: optional("NOWPAYMENTS_API_KEY"),
  NOWPAYMENTS_IPN_SECRET: optional("NOWPAYMENTS_IPN_SECRET"),
  NOWPAYMENTS_OUTCOME_CURRENCY: optional("NOWPAYMENTS_OUTCOME_CURRENCY", "usdttrc20"),

  // Webhook
  WEBHOOK_URL: optional("WEBHOOK_URL"),
} as const;
