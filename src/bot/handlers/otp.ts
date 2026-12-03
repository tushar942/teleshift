import type { Telegraf } from "telegraf";
import { db, ordersTable, phoneNumbersTable } from "../../database/index.js";
import { eq, and } from "drizzle-orm";
import type { MyContext } from "../types.js";
import { fetchOtpInline } from "../keyboards.js";
import { pollSmsCode } from "../sms.js";
import { extractOtpCode, escapeHtml } from "../../utils/helpers.js";

export function registerOtpHandlers(bot: Telegraf<MyContext>): void {
  bot.action(/^otp_(\d+)$/, async (ctx) => {
    const orderId = parseInt(ctx.match[1]);
    const userId = String(ctx.from!.id);

    const [row] = await db
      .select({ order: ordersTable, number: phoneNumbersTable })
      .from(ordersTable)
      .innerJoin(
        phoneNumbersTable,
        eq(ordersTable.phoneNumberId, phoneNumbersTable.id),
      )
      .where(
        and(eq(ordersTable.id, orderId), eq(ordersTable.telegramUserId, userId)),
      );

    if (!row) {
      await ctx.answerCbQuery("Order not found.");
      return;
    }
    if (row.order.status !== "approved" && row.order.status !== "completed") {
      await ctx.answerCbQuery("Order not delivered yet.");
      return;
    }
    if (!row.order.deliveryApiToken) {
      await ctx.answerCbQuery("Delivery API is not connected yet.");
      return;
    }
    if (!row.order.deliveryNumber && row.number.numberType === "rent") {
      await ctx.answerCbQuery("Delivery number is not connected yet.");
      return;
    }
    if (row.order.expiresAt && row.order.expiresAt.getTime() <= Date.now()) {
      await ctx.answerCbQuery("This rental has expired.");
      return;
    }

    await ctx.answerCbQuery("Checking for code...");

    const sms = await pollSmsCode(row.order.deliveryApiToken, {
      attempts: 6,
      intervalMs: 2000,
      timeoutMs: 4000,
    });

    if (!sms || !sms.code) {
      const now = new Date().toLocaleTimeString();
      await ctx.editMessageText(
        `No code received yet after a few quick checks. Please wait a moment and try again.\n\n` +
        `<blockquote>Last checked: <code>${now}</code></blockquote>`,
        { parse_mode: "HTML", ...fetchOtpInline(orderId) },
      ).catch(() => {});
      return;
    }

    const cleanCode = extractOtpCode(sms.code);

    await ctx.editMessageText(
      `<b>OTP Code</b>\n\n` +
      `<blockquote>` +
      `Code: <code>${cleanCode}</code>\n` +
      `Number: <code>${row.order.deliveryNumber ?? row.number.number}</code>\n` +
      `Received: ${sms.code_time}\n` +
      `Expires: ${sms.expired_date}` +
      `</blockquote>\n\n` +
      `<b>Raw Message:</b>\n` +
      `<i>${escapeHtml(sms.code)}</i>`,
      { parse_mode: "HTML", ...fetchOtpInline(orderId) },
    ).catch(() => {});
  });
}
