import type { Telegraf } from "telegraf";
import { db, paymentsTable } from "../../database/index.js";
import { eq, and } from "drizzle-orm";
import { config } from "../../config/index.js";
import { NowPaymentsClient } from "../../payments/client.js";
import { getWebhookBaseUrl } from "../db.js";
import {
  DEPOSIT_CURRENCIES,
  MIN_DEPOSIT_AMOUNT,
  MAX_DEPOSIT_AMOUNT,
} from "../../payments/types.js";
import { buildDepositQuote, DEFAULT_DEPOSIT_FEE_PERCENT, roundUsd } from "../../payments/amounts.js";
import type { MyContext } from "../types.js";
import { resetSession } from "../types.js";
import { mainMenuInline, depositCurrencyInline, backToMenuInline, depositInvoiceInline } from "../keyboards.js";
import { logger } from "../../utils/logger.js";
import { escapeHtml } from "../../utils/helpers.js";

let _nowpayments: NowPaymentsClient | null = null;
const PENDING_DEPOSIT_TTL_MS = 15 * 60 * 1000;

function getNowPayments(): NowPaymentsClient {
  if (!_nowpayments) {
    if (!config.NOWPAYMENTS_API_KEY) {
      throw new Error("NOWPAYMENTS_API_KEY is not configured");
    }
    _nowpayments = new NowPaymentsClient(
      config.NOWPAYMENTS_API_KEY,
      config.NOWPAYMENTS_IPN_SECRET,
    );
  }
  return _nowpayments;
}

