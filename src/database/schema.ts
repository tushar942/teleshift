import {
  pgTable,
  pgEnum,
  text,
  serial,
  integer,
  timestamp,
  real,
} from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod";

// ─── Enums ──────────────────────────────────────────────────────────────────────

export const numberStatusEnum = pgEnum("number_status", [
  "available",
  "sold",
  "reserved",
]);

export const orderStatusEnum = pgEnum("order_status", [
  "pending_payment",
  "pending_approval",
  "approved",
  "rejected",
  "completed",
]);

export const paymentStatusEnum = pgEnum("payment_status", [
  "waiting",
  "confirming",
  "confirmed",
  "finished",
  "partially_paid",
  "failed",
  "expired",
  "refunded",
]);

// ─── Phone Numbers ──────────────────────────────────────────────────────────────

export const phoneNumbersTable = pgTable("phone_numbers", {
  id: serial("id").primaryKey(),
  number: text("number").notNull().unique(),
  apiToken: text("api_token").notNull().default(""),
  numberType: text("number_type").notNull().default("sale"),
  category: text("category").notNull().default("Telegram"),
  label: text("label").notNull(),
  priceUsdt: text("price_usdt").notNull(),
  rentPrice60Usdt: text("rent_price_60_usdt").notNull().default("0.00"),
  rentPrice365Usdt: text("rent_price_365_usdt").notNull().default("0.00"),
  status: numberStatusEnum("status").notNull().default("available"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
});

export const insertPhoneNumberSchema = createInsertSchema(phoneNumbersTable).omit({
  id: true,
  createdAt: true,
}) as any;
export type InsertPhoneNumber = typeof phoneNumbersTable.$inferInsert;
export type PhoneNumber = typeof phoneNumbersTable.$inferSelect;

// ─── Orders ─────────────────────────────────────────────────────────────────────

export const ordersTable = pgTable("orders", {
  id: serial("id").primaryKey(),
  telegramUserId: text("telegram_user_id").notNull(),
  telegramUsername: text("telegram_username"),
  phoneNumberId: integer("phone_number_id")
    .notNull()
    .references(() => phoneNumbersTable.id),
  rentalDays: integer("rental_days").notNull().default(30),
  rentalPriceUsdt: text("rental_price_usdt").notNull().default("0.00"),
  status: orderStatusEnum("status").notNull().default("pending_payment"),
  cryptoAddress: text("crypto_address"),
  txHash: text("tx_hash"),
  deliveryNumber: text("delivery_number"),
  deliveryApiToken: text("delivery_api_token"),
  deliveredAt: timestamp("delivered_at"),
  expiresAt: timestamp("expires_at"),
  adminNote: text("admin_note"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
});

export const insertOrderSchema = createInsertSchema(ordersTable).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
}) as any;
export type InsertOrder = typeof ordersTable.$inferInsert;
export type Order = typeof ordersTable.$inferSelect;

// ─── Bot Settings (key/value store) ─────────────────────────────────────────────

export const botSettingsTable = pgTable("bot_settings", {
  id: serial("id").primaryKey(),
  key: text("key").notNull().unique(),
  value: text("value").notNull(),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
});

export type BotSetting = typeof botSettingsTable.$inferSelect;

// ─── User Balances ──────────────────────────────────────────────────────────────

export const userBalancesTable = pgTable("user_balances", {
  id: serial("id").primaryKey(),
  telegramUserId: text("telegram_user_id").notNull().unique(),
  telegramUsername: text("telegram_username"),
  balanceUsdt: text("balance_usdt").notNull().default("0.00"),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
});

export type UserBalance = typeof userBalancesTable.$inferSelect;

// ─── Payments (NOWPayments deposits) ────────────────────────────────────────────

export const paymentsTable = pgTable("payments", {
  id: serial("id").primaryKey(),
  userId: text("user_id").notNull(),
  orderId: text("order_id").notNull().unique(),
  amount: real("amount").notNull(),
  feePercent: real("fee_percent").notNull().default(0.02),
  feeAmount: real("fee_amount").notNull().default(0),
  invoiceAmount: real("invoice_amount").notNull().default(0),
  invoiceId: text("invoice_id").notNull().default(""),
  invoiceUrl: text("invoice_url"),
  paymentId: text("payment_id").notNull().default(""),
  payCurrency: text("pay_currency"),
  payAddress: text("pay_address"),
  payAmount: text("pay_amount"),
  status: paymentStatusEnum("status").notNull().default("waiting"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  creditedAt: timestamp("credited_at"),
});

export const insertPaymentSchema = createInsertSchema(paymentsTable).omit({
  id: true,
  createdAt: true,
  creditedAt: true,
}) as any;
export type InsertPayment = typeof paymentsTable.$inferInsert;
export type Payment = typeof paymentsTable.$inferSelect;
