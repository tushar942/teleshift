import type { Telegraf } from "telegraf";
import { db, ordersTable, phoneNumbersTable, userBalancesTable } from "../../database/index.js";
import { eq, and, ne } from "drizzle-orm";
import { config } from "../../config/index.js";
import type { MyContext } from "../types.js";
import {
  mainMenuInline,
  paymentConfirmInline,
  fetchOtpInline,
  orderDeliveryInline,
  adminOrderInline,
  rentalDurationInline,
  renewalDurationInline,
} from "../keyboards.js";
import {
  paymentInstructionsMessage,
  purchaseChannelAnnouncement,
  adminNewOrderMessage,
} from "../messages.js";
import {
  getBalance,
  sendToAdmin,
  postToPurchasesChannel,
} from "../db.js";
import { logger } from "../../utils/logger.js";
import { maskPhoneNumber } from "../../utils/helpers.js";

const RENTAL_DAYS = [30, 60, 365] as const;

function isRentalDays(value: number): value is (typeof RENTAL_DAYS)[number] {
  return RENTAL_DAYS.includes(value as (typeof RENTAL_DAYS)[number]);
}

function rentalPrice(
  number: {
    priceUsdt: string;
    rentPrice60Usdt?: string | null;
    rentPrice365Usdt?: string | null;
  },
  rentalDays: number,
): string {
  if (rentalDays === 30) return parseFloat(number.priceUsdt).toFixed(2);
  if (rentalDays === 60) {
    const price = parseFloat(number.rentPrice60Usdt || "0");
    return (price > 0 ? price : parseFloat(number.priceUsdt) * 2).toFixed(2);
  }
  if (rentalDays === 365) {
    const price = parseFloat(number.rentPrice365Usdt || "0");
    return (price > 0 ? price : (parseFloat(number.priceUsdt) * 365) / 30).toFixed(2);
  }
  return "0.00";
}

function rentalLabel(rentalDays: number): string {
  return rentalDays === 365 ? "1 Year" : `${rentalDays} Days`;
}

function addRentalDays(baseDate: Date, rentalDays: number): Date {
  const expiresAt = new Date(baseDate);
  expiresAt.setDate(expiresAt.getDate() + rentalDays);
  return expiresAt;
}