export function registerDepositHandlers(bot: Telegraf<MyContext>): void {
  // ─── /deposit command ───────────────────────────────────────────────────────
  bot.command("deposit", async (ctx) => {
    resetSession(ctx);

    const webhookBaseUrl = await getWebhookBaseUrl();
    if (!config.NOWPAYMENTS_API_KEY || !webhookBaseUrl) {
      await ctx.reply(
        "Deposit is not configured. Contact the admin.",
        mainMenuInline,
      );
      return;
    }

    ctx.session.waitingForDepositAmount = true;
    await ctx.reply(
      `<b>Deposit Funds</b>\n\n` +
        `<blockquote>` +
        `Enter the amount you want to deposit in USD.\n\n` +
        `Minimum: $${MIN_DEPOSIT_AMOUNT}\n` +
        `Maximum: $${MAX_DEPOSIT_AMOUNT}` +
        `</blockquote>`,
      { parse_mode: "HTML" },
    );
  });

  // ─── Deposit menu button ────────────────────────────────────────────────────
  bot.action("menu_deposit", async (ctx) => {
    resetSession(ctx);
    await ctx.answerCbQuery();

    const webhookBaseUrl = await getWebhookBaseUrl();
    if (!config.NOWPAYMENTS_API_KEY || !webhookBaseUrl) {
      await ctx
        .editMessageText(
          "Deposit is not configured. Contact the admin.",
          backToMenuInline(),
        )
        .catch(() =>
          ctx.reply("Deposit is not configured.", backToMenuInline()),
        );
      return;
    }

    ctx.session.waitingForDepositAmount = true;
    await ctx
      .editMessageText(
        `<b>Deposit Funds</b>\n\n` +
          `<blockquote>` +
          `Enter the amount you want to deposit in USD.\n\n` +
          `Minimum: $${MIN_DEPOSIT_AMOUNT}\n` +
          `Maximum: $${MAX_DEPOSIT_AMOUNT}` +
          `</blockquote>`,
        { parse_mode: "HTML" },
      )
      .catch(() =>
        ctx.reply(
          `<b>Deposit Funds</b>\n\nEnter amount in USD (min $${MIN_DEPOSIT_AMOUNT}, max $${MAX_DEPOSIT_AMOUNT}):`,
          { parse_mode: "HTML" },
        ),
      );
  });

  // ─── Currency selection callback ────────────────────────────────────────────
  bot.action(/^dep_currency:(.+)$/, async (ctx) => {
    const userId = String(ctx.from!.id);
    let payCurrency = (ctx.match[1] || "").trim().toLowerCase();

    // Aliases
    const aliases: Record<string, string> = { bnb: "bnbbsc" };
    payCurrency = aliases[payCurrency] ?? payCurrency;

    const pending = ctx.session.pendingDeposit;
    if (!pending) {
      await ctx.answerCbQuery("Deposit request expired. Use /deposit again.");
      return;
    }
    if (Date.now() - pending.createdAt > PENDING_DEPOSIT_TTL_MS) {
      ctx.session.pendingDeposit = undefined;
      await ctx.answerCbQuery("Deposit request expired. Please start again.");
      return;
    }

    const { amount, orderId } = pending;
    const webhookBaseUrl = await getWebhookBaseUrl();
    if (!webhookBaseUrl) {
      await ctx.answerCbQuery("Webhook URL is not configured.");
      return;
    }
    const ipnCallbackUrl = `${webhookBaseUrl}/api/webhook/nowpayments`;
    const quote = buildDepositQuote(amount, DEFAULT_DEPOSIT_FEE_PERCENT);

    try {
      const np = getNowPayments();

      // Validate currency is supported
      try {
        const supported = new Set(await np.getCurrencies());
        if (!supported.has(payCurrency)) {
          await ctx.answerCbQuery("This currency is not available right now.");
          return;
        }
      } catch (e) {
        logger.warn({ err: e }, "Failed to fetch currency list");
      }

      const invoice = await np.createInvoice({
        priceAmount: quote.invoiceAmount,
        priceCurrency: "usd",
        payCurrency,
        ipnCallbackUrl,
        orderId,
        orderDescription: `Deposit $${quote.requestedAmount} (+${Math.round(quote.feePercent * 100)}% buffer)`,
        isFeePaidByUser: false,
      });

      const invoiceId = String(invoice.id ?? "");
      const invoiceUrl = typeof invoice.invoice_url === "string" ? invoice.invoice_url.trim() : "";

      if (!invoiceId || !invoiceUrl) {
        throw new Error("Invoice was created without a usable ID or payment URL");
      }

      // Save to database
      const [insertedPayment] = await db
        .insert(paymentsTable)
        .values({
          userId,
          orderId,
          amount: quote.requestedAmount,
          feePercent: quote.feePercent,
          feeAmount: quote.feeAmount,
          invoiceAmount: quote.invoiceAmount,
          invoiceId,
          invoiceUrl,
          paymentId: "",
          payCurrency,
          payAddress: null,
          payAmount: null,
          status: "waiting",
        })
        .returning();

      logger.info(
        { orderId, amount: quote.requestedAmount, invoiceAmount: quote.invoiceAmount, userId, payCurrency },
        "Deposit invoice created",
      );

      // Build response message
      let details =
        `<b>Cryptocurrency Deposit Invoice</b>\n\n` +
        `<b>Invoice Total:</b> $${quote.invoiceAmount.toFixed(2)}\n` +
        `<b>Pay Currency:</b> ${payCurrency.toUpperCase()}\n` +
        `<b>Order ID:</b> <code>${orderId}</code>\n\n`;

      details +=
        `<b>Open the invoice using the button below and complete the payment.</b>\n` +
        `Your balance will be credited automatically after blockchain confirmation.`;

      ctx.session.pendingDeposit = undefined;
      await ctx.editMessageText(details, {
        parse_mode: "HTML",
        ...depositInvoiceInline(invoiceUrl, insertedPayment.id),
      });
    } catch (e) {
      logger.error({ err: e }, "Failed to create deposit invoice");
      await ctx.editMessageText(
        `Failed to create invoice.\n\n` +
          `<blockquote>` +
          `Error: <code>${escapeHtml(e instanceof Error ? e.message : String(e))}</code>` +
          `</blockquote>\n\n` +
          `Please try again or contact support.`,
        { parse_mode: "HTML", ...backToMenuInline() },
      );
    }
  });

  // ─── Cancel deposit callback ────────────────────────────────────────────────
  bot.action(/^cancel_dep:(\d+)$/, async (ctx) => {
    const paymentId = parseInt(ctx.match[1]);
    const userId = String(ctx.from!.id);

    const [payment] = await db
      .select()
      .from(paymentsTable)
      .where(and(eq(paymentsTable.id, paymentId), eq(paymentsTable.userId, userId)));

    if (!payment) {
      await ctx.answerCbQuery("Deposit request not found.");
      return;
    }

    if (payment.status !== "waiting" && payment.status !== "confirming") {
      await ctx.answerCbQuery("This deposit cannot be cancelled now.");
      return;
    }

    await db
      .update(paymentsTable)
      .set({ status: "failed" })
      .where(eq(paymentsTable.id, paymentId));

    await ctx.answerCbQuery("Deposit cancelled.");
    await ctx.editMessageText(
      "<b>Deposit Request Cancelled</b>\n\n" +
        "<blockquote>" +
        "Your deposit request has been successfully cancelled.\n" +
        "Please do not complete the related invoice payment." +
        "</blockquote>",
      { parse_mode: "HTML", ...mainMenuInline },
    ).catch(() => {});
  });
}

