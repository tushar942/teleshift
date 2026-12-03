import type { Context } from "telegraf";
import { config } from "../config/index.js";

// ─── Session ────────────────────────────────────────────────────────────────────

export interface SessionData {
  // Purchase flow
  waitingForTxHash?: number;

  // Deposit flow
  waitingForDepositAmount?: boolean;
  pendingDeposit?: {
    amount: number;
    orderId: string;
    createdAt: number;
  };

  // Admin flows
  waitingForAdminNote?: number;
  waitingForDelivery?: number;
  waitingForAddNumber?: boolean;
  addNumberStep?: number;
  newNumber?: Partial<{
    number: string;
    apiToken: string;
    category: string;
    label: string;
    priceUsdt: string;
  }>;
  waitingForAddRent?: boolean;
  addRentStep?: number;
  newRentNumber?: Partial<{
    number: string;
    category: string;
    label: string;
    priceUsdt: string;
    rentPrice60Usdt: string;
    rentPrice365Usdt: string;
  }>;
  waitingForBulkNumbers?: boolean;
  waitingForSetChannel?: boolean;
  waitingForSetWebhook?: boolean;
  waitingForAddBalance?: boolean;
  addBalanceStep?: number;
  addBalanceUserId?: string;
}

export type MyContext = Context & { session: SessionData };

// ─── Helpers ────────────────────────────────────────────────────────────────────

export function isAdmin(ctx: MyContext): boolean {
  if (!config.TELEGRAM_ADMIN_ID) return false;
  const adminIds = config.TELEGRAM_ADMIN_ID.split(",").map((id) => id.trim());
  return !!ctx.from?.id && adminIds.includes(String(ctx.from.id));
}

export function resetSession(ctx: MyContext): void {
  ctx.session = {};
}