export function registerPurchaseHandlers(bot: Telegraf<MyContext>): void {
  // ─── Buy number ─────────────────────────────────────────────────────────────
  bot.action(/^buy_(\d+)$/, async (ctx) => {
    const numberId = parseInt(ctx.match[1]);
    const [number] = await db
      .select()
      .from(phoneNumbersTable)
      .where(
        and(
          eq(phoneNumbersTable.id, numberId),
          eq(phoneNumbersTable.status, "available"),
          eq(phoneNumbersTable.numberType, "sale"),
        ),
      );

    if (!number) {
      await ctx.answerCbQuery("This number is no longer available.");
      return;
    }

    const userId = String(ctx.from!.id);
    const balance = parseFloat(await getBalance(userId));
    const price = parseFloat(number.priceUsdt);

    if (balance < price) {
      await ctx.answerCbQuery("Insufficient balance.");
      await ctx.editMessageText(
        `<b>Insufficient Balance</b>\n\n` +
          `<blockquote>` +
          `Price: <b>$${price.toFixed(2)} USDT</b>\n` +
          `Your Balance: <b>$${balance.toFixed(2)} USDT</b>\n` +
          `Needed: <b>$${(price - balance).toFixed(2)} USDT</b>\n\n` +
          `Please deposit funds to continue with your purchase.` +
          `</blockquote>`,
        { parse_mode: "HTML", ...mainMenuInline },
      ).catch(() => {});
      return;
    }

    const [order] = await db
      .insert(ordersTable)
      .values({
        telegramUserId: userId,
        telegramUsername: ctx.from!.username ?? null,
        phoneNumberId: numberId,
        rentalDays: 0,
        rentalPriceUsdt: price.toFixed(2),
        status: "pending_payment",
        cryptoAddress: config.USDT_ADDRESS,
      })
      .returning();

    await ctx.answerCbQuery("Order created!");
    await ctx.editMessageText(
      paymentInstructionsMessage(
        order.id,
        price.toFixed(2),
        number.number,
        0,
        config.USDT_ADDRESS,
        config.BTC_ADDRESS,
        config.TON_ADDRESS,
      ),
      { parse_mode: "HTML", ...paymentConfirmInline(order.id) },
    ).catch(() => {});
  });

  // ─── Create rental order ────────────────────────────────────────────────────
  bot.action(/^rent_buy:(\d+):(30|60|365)$/, async (ctx) => {
    const numberId = parseInt(ctx.match[1]);
    const rentalDays = parseInt(ctx.match[2]);

    if (!isRentalDays(rentalDays)) {
      await ctx.answerCbQuery("Invalid rental duration.");
      return;
    }

    const [number] = await db
      .select()
      .from(phoneNumbersTable)
      .where(
        and(
          eq(phoneNumbersTable.id, numberId),
          eq(phoneNumbersTable.status, "available"),
          eq(phoneNumbersTable.numberType, "rent"),
        ),
      );

    if (!number) {
      await ctx.answerCbQuery("This number is no longer available.");
      return;
    }

    const userId = String(ctx.from!.id);
    const balance = parseFloat(await getBalance(userId));
    const price = parseFloat(rentalPrice(number, rentalDays));

    // Check if user has sufficient balance
    if (balance < price) {
      await ctx.answerCbQuery("Insufficient balance.");
      await ctx.editMessageText(
        `<b>Insufficient Balance</b>\n\n` +
          `<blockquote>` +
          `Price: <b>$${price} USDT</b>\n` +
          `Rental: <b>${rentalLabel(rentalDays)}</b>\n` +
          `Your Balance: <b>$${balance.toFixed(2)} USDT</b>\n` +
          `Needed: <b>$${(price - balance).toFixed(2)} USDT</b>\n\n` +
          `Please deposit funds to continue with your purchase.` +
          `</blockquote>`,
        { parse_mode: "HTML", ...mainMenuInline }
      ).catch(() => {});
      return;
    }

    const [order] = await db
      .insert(ordersTable)
      .values({
        telegramUserId: userId,
        telegramUsername: ctx.from!.username ?? null,
        phoneNumberId: numberId,
        rentalDays,
        rentalPriceUsdt: price.toFixed(2),
        status: "pending_payment",
        cryptoAddress: config.USDT_ADDRESS,
      })
      .returning();

    await ctx.answerCbQuery("Order created!");
    await ctx.editMessageText(
      paymentInstructionsMessage(
        order.id,
        price.toFixed(2),
        number.number,
        rentalDays,
        config.USDT_ADDRESS,
        config.BTC_ADDRESS,
        config.TON_ADDRESS,
      ),
      { parse_mode: "HTML", ...paymentConfirmInline(order.id) },
    ).catch(() => {});
  });

  // ─── Pay from balance ───────────────────────────────────────────────────────
  bot.action(/^paybal_(\d+)$/, async (ctx) => {
    const orderId = parseInt(ctx.match[1]);
    const userId = String(ctx.from!.id);

    try {
      const result = await db.transaction(async (tx) => {
        // 1. Lock the order row
        const [order] = await tx
          .select()
          .from(ordersTable)
          .where(and(eq(ordersTable.id, orderId), eq(ordersTable.telegramUserId, userId)))
          .for("update");

        if (!order) {
          return { error: "Order not found." };
        }
        if (order.status !== "pending_payment") {
          return { error: "Order is not pending payment." };
        }

        // 2. Lock the phone number row
        const [number] = await tx
          .select()
          .from(phoneNumbersTable)
          .where(eq(phoneNumbersTable.id, order.phoneNumberId))
          .for("update");

        if (!number) {
          return { error: "Number not found." };
        }
        if (number.status !== "available") {
          return { error: "This number has already been purchased, rented, or reserved." };
        }

        // 3. Lock/Get user balance row
        const [balanceRow] = await tx
          .select()
          .from(userBalancesTable)
          .where(eq(userBalancesTable.telegramUserId, userId))
          .for("update");

        const balance = balanceRow ? parseFloat(balanceRow.balanceUsdt) : 0.0;
        const price =
          number.numberType === "rent"
            ? parseFloat(rentalPrice(number, order.rentalDays))
            : parseFloat(number.priceUsdt);

        if (balance < price) {
          return { error: `Insufficient balance. You have $${balance.toFixed(2)} USDT.` };
        }

        // 4. Deduct balance
        const newBal = (balance - price).toFixed(2);
        if (balanceRow) {
          await tx
            .update(userBalancesTable)
            .set({
              balanceUsdt: newBal,
              telegramUsername: ctx.from!.username ?? null,
              updatedAt: new Date(),
            })
            .where(eq(userBalancesTable.telegramUserId, userId));
        } else {
          await tx
            .insert(userBalancesTable)
            .values({
              telegramUserId: userId,
              telegramUsername: ctx.from!.username ?? null,
              balanceUsdt: newBal,
            });
        }

        const now = new Date();
        const orderUpdate =
          number.numberType === "rent"
            ? {
                status: "pending_approval" as const,
                txHash: "balance_payment",
                updatedAt: now,
              }
            : {
                status: "approved" as const,
                txHash: "balance_payment",
                deliveryApiToken: number.apiToken,
                deliveredAt: now,
                updatedAt: now,
              };

        await tx.update(ordersTable).set(orderUpdate).where(eq(ordersTable.id, orderId));

        if (number.numberType === "sale") {
          await tx
            .update(phoneNumbersTable)
            .set({ status: "sold" })
            .where(eq(phoneNumbersTable.id, order.phoneNumberId));
        }

        return {
          success: true,
          newBal,
          price: price.toFixed(2),
          rentalDays: order.rentalDays,
          numberType: number.numberType,
          label: number.label,
          number: number.number,
        };
      });

      if (result.error) {
        await ctx.answerCbQuery(result.error);
        return;
      }

      const successResult = result as {
        success: boolean;
        newBal: string;
        price: string;
        rentalDays: number;
        numberType: string;
        label: string;
        number: string;
      };
      const { newBal, price, rentalDays, numberType, label } = successResult;

      await ctx.answerCbQuery("Payment successful!");
      if (numberType === "rent") {
        await ctx.editMessageText(
          `<b>Payment Successful</b>\n\n` +
            `<blockquote>` +
            `Paid: <b>$${price} USDT</b> from balance\n` +
            `Rental: <b>${rentalLabel(rentalDays)}</b>\n` +
            `Remaining balance: <b>$${newBal} USDT</b>` +
            `</blockquote>\n\n` +
            `Within 24 hours your session will be delivered in My Orders.`,
          { parse_mode: "HTML", ...orderDeliveryInline() },
        ).catch(() => {});
      } else {
        await ctx.editMessageText(
          `<b>Payment Successful</b>\n\n` +
            `<blockquote>` +
            `Paid: <b>$${price} USDT</b> from balance\n` +
            `Remaining balance: <b>$${newBal} USDT</b>` +
            `</blockquote>\n\n` +
            `Your order is ready.`,
          { parse_mode: "HTML", ...fetchOtpInline(orderId) },
        ).catch(() => {});
      }

      const [row] = await db
        .select({ order: ordersTable, number: phoneNumbersTable })
        .from(ordersTable)
        .innerJoin(
          phoneNumbersTable,
          eq(ordersTable.phoneNumberId, phoneNumbersTable.id),
        )
        .where(eq(ordersTable.id, orderId));

      if (row && numberType === "rent") {
        const username = row.order.telegramUsername
          ? `@${row.order.telegramUsername}`
          : row.order.telegramUserId;
        await sendToAdmin(
          ctx.telegram,
          adminNewOrderMessage(row.order, row.number.number, username),
          adminOrderInline(orderId),
        );
      } else if (row) {
        await postToPurchasesChannel(
          ctx.telegram,
          purchaseChannelAnnouncement(orderId, label, price, userId, 0),
        );
      }
    } catch (error) {
      logger.error({ error, orderId, userId }, "Error during balance payment transaction");
      await ctx.answerCbQuery("An error occurred during payment processing. Please try again.");
    }
  });

  // ─── Renew delivered rental ────────────────────────────────────────────────
  bot.action(/^renew_(\d+)$/, async (ctx) => {
    const orderId = parseInt(ctx.match[1]);
    const userId = String(ctx.from!.id);

    const [row] = await db
      .select({ order: ordersTable, number: phoneNumbersTable })
      .from(ordersTable)
      .innerJoin(
        phoneNumbersTable,
        eq(ordersTable.phoneNumberId, phoneNumbersTable.id),
      )
      .where(and(eq(ordersTable.id, orderId), eq(ordersTable.telegramUserId, userId)));

    if (!row) {
      await ctx.answerCbQuery("Order not found.");
      return;
    }
    if (row.order.status !== "approved" && row.order.status !== "completed") {
      await ctx.answerCbQuery("Order is not delivered yet.");
      return;
    }
    if (!row.order.deliveryApiToken) {
      await ctx.answerCbQuery("Delivery API is not connected yet.");
      return;
    }

    await ctx.answerCbQuery();
    await ctx.editMessageText(
      `<b>Renew Account</b>\n\n` +
        `<blockquote>` +
        `Order: #${orderId}\n` +
        `Number: <code>${maskPhoneNumber(row.number.number)}</code>\n` +
        `Current expiry: <b>${row.order.expiresAt ? row.order.expiresAt.toLocaleDateString() : "not set"}</b>\n\n` +
        `30 Days: <b>$${rentalPrice(row.number, 30)} USDT</b>\n` +
        `60 Days: <b>$${rentalPrice(row.number, 60)} USDT</b>\n` +
        `1 Year: <b>$${rentalPrice(row.number, 365)} USDT</b>` +
        `</blockquote>`,
      { parse_mode: "HTML", ...renewalDurationInline(orderId) },
    ).catch(() => {});
  });

  bot.action(/^renew_pay:(\d+):(30|60|365)$/, async (ctx) => {
    const orderId = parseInt(ctx.match[1]);
    const rentalDays = parseInt(ctx.match[2]);
    const userId = String(ctx.from!.id);

    if (!isRentalDays(rentalDays)) {
      await ctx.answerCbQuery("Invalid renewal duration.");
      return;
    }

    try {
      const result = await db.transaction(async (tx) => {
        const [row] = await tx
          .select({ order: ordersTable, number: phoneNumbersTable })
          .from(ordersTable)
          .innerJoin(
            phoneNumbersTable,
            eq(ordersTable.phoneNumberId, phoneNumbersTable.id),
          )
          .where(and(eq(ordersTable.id, orderId), eq(ordersTable.telegramUserId, userId)))
          .for("update");

        if (!row) return { error: "Order not found." };
        if (row.order.status !== "approved" && row.order.status !== "completed") {
          return { error: "Order is not delivered yet." };
        }
        if (!row.order.deliveryApiToken) {
          return { error: "Delivery API is not connected yet." };
        }

        const [balanceRow] = await tx
          .select()
          .from(userBalancesTable)
          .where(eq(userBalancesTable.telegramUserId, userId))
          .for("update");

        const balance = balanceRow ? parseFloat(balanceRow.balanceUsdt) : 0.0;
        const price = parseFloat(rentalPrice(row.number, rentalDays));
        if (balance < price) {
          return { error: `Insufficient balance. You have $${balance.toFixed(2)} USDT.` };
        }

        const newBal = (balance - price).toFixed(2);
        await tx
          .update(userBalancesTable)
          .set({
            balanceUsdt: newBal,
            telegramUsername: ctx.from!.username ?? null,
            updatedAt: new Date(),
          })
          .where(eq(userBalancesTable.telegramUserId, userId));

        const now = new Date();
        const baseDate =
          row.order.expiresAt && row.order.expiresAt.getTime() > now.getTime()
            ? row.order.expiresAt
            : now;
        const expiresAt = addRentalDays(baseDate, rentalDays);
        const totalRentalDays = row.order.rentalDays + rentalDays;
        const totalPaid = (
          parseFloat(row.order.rentalPriceUsdt || "0") + price
        ).toFixed(2);

        await tx
          .update(ordersTable)
          .set({
            rentalDays: totalRentalDays,
            rentalPriceUsdt: totalPaid,
            expiresAt,
            updatedAt: now,
          })
          .where(eq(ordersTable.id, orderId));

        return {
          success: true,
          newBal,
          price: price.toFixed(2),
          expiresAt,
          rentalDays,
        };
      });

      if (result.error) {
        await ctx.answerCbQuery(result.error);
        return;
      }

      const renewed = result as {
        success: true;
        newBal: string;
        price: string;
        expiresAt: Date;
        rentalDays: number;
      };

      await ctx.answerCbQuery("Renewal successful!");
      await ctx.editMessageText(
        `<b>Renewal Successful</b>\n\n` +
          `<blockquote>` +
          `Renewed: <b>${rentalLabel(renewed.rentalDays)}</b>\n` +
          `Paid: <b>$${renewed.price} USDT</b>\n` +
          `New expiry: <b>${renewed.expiresAt.toLocaleDateString()}</b>\n` +
          `Remaining balance: <b>$${renewed.newBal} USDT</b>` +
          `</blockquote>`,
        { parse_mode: "HTML", ...orderDeliveryInline() },
      ).catch(() => {});
    } catch (error) {
      logger.error({ error, orderId, userId }, "Error during renewal payment transaction");
      await ctx.answerCbQuery("An error occurred during renewal. Please try again.");
    }
  });

  // ─── I've sent payment ──────────────────────────────────────────────────────
  bot.action(/^paid_(\d+)$/, async (ctx) => {
    const orderId = parseInt(ctx.match[1]);
    ctx.session = { waitingForTxHash: orderId };
    await ctx.answerCbQuery();
    await ctx.editMessageText(
      "<b>Submit Transaction</b>\n\n" +
        "<blockquote>" +
        "Please paste your transaction hash (TX ID) below so we can verify your payment." +
        "</blockquote>",
      { parse_mode: "HTML" },
    ).catch(() => {});
  });

  // ─── Cancel order ───────────────────────────────────────────────────────────
  bot.action(/^cancel_(\d+)$/, async (ctx) => {
    const orderId = parseInt(ctx.match[1]);
    const userId = String(ctx.from!.id);
    const [order] = await db
      .select()
      .from(ordersTable)
      .where(
        and(eq(ordersTable.id, orderId), eq(ordersTable.telegramUserId, userId)),
      );

    if (!order) {
      await ctx.answerCbQuery("Order not found.");
      return;
    }

    if (order.status !== "pending_payment") {
      await ctx.answerCbQuery("Paid orders cannot be cancelled here. Contact support.");
      return;
    }

    await db
      .update(ordersTable)
      .set({ status: "rejected", updatedAt: new Date() })
      .where(eq(ordersTable.id, orderId));

    await ctx.answerCbQuery("Order cancelled.");
    await ctx.editMessageText(
      "Order cancelled. The number is available again.",
      { parse_mode: "HTML", ...mainMenuInline },
    ).catch(() => {});
  });
}