// ─── Text input: deposit amount ─────────────────────────────────────────────────

export async function handleDepositAmountInput(ctx: MyContext): Promise<void> {
  ctx.session.waitingForDepositAmount = false;
  const text = ctx.message && "text" in ctx.message ? ctx.message.text.trim() : "";
  const normalized = text.replace(/[$,\s]/g, "");
  const amount = Number(normalized);

  if (!normalized || !Number.isFinite(amount)) {
    await ctx.reply("❌ Invalid amount. Please enter a valid number.\n\nExample: 10 or 25.50");
    return;
  }
  const roundedAmount = roundUsd(amount);
  if (roundedAmount < MIN_DEPOSIT_AMOUNT) {
    await ctx.reply(`❌ Minimum deposit is $${MIN_DEPOSIT_AMOUNT}.\n\nUse /deposit to try again.`);
    return;
  }
  if (roundedAmount > MAX_DEPOSIT_AMOUNT) {
    await ctx.reply(`❌ Maximum deposit is $${MAX_DEPOSIT_AMOUNT}.\n\nFor larger amounts, make multiple deposits.`);
    return;
  }
  if (Math.abs(amount - roundedAmount) > 0.000001) {
    await ctx.reply("❌ Please use no more than 2 decimal places for USD amounts.");
    return;
  }

  const userId = String(ctx.from!.id);
  const orderId = `deposit_${userId}_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  const quote = buildDepositQuote(roundedAmount, DEFAULT_DEPOSIT_FEE_PERCENT);

  ctx.session.pendingDeposit = {
    amount: quote.requestedAmount,
    orderId,
    createdAt: Date.now(),
  };

  // Build currency keyboard — filter by what NOWPayments supports
  let currencies = [...DEPOSIT_CURRENCIES];
  try {
    const np = getNowPayments();
    const supported = new Set(await np.getCurrencies());
    currencies = currencies.filter((c) => supported.has(c.code));
  } catch (e) {
    logger.warn({ err: e }, "Failed to filter currencies, showing all");
  }
  if (currencies.length === 0) {
    ctx.session.pendingDeposit = undefined;
    await ctx.reply("❌ No deposit currencies are available right now. Please try again shortly.");
    return;
  }

  await ctx.reply(
    `<b>Cryptocurrency Deposit</b>\n\n` +
      `<b>Invoice Total:</b> $${quote.invoiceAmount.toFixed(2)}\n` +
      `<b>Order ID:</b> <code>${orderId}</code>\n\n` +
      `<b>Choose the cryptocurrency to pay with:</b>`,
    { parse_mode: "HTML", ...depositCurrencyInline(currencies) },
  );
}
