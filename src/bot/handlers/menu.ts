import type { Telegraf } from "telegraf";
import { Markup } from "telegraf";
import { db, phoneNumbersTable, ordersTable } from "../../database/index.js";
import { eq, and } from "drizzle-orm";
import type { MyContext } from "../types.js";
import { resetSession } from "../types.js";
import {
  mainMenuInline,
  backToMenuInline,
  fetchOtpInline,
  renewOrderInline,
  channelLinkInline,
  categoryListInline,
  categoryBrowseInline,
  rentalDurationInline,
} from "../keyboards.js";
import {
  welcomeMessage,
  howItWorksMessage,
  numberListItem,
  numberDetailMessage,
  orderStatusMessage,
  balanceMessage,
} from "../messages.js";
import { numberDetailInline } from "../keyboards.js";
import { getBalance, getSetting } from "../db.js";
import { escapeHtml } from "../../utils/helpers.js";

export function registerMenuHandlers(bot: Telegraf<MyContext>): void {
  // ─── /start ─────────────────────────────────────────────────────────────────
  bot.start(async (ctx) => {
    resetSession(ctx);
    const removal = await ctx.reply(".", Markup.removeKeyboard());
    await ctx.deleteMessage(removal.message_id).catch(() => {});
    await ctx.reply(welcomeMessage(ctx.from.first_name), {
      parse_mode: "HTML",
      ...mainMenuInline,
    });
  });

  // ─── Main menu ──────────────────────────────────────────────────────────────
  bot.action("menu_main", async (ctx) => {
    resetSession(ctx);
    await ctx.answerCbQuery();
    await ctx
      .editMessageText("<b>Welcome back! Choose an option:</b>", {
        parse_mode: "HTML",
        ...mainMenuInline,
      })
      .catch(() => ctx.reply("Main menu:", mainMenuInline));
  });

  // ─── Browse numbers ─────────────────────────────────────────────────────────
  bot.action("menu_browse", async (ctx) => {
    resetSession(ctx);
    const userId = String(ctx.from!.id);

    await ctx.answerCbQuery();

    // 2. Retrieve all available numbers to group by category
    const numbers = await db
      .select()
      .from(phoneNumbersTable)
      .where(
        and(
          eq(phoneNumbersTable.status, "available"),
          eq(phoneNumbersTable.numberType, "sale"),
        ),
      );

    const categorySet = new Set<string>();
    for (const n of numbers) {
      categorySet.add(n.category || "Telegram");
    }
    const categories = Array.from(categorySet).sort();

    if (categories.length === 0) {
      await ctx
        .editMessageText(
          "No numbers available right now. Check back soon!",
          backToMenuInline(),
        )
        .catch(() => {});
      return;
    }

    // 3. Show category folders
    await ctx
      .editMessageText(
        "<b>Browse Numbers</b>\n\n" +
          "<blockquote>" +
          "Select a category folder to browse available numbers:" +
          "</blockquote>",
        { parse_mode: "HTML", ...categoryListInline(categories) },
      )
      .catch(() => {});
  });

  // ─── Rental days ────────────────────────────────────────────────────────────
  bot.action("menu_days", async (ctx) => {
    resetSession(ctx);
    await ctx.answerCbQuery();
    await ctx
      .editMessageText(
        "<b>Select Rental Days</b>\n\n" +
          "<blockquote>" +
          "Choose how long you want to rent a number:" +
          "</blockquote>",
        { parse_mode: "HTML", ...rentalDurationInline() },
      )
      .catch(() => {});
  });

  bot.action(/^rent_days:(30|60|365)$/, async (ctx) => {
    const rentalDays = parseInt(ctx.match[1]);
    const rentalLabel = rentalDays === 365 ? "1 year" : `${rentalDays} days`;
    await ctx.answerCbQuery(`${rentalLabel} selected`);

    const numbers = await db
      .select()
      .from(phoneNumbersTable)
      .where(
        and(
          eq(phoneNumbersTable.status, "available"),
          eq(phoneNumbersTable.numberType, "rent"),
        ),
      );

    const categorySet = new Set<string>();
    for (const n of numbers) {
      categorySet.add(n.category || "Telegram");
    }
    const categories = Array.from(categorySet).sort();

    if (categories.length === 0) {
      await ctx
        .editMessageText(
          "No numbers available right now. Check back soon!",
          backToMenuInline(),
        )
        .catch(() => {});
      return;
    }

    await ctx
      .editMessageText(
        `<b>${rentalLabel} Rental</b>\n\n` +
          "<blockquote>" +
          "Select a category folder to browse available numbers:" +
          "</blockquote>",
        { parse_mode: "HTML", ...categoryListInline(categories, rentalDays) },
      )
      .catch(() => {});
  });

  // ─── Paginated category browse ──────────────────────────────────────────────
  bot.action(/^browse_cat:(.+):(\d+)$/, async (ctx) => {
    const category = ctx.match[1];
    const page = parseInt(ctx.match[2]);
    const userId = String(ctx.from!.id);

    await ctx.answerCbQuery();

    // 2. Fetch all numbers in this category
    const numbers = await db
      .select()
      .from(phoneNumbersTable)
      .where(
        and(
          eq(phoneNumbersTable.status, "available"),
          eq(phoneNumbersTable.numberType, "sale"),
          eq(phoneNumbersTable.category, category)
        )
      );

    const total = numbers.length;
    const totalPages = Math.ceil(total / 10);

    if (total === 0) {
      await ctx
        .editMessageText(
          `No numbers available in category <b>${escapeHtml(category)}</b> right now.`,
          { parse_mode: "HTML", ...backToMenuInline() }
        )
        .catch(() => {});
      return;
    }

    if (page < 0 || (totalPages > 0 && page >= totalPages)) {
      await ctx.answerCbQuery("Invalid page.");
      return;
    }

    const offset = page * 10;
    const pageNumbers = numbers.slice(offset, offset + 10);
    const list = pageNumbers.map((n, i) => numberListItem(n, offset + i)).join("\n");

    await ctx
      .editMessageText(
        `<b>Category: ${escapeHtml(category)}</b>\n\n` +
          `${list}\n\n` +
          `<blockquote>` +
          `Select a number to buy by clicking the corresponding button below:` +
          `</blockquote>`,
        {
          parse_mode: "HTML",
          ...categoryBrowseInline(pageNumbers, page, totalPages, category),
        }
      )
      .catch(() => {});
  });

  bot.action(/^browse_cat_days:(30|60|365):(.+):(\d+)$/, async (ctx) => {
    const rentalDays = parseInt(ctx.match[1]);
    const rentalLabel = rentalDays === 365 ? "1 year" : `${rentalDays} days`;
    const category = decodeURIComponent(ctx.match[2]);
    const page = parseInt(ctx.match[3]);

    await ctx.answerCbQuery();

    const numbers = await db
      .select()
      .from(phoneNumbersTable)
      .where(
        and(
          eq(phoneNumbersTable.status, "available"),
          eq(phoneNumbersTable.numberType, "rent"),
          eq(phoneNumbersTable.category, category)
        )
      );

    const total = numbers.length;
    const totalPages = Math.ceil(total / 10);

    if (total === 0) {
      await ctx
        .editMessageText(
          `No numbers available in category <b>${escapeHtml(category)}</b> right now.`,
          { parse_mode: "HTML", ...backToMenuInline() }
        )
        .catch(() => {});
      return;
    }

    if (page < 0 || (totalPages > 0 && page >= totalPages)) {
      await ctx.answerCbQuery("Invalid page.");
      return;
    }

    const offset = page * 10;
    const pageNumbers = numbers.slice(offset, offset + 10);
    const list = pageNumbers.map((n, i) => numberListItem(n, offset + i)).join("\n");

    await ctx
      .editMessageText(
        `<b>Category: ${escapeHtml(category)}</b>\n` +
          `<b>Rental: ${rentalLabel}</b>\n\n` +
          `${list}\n\n` +
          `<blockquote>` +
          `Select a number to rent by clicking the corresponding button below:` +
          `</blockquote>`,
        {
          parse_mode: "HTML",
          ...categoryBrowseInline(pageNumbers, page, totalPages, category, rentalDays),
        }
      )
      .catch(() => {});
  });

  // ─── My orders ──────────────────────────────────────────────────────────────
  bot.action("menu_orders", async (ctx) => {
    resetSession(ctx);
    await ctx.answerCbQuery();
    const userId = String(ctx.from!.id);
    const orders = await db
      .select({ order: ordersTable, number: phoneNumbersTable })
      .from(ordersTable)
      .innerJoin(
        phoneNumbersTable,
        eq(ordersTable.phoneNumberId, phoneNumbersTable.id),
      )
      .where(eq(ordersTable.telegramUserId, userId));

    if (orders.length === 0) {
      await ctx
        .editMessageText("You have no orders yet.", backToMenuInline())
        .catch(() => ctx.reply("You have no orders yet.", backToMenuInline()));
      return;
    }

    await ctx
      .editMessageText(`<b>Your Orders</b> (${orders.length} total):`, {
        parse_mode: "HTML",
        ...backToMenuInline(),
      })
      .catch(() =>
        ctx.reply(`<b>Your Orders</b> (${orders.length} total):`, {
          parse_mode: "HTML",
          ...backToMenuInline(),
        }),
      );

    for (const { order, number } of orders) {
      const canFetch =
        (order.status === "approved" || order.status === "completed") &&
        !!order.deliveryApiToken &&
        (!order.expiresAt || order.expiresAt.getTime() > Date.now());
      const canRenew =
        (order.status === "approved" || order.status === "completed") &&
        !!order.deliveryApiToken &&
        number.numberType === "rent";
      await ctx.reply(orderStatusMessage(order, number.number), {
        parse_mode: "HTML",
        ...(canFetch
          ? fetchOtpInline(order.id, canRenew)
          : canRenew
            ? renewOrderInline(order.id)
            : backToMenuInline()),
      });
    }
  });

  // ─── Balance ────────────────────────────────────────────────────────────────
  bot.action("menu_balance", async (ctx) => {
    resetSession(ctx);
    await ctx.answerCbQuery();
    const userId = String(ctx.from!.id);
    const balance = await getBalance(userId);
    await ctx
      .editMessageText(balanceMessage(balance, userId), {
        parse_mode: "HTML",
        ...backToMenuInline(),
      })
      .catch(() =>
        ctx.reply(balanceMessage(balance, userId), {
          parse_mode: "HTML",
          ...backToMenuInline(),
        }),
      );
  });

  // ─── Purchases channel ─────────────────────────────────────────────────────
  bot.action("menu_purchases", async (ctx) => {
    resetSession(ctx);
    await ctx.answerCbQuery();
    const channelUrl = await getSetting("purchases_channel_url");

    if (!channelUrl) {
      await ctx
        .editMessageText(
          "The purchases channel has not been configured yet.",
          backToMenuInline(),
        )
        .catch(() =>
          ctx.reply("Purchases channel not configured yet.", backToMenuInline()),
        );
      return;
    }

    await ctx
      .editMessageText(
        "<b>Purchases Channel</b>\n\nJoin our channel to see all verified purchases in real-time!",
        { parse_mode: "HTML", ...channelLinkInline(channelUrl) },
      )
      .catch(() =>
        ctx.reply("<b>Purchases Channel</b>\n\nJoin our channel!", {
          parse_mode: "HTML",
          ...channelLinkInline(channelUrl),
        }),
      );
  });

  // ─── How it works ───────────────────────────────────────────────────────────
  bot.action("menu_howto", async (ctx) => {
    resetSession(ctx);
    await ctx.answerCbQuery();
    await ctx
      .editMessageText(howItWorksMessage(), {
        parse_mode: "HTML",
        ...backToMenuInline(),
      })
      .catch(() =>
        ctx.reply(howItWorksMessage(), {
          parse_mode: "HTML",
          ...backToMenuInline(),
        }),
      );
  });

  // ─── Support ────────────────────────────────────────────────────────────────
  bot.action("menu_support", async (ctx) => {
    resetSession(ctx);
    await ctx.answerCbQuery();
    await ctx
      .editMessageText(
        "<b>Support</b>\n\nFor help, contact: @legitredeye\n\nPlease include your Order ID in your message.",
        { parse_mode: "HTML", ...backToMenuInline() },
      )
      .catch(() =>
        ctx.reply("Contact @legitredeye with your Order ID.", backToMenuInline()),
      );
  });
}