// ─── Text input: TX Hash ────────────────────────────────────────────────────────

export async function handleTxHashInput(ctx: MyContext): Promise<void> {
  const orderId = ctx.session.waitingForTxHash!;
  ctx.session.waitingForTxHash = undefined;
  const text = ctx.message && "text" in ctx.message ? ctx.message.text.trim() : "";

  if (!text || text.length < 8) {
    await ctx.reply(
      "❌ <b>Invalid Transaction Hash</b>\n\n" +
        "Please provide a valid transaction hash (TX ID). Use /start to return to menu.",
      { parse_mode: "HTML", ...mainMenuInline }
    );
    return;
  }

  // Check if this txHash is already used in a non-rejected order
  const [existingHashOrder] = await db
    .select()
    .from(ordersTable)
    .where(
      and(
        eq(ordersTable.txHash, text),
        ne(ordersTable.status, "rejected"),
        ne(ordersTable.id, orderId)
      )
    );

  if (existingHashOrder) {
    await ctx.reply(
      "❌ <b>Duplicate Transaction Hash</b>\n\n" +
        "This transaction hash has already been submitted for another order. " +
        "If you believe this is an error, please contact support.",
      { parse_mode: "HTML", ...mainMenuInline }
    );
    return;
  }

  await db
    .update(ordersTable)
    .set({ txHash: text, status: "pending_approval", updatedAt: new Date() })
    .where(eq(ordersTable.id, orderId));

  await ctx.reply(
    `TX hash received. Our team will verify your payment shortly.\n\n` +
      `<blockquote>` +
      `Order ID: <b>#${orderId}</b>` +
      `</blockquote>`,
    { parse_mode: "HTML", ...mainMenuInline },
  );

  const [row] = await db
    .select({ order: ordersTable, number: phoneNumbersTable })
    .from(ordersTable)
    .innerJoin(
      phoneNumbersTable,
      eq(ordersTable.phoneNumberId, phoneNumbersTable.id),
    )
    .where(eq(ordersTable.id, orderId));

  if (row) {
    const username = row.order.telegramUsername
      ? `@${row.order.telegramUsername}`
      : row.order.telegramUserId;
    await sendToAdmin(
      ctx.telegram,
      adminNewOrderMessage(row.order, row.number.number, username),
      adminOrderInline(orderId),
    );
  }
}
