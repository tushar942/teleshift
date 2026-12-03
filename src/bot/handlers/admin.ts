import type { Telegraf } from "telegraf";
import {
  db,
  ordersTable,
  phoneNumbersTable,
} from "../../database/index.js";
import { eq } from "drizzle-orm";
import type { MyContext } from "../types.js";
import { isAdmin } from "../types.js";
import {
  mainMenuInline,
  adminOrderInline,
  fetchOtpInline,
} from "../keyboards.js";
import {
  purchaseChannelAnnouncement,
  adminNewOrderMessage,
} from "../messages.js";
import {
  getSetting,
  setSetting,
  adjustBalance,
  sendToAdmin,
  postToPurchasesChannel,
} from "../db.js";
import { logger } from "../../utils/logger.js";
import { escapeHtml } from "../../utils/helpers.js";
import { config } from "../../config/index.js";

function normalizeWebhookUrl(text: string): { value?: string; error?: string } {
  const value = text.trim().replace(/\/+$/, "");
  if (!value) return { error: "Webhook URL cannot be empty." };

  let parsed: URL;
  try {
    parsed = new URL(value);
  } catch {
    return { error: "Invalid URL. Example: https://your-domain.com" };
  }

  if (parsed.protocol !== "https:") {
    return { error: "Webhook URL must start with https://." };
  }
  if (!parsed.hostname || parsed.hostname === "localhost" || parsed.hostname === "127.0.0.1") {
    return { error: "Webhook URL must be a public HTTPS domain." };
  }
  if (parsed.pathname !== "/" || parsed.search || parsed.hash) {
    return { error: "Send only the base URL, e.g. https://your-domain.com" };
  }

  return { value };
}

function calculateExpiryDate(rentalDays: number): Date {
  const expiresAt = new Date();
  expiresAt.setDate(expiresAt.getDate() + rentalDays);
  return expiresAt;
}

function parseDeliveryInput(text: string): {
  deliveryNumber: string;
  apiToken: string;
  expiresAt?: Date;
  error?: string;
} {
  const normalized = text.trim();
  if (!normalized) {
    return {
      deliveryNumber: "",
      apiToken: "",
      error: "Send delivery as +number|api_token or +number|api_token|YYYY-MM-DD.",
    };
  }
  if (normalized.includes("\n")) {
    return { deliveryNumber: "", apiToken: "", error: "Use one line only: +number|api_token|YYYY-MM-DD." };
  }
  if (normalized.includes("||")) {
    return { deliveryNumber: "", apiToken: "", error: "Do not use empty fields between separators." };
  }

  const parts = normalized.split("|").map((part) => part.trim());
  if (parts.length !== 2 && parts.length !== 3) {
    return {
      deliveryNumber: "",
      apiToken: "",
      error: "Use only +number|api_token or +number|api_token|YYYY-MM-DD.",
    };
  }

  const deliveryNumber = validatePhoneNumberInput(parts[0]);
  if (deliveryNumber.error) {
    return { deliveryNumber: "", apiToken: "", error: `Delivery ${deliveryNumber.error.toLowerCase()}` };
  }

  const apiToken = parts[1] ?? "";
  if (!/^[A-Za-z0-9_-]{6,256}$/.test(apiToken)) {
    return {
      deliveryNumber: deliveryNumber.value!,
      apiToken,
      error: "API token must be 6-256 characters and contain only letters, numbers, underscores, or hyphens.",
    };
  }

  if (!parts[2]) return { deliveryNumber: deliveryNumber.value!, apiToken };

  const dateMatch = parts[2].match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!dateMatch) {
    return { deliveryNumber: deliveryNumber.value!, apiToken, error: "Invalid expiry date. Use YYYY-MM-DD." };
  }

  const year = Number(dateMatch[1]);
  const month = Number(dateMatch[2]);
  const day = Number(dateMatch[3]);
  const expiresAt = new Date(year, month - 1, day, 23, 59, 59, 999);
  const isRealDate =
    expiresAt.getFullYear() === year &&
    expiresAt.getMonth() === month - 1 &&
    expiresAt.getDate() === day;

  if (!isRealDate) {
    return {
      deliveryNumber: deliveryNumber.value!,
      apiToken,
      error: "Invalid expiry date. Use a real calendar date in YYYY-MM-DD format.",
    };
  }
  if (expiresAt.getTime() <= Date.now()) {
    return { deliveryNumber: deliveryNumber.value!, apiToken, error: "Expiry date must be in the future." };
  }

  return { deliveryNumber: deliveryNumber.value!, apiToken, expiresAt };
}

function validatePhoneNumberInput(text: string): { value?: string; error?: string } {
  const value = text.trim();
  if (!value) return { error: "Number cannot be empty." };
  if (value.includes("\n") || value.includes("|")) {
    return { error: "Number must be one line and cannot contain |." };
  }
  if (!/^\+[1-9]\d{6,15}$/.test(value)) {
    return { error: "Number must be in international format, e.g. +12176863114." };
  }
  return { value };
}

function validateApiTokenInput(text: string): { value?: string; error?: string } {
  const value = text.trim();
  if (!/^[A-Za-z0-9_-]{6,256}$/.test(value)) {
    return {
      error: "API token must be 6-256 characters and contain only letters, numbers, underscores, or hyphens.",
    };
  }
  return { value };
}

function validateShortTextInput(
  text: string,
  field: string,
  minLength: number,
  maxLength: number,
): { value?: string; error?: string } {
  const value = text.trim().replace(/\s+/g, " ");
  if (value.length < minLength || value.length > maxLength) {
    return { error: `${field} must be ${minLength}-${maxLength} characters.` };
  }
  if (value.includes("|") || value.includes("\n")) {
    return { error: `${field} must be one line and cannot contain |.` };
  }
  if (!/^[A-Za-z0-9 .,_()+-]+$/.test(value)) {
    return { error: `${field} contains unsupported characters.` };
  }
  return { value };
}

function validatePriceInput(text: string): { value?: string; error?: string } {
  const value = text.trim();
  if (!/^\d{1,5}(\.\d{1,2})?$/.test(value)) {
    return { error: "Price must be a positive USDT amount with up to 2 decimals, e.g. 5 or 5.00." };
  }
  const price = Number(value);
  if (!Number.isFinite(price) || price <= 0) {
    return { error: "Price must be greater than 0." };
  }
  return { value: price.toFixed(2) };
}

async function numberExists(number: string): Promise<boolean> {
  const [existing] = await db
    .select({ id: phoneNumbersTable.id })
    .from(phoneNumbersTable)
    .where(eq(phoneNumbersTable.number, number));

  return !!existing;
}

async function promptDelivery(ctx: MyContext, orderId: number): Promise<void> {
  const [row] = await db
    .select({ order: ordersTable, number: phoneNumbersTable })
    .from(ordersTable)
    .innerJoin(
      phoneNumbersTable,
      eq(ordersTable.phoneNumberId, phoneNumbersTable.id),
    )
    .where(eq(ordersTable.id, orderId));

  if (!row) {
    await ctx.reply("Order not found.");
    return;
  }
  if (row.order.status === "approved" || row.order.status === "completed") {
    await ctx.reply(`Order #${orderId} has already been delivered.`);
    return;
  }
  if (row.order.status === "rejected") {
    await ctx.reply(`Order #${orderId} is rejected and cannot be delivered.`);
    return;
  }
  if (row.order.status !== "pending_approval") {
    await ctx.reply(`Order #${orderId} is not paid yet.`);
    return;
  }
  if (row.number.numberType !== "rent") {
    await ctx.reply(`Order #${orderId} is not a rental order.`);
    return;
  }

  ctx.session = { waitingForDelivery: orderId };
  await ctx.reply(
    `<b>Deliver Order #${orderId}</b>\n\n` +
      `<blockquote>` +
      `User: <code>${row.order.telegramUserId}</code>\n` +
      `Selected demo: <code>${escapeHtml(row.number.number)}</code>\n` +
      `Rental: <b>${row.order.rentalDays} days</b>\n` +
      `Amount: <b>$${row.order.rentalPriceUsdt} USDT</b>` +
      `</blockquote>\n\n` +
      `Send delivery data as:\n` +
      `<code>+number|api_token|YYYY-MM-DD</code>\n\n` +
      `Or send <code>+number|api_token</code> to auto-set expiry from rental days.\n\n` +
      `The selected rent number is demo only. The delivered number above is what the user receives.\n` +
      `Token may contain only letters, numbers, underscores, and hyphens.`,
    { parse_mode: "HTML" },
  );
}

export function registerAdminHandlers(bot: Telegraf<MyContext>): void {
  // ─── Approve order ──────────────────────────────────────────────────────────
  bot.action(/^approve_(\d+)$/, async (ctx) => {
    if (!isAdmin(ctx)) {
      await ctx.answerCbQuery("Unauthorized.");
      return;
    }
    const orderId = parseInt(ctx.match[1]);
    await ctx.answerCbQuery();
    await promptDelivery(ctx, orderId);
  });

  // ─── Deliver paid rental ───────────────────────────────────────────────────
  bot.action(/^deliver_(\d+)$/, async (ctx) => {
    if (!isAdmin(ctx)) {
      await ctx.answerCbQuery("Unauthorized.");
      return;
    }
    const orderId = parseInt(ctx.match[1]);
    await ctx.answerCbQuery();
    await promptDelivery(ctx, orderId);
  });

  // ─── Reject order ───────────────────────────────────────────────────────────
  bot.action(/^reject_(\d+)$/, async (ctx) => {
    if (!isAdmin(ctx)) {
      await ctx.answerCbQuery("Unauthorized.");
      return;
    }
    const orderId = parseInt(ctx.match[1]);
    ctx.session = { waitingForAdminNote: orderId };
    await ctx.answerCbQuery();
    await ctx.editMessageText(
      `Rejecting order #${orderId}.\n\n<blockquote>Type the reason for rejection:</blockquote>`,
      { parse_mode: "HTML" },
    ).catch(() => {});
  });

  // ─── /admin ─────────────────────────────────────────────────────────────────
  bot.command("admin", async (ctx) => {
    if (!isAdmin(ctx)) return;
    const channelId = await getSetting("purchases_channel");
    const webhookUrl = await getSetting("webhook_url");
    const activeWebhookUrl = webhookUrl ?? config.WEBHOOK_URL;
    await ctx.reply(
      `<b>Admin Panel</b>\n\n` +
        `<blockquote>` +
        `<b>Number Management:</b>\n` +
        `/addnumber — Add one number\n` +
        `/add_rent — Add one rent demo/listing number\n` +
        `/addbulk — Add multiple numbers at once\n` +
        `/listnumbers — View all numbers\n` +
        `/removenumber &lt;id&gt; — Remove a number\n\n` +
        `<b>Orders:</b>\n` +
        `/listorders — View pending orders\n\n` +
        `/deliver &lt;order_id&gt; — Deliver real number and API token for a paid rental\n\n` +
        `<b>Users:</b>\n` +
        `/addbalance — Top up a user balance\n\n` +
        `<b>Channel:</b>\n` +
        `/setchannel — Set purchases channel\n` +
        `Current channel: ${channelId ? `<code>${escapeHtml(channelId)}</code>` : "not set"}\n\n` +
        `<b>Webhook:</b>\n` +
        `/setwebhook — Set NOWPayments webhook base URL\n` +
        `Current webhook: ${activeWebhookUrl ? `<code>${escapeHtml(activeWebhookUrl)}</code>` : "not set"}` +
        `</blockquote>`,
      { parse_mode: "HTML" },
    );
  });

  // ─── /help (Admin Only) ──────────────────────────────────────────────────────
  bot.command("help", async (ctx) => {
    if (!isAdmin(ctx)) {
      await ctx.reply("<b>This command is only for admins.</b>", { parse_mode: "HTML" });
      return;
    }
    await ctx.reply(
      `<b>Admin Help Menu</b>\n\n` +
        `<blockquote>` +
        `<b>Available Commands:</b>\n\n` +
        `• /admin — View the admin panel dashboard\n` +
        `• /addnumber — Add a single phone number step-by-step\n` +
        `• /add_rent — Add a rent demo/listing number\n` +
        `• /addbulk — Bulk add numbers (one per line)\n` +
        `• /listnumbers — View all catalog numbers in the database\n` +
        `• /removenumber &lt;id&gt; — Remove a specific catalog number by ID\n` +
        `• /listorders — List pending orders awaiting manual approval\n` +
        `• /deliver &lt;order_id&gt; — Deliver real number, API token, and optional expiry\n` +
        `• /addbalance — Top up a specific user's balance\n` +
        `• /setchannel — Set purchases notification channel & URL\n` +
        `• /setwebhook &lt;url&gt; — Set NOWPayments webhook base URL` +
        `</blockquote>`,
      { parse_mode: "HTML" },
    );
  });

  // ─── /addnumber ─────────────────────────────────────────────────────────────
  bot.command("addnumber", async (ctx) => {
    if (!isAdmin(ctx)) return;
    ctx.session = { waitingForAddNumber: true, addNumberStep: 0, newNumber: {} };
    await ctx.reply("Add Number — Step 1/5\n\nSend the phone number (e.g. +12176863114):");
  });

  // ─── /add_rent ─────────────────────────────────────────────────────────────
  bot.command("add_rent", async (ctx) => {
    if (!isAdmin(ctx)) return;
    ctx.session = { waitingForAddRent: true, addRentStep: 0, newRentNumber: {} };
    await ctx.reply(
      "Add Rent Demo — Step 1/6\n\nSend the demo/listing number to show users (e.g. +12176863114):\n\nIf this rent demo already exists, its category, label, and plan prices will be updated.",
    );
  });

  // ─── /addbulk ───────────────────────────────────────────────────────────────
  bot.command("addbulk", async (ctx) => {
    if (!isAdmin(ctx)) return;
    ctx.session = { waitingForBulkNumbers: true };
    await ctx.reply(
      "<b>Bulk Add Numbers</b>\n\n" +
        "One number per line, format:\n\n" +
        "<code>+number|api_token|Category|Label|price_usdt</code>\n\n" +
        "Example:\n" +
        "<code>+12176863114|token123|Telegram|US Number|5.00</code>\n" +
        "<code>+44712345678|token456|WhatsApp|UK Number|4.00</code>",
      { parse_mode: "HTML" },
    );
  });

  // ─── /listnumbers ───────────────────────────────────────────────────────────
  bot.command("listnumbers", async (ctx) => {
    if (!isAdmin(ctx)) return;
    const numbers = await db.select().from(phoneNumbersTable);
    if (numbers.length === 0) {
      await ctx.reply("No numbers in catalog.");
      return;
    }
    const lines = numbers
      .map((n) => {
        const prices =
          n.numberType === "rent"
            ? `$${n.priceUsdt}/30d $${n.rentPrice60Usdt}/60d $${n.rentPrice365Usdt}/1y`
            : `$${n.priceUsdt}`;
        return `ID:${n.id} | ${n.number} | ${n.numberType} | ${escapeHtml(n.label)} | ${prices} | ${n.status}`;
      })
      .join("\n");
    await ctx.reply(
      `<b>All Numbers (${numbers.length}):</b>\n\n<pre>${lines}</pre>`,
      { parse_mode: "HTML" },
    );
  });

  // ─── /removenumber ──────────────────────────────────────────────────────────
  bot.command("removenumber", async (ctx) => {
    if (!isAdmin(ctx)) return;
    const id = parseInt(ctx.message.text.split(" ")[1] ?? "");
    if (isNaN(id)) {
      await ctx.reply("Usage: /removenumber &lt;id&gt;");
      return;
    }
    try {
      await db.transaction(async (tx) => {
        // Delete referencing orders first to prevent foreign key violation
        await tx.delete(ordersTable).where(eq(ordersTable.phoneNumberId, id));
        // Delete the phone number
        await tx.delete(phoneNumbersTable).where(eq(phoneNumbersTable.id, id));
      });
      await ctx.reply(`Number ID ${id} and its associated orders have been removed.`);
    } catch (err) {
      logger.error({ err, id }, "Failed to remove number");
      await ctx.reply(`❌ Failed to remove number ID ${id} due to a database error.`);
    }
  });

  // ─── /listorders ────────────────────────────────────────────────────────────
  bot.command("listorders", async (ctx) => {
    if (!isAdmin(ctx)) return;
    const orders = await db
      .select({ order: ordersTable, number: phoneNumbersTable })
      .from(ordersTable)
      .innerJoin(
        phoneNumbersTable,
        eq(ordersTable.phoneNumberId, phoneNumbersTable.id),
      )
      .where(eq(ordersTable.status, "pending_approval"));

    if (orders.length === 0) {
      await ctx.reply("No pending orders.");
      return;
    }

    for (const { order, number } of orders) {
      const username = order.telegramUsername
        ? `@${order.telegramUsername}`
        : order.telegramUserId;
      await ctx.reply(adminNewOrderMessage(order, number.number, username), {
        parse_mode: "HTML",
        ...adminOrderInline(order.id),
      });
    }
  });

  // ─── /deliver ──────────────────────────────────────────────────────────────
  bot.command("deliver", async (ctx) => {
    if (!isAdmin(ctx)) return;
    const orderId = parseInt(ctx.message.text.split(" ")[1] ?? "");
    if (isNaN(orderId)) {
      await ctx.reply("Usage: /deliver &lt;order_id&gt;", { parse_mode: "HTML" });
      return;
    }
    await promptDelivery(ctx, orderId);
  });

  // ─── /setchannel ────────────────────────────────────────────────────────────
  bot.command("setchannel", async (ctx) => {
    if (!isAdmin(ctx)) return;
    ctx.session = { waitingForSetChannel: true };
    await ctx.reply(
      "<b>Set Purchases Channel</b>\n\nSend the channel ID and public URL on separate lines:\n\n" +
        "<code>-1001234567890\nhttps://t.me/yourchannel</code>",
      { parse_mode: "HTML" },
    );
  });

  // ─── /setwebhook ────────────────────────────────────────────────────────────
  bot.command("setwebhook", async (ctx) => {
    if (!isAdmin(ctx)) return;
    const url = ctx.message.text.split(/\s+/).slice(1).join(" ");

    if (!url) {
      ctx.session = { waitingForSetWebhook: true };
      await ctx.reply(
        "<b>Set Webhook URL</b>\n\nSend the public HTTPS base URL for this bot:\n\n" +
          "<code>https://your-domain.com</code>\n\n" +
          "The NOWPayments callback will use:\n" +
          "<code>https://your-domain.com/api/webhook/nowpayments</code>",
        { parse_mode: "HTML" },
      );
      return;
    }

    const parsed = normalizeWebhookUrl(url);
    if (parsed.error) {
      await ctx.reply(`❌ ${escapeHtml(parsed.error)}`, { parse_mode: "HTML" });
      return;
    }

    await setSetting("webhook_url", parsed.value!);
    await ctx.reply(
      `<b>Webhook URL set.</b>\n\n` +
        `<blockquote>` +
        `Base URL: <code>${escapeHtml(parsed.value!)}</code>\n` +
        `NOWPayments IPN: <code>${escapeHtml(`${parsed.value!}/api/webhook/nowpayments`)}</code>` +
        `</blockquote>`,
      { parse_mode: "HTML" },
    );
  });

  // ─── /addbalance ────────────────────────────────────────────────────────────
  bot.command("addbalance", async (ctx) => {
    if (!isAdmin(ctx)) return;
    ctx.session = { waitingForAddBalance: true, addBalanceStep: 0 };
    await ctx.reply("Add Balance — Step 1/2\n\nSend the user Telegram ID:");
  });
}

// ─── Admin text input handlers ──────────────────────────────────────────────────

export async function handleAdminNoteInput(ctx: MyContext): Promise<void> {
  if (!isAdmin(ctx)) return;
  const orderId = ctx.session.waitingForAdminNote!;
  ctx.session.waitingForAdminNote = undefined;
  const text = ctx.message && "text" in ctx.message ? ctx.message.text.trim() : "";

  const [order] = await db
    .select()
    .from(ordersTable)
    .where(eq(ordersTable.id, orderId));
  if (!order) return;

  await db
    .update(ordersTable)
    .set({ status: "rejected", adminNote: text, updatedAt: new Date() })
    .where(eq(ordersTable.id, orderId));

  await ctx.reply(`Order #${orderId} rejected.`);
  try {
    await ctx.telegram.sendMessage(
      order.telegramUserId,
      `<b>Order #${orderId} Rejected</b>\n\nReason: ${escapeHtml(text)}\n\nContact support if you need help.`,
      { parse_mode: "HTML", ...mainMenuInline },
    );
  } catch (err) {
    logger.error({ err }, "Failed to notify user of rejection");
  }
}

export async function handleDeliveryInput(ctx: MyContext): Promise<void> {
  if (!isAdmin(ctx)) return;
  const orderId = ctx.session.waitingForDelivery!;
  ctx.session.waitingForDelivery = undefined;
  const text = ctx.message && "text" in ctx.message ? ctx.message.text.trim() : "";
  const parsed = parseDeliveryInput(text);

  if (parsed.error) {
    await ctx.reply(
      `❌ ${escapeHtml(parsed.error)}\n\nRun <code>/deliver ${orderId}</code> to try again.`,
      { parse_mode: "HTML" },
    );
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
        .where(eq(ordersTable.id, orderId))
        .for("update");

      if (!row) return { error: "Order not found." };
      if (row.order.status === "approved" || row.order.status === "completed") {
        return { error: "Order has already been delivered." };
      }
      if (row.order.status === "rejected") {
        return { error: "Order is rejected and cannot be delivered." };
      }
      if (row.order.status !== "pending_approval") {
        return { error: "Order is not paid yet." };
      }
      if (row.number.numberType !== "rent") {
        return { error: "Order is not a rental order." };
      }
      if (row.number.status === "sold") {
        return { error: "This number is already sold on another order." };
      }

      const expiresAt = parsed.expiresAt ?? calculateExpiryDate(row.order.rentalDays);
      const deliveredAt = new Date();

      await tx
        .update(ordersTable)
        .set({
          status: "approved",
          deliveryNumber: parsed.deliveryNumber,
          deliveryApiToken: parsed.apiToken,
          deliveredAt,
          expiresAt,
          updatedAt: deliveredAt,
        })
        .where(eq(ordersTable.id, orderId));

      return {
        row,
        expiresAt,
        deliveryNumber: parsed.deliveryNumber,
      };
    });

    if (result.error) {
      await ctx.reply(`❌ ${result.error}`);
      return;
    }

    const { row, expiresAt, deliveryNumber } = result as {
      row: {
        order: typeof ordersTable.$inferSelect;
        number: typeof phoneNumbersTable.$inferSelect;
      };
      expiresAt: Date;
      deliveryNumber: string;
    };

    await ctx.reply(
      `<b>Order #${orderId} Delivered</b>\n\n` +
        `<blockquote>` +
        `Number: <code>${escapeHtml(deliveryNumber)}</code>\n` +
        `Expires: <b>${expiresAt.toLocaleDateString()}</b>` +
        `</blockquote>`,
      { parse_mode: "HTML" },
    );

    try {
      await ctx.telegram.sendMessage(
        row.order.telegramUserId,
        `<b>Your order has been successfully delivered.</b>\n\n` +
          `<blockquote>` +
          `Order: #${orderId}\n` +
          `Number: <code>${escapeHtml(deliveryNumber)}</code>\n` +
          `Expires: <b>${expiresAt.toLocaleDateString()}</b>` +
          `</blockquote>\n\n` +
          `You can check it from My Orders and fetch SMS when needed.`,
        { parse_mode: "HTML", ...fetchOtpInline(orderId, true) },
      );
    } catch (err) {
      logger.error({ err, orderId }, "Failed to notify user of delivery");
      await ctx.reply("Delivered, but failed to notify the user. Ask them to open My Orders.");
    }

    await postToPurchasesChannel(
      ctx.telegram,
      purchaseChannelAnnouncement(
        orderId,
        row.number.label,
        row.order.rentalPriceUsdt,
        row.order.telegramUserId,
        row.order.rentalDays,
      ),
    );
  } catch (err) {
    logger.error({ err, orderId }, "Failed to deliver order");
    await ctx.reply("❌ Failed to deliver order due to a database error.");
  }
}

export async function handleSetChannelInput(ctx: MyContext): Promise<void> {
  if (!isAdmin(ctx)) return;
  ctx.session.waitingForSetChannel = undefined;
  const text = ctx.message && "text" in ctx.message ? ctx.message.text.trim() : "";
  const lines = text.split("\n").map((l) => l.trim()).filter(Boolean);

  if (lines.length < 2) {
    await ctx.reply("Please send both the channel ID and URL on separate lines.");
    return;
  }

  await setSetting("purchases_channel", lines[0]);
  await setSetting("purchases_channel_url", lines[1]);
  await ctx.reply(`Purchases channel set.\nID: <code>${escapeHtml(lines[0])}</code>\nURL: <code>${escapeHtml(lines[1])}</code>`, {
    parse_mode: "HTML",
  });
}

export async function handleSetWebhookInput(ctx: MyContext): Promise<void> {
  if (!isAdmin(ctx)) return;
  ctx.session.waitingForSetWebhook = undefined;
  const text = ctx.message && "text" in ctx.message ? ctx.message.text.trim() : "";
  const parsed = normalizeWebhookUrl(text);

  if (parsed.error) {
    await ctx.reply(
      `❌ ${escapeHtml(parsed.error)}\n\nRun <code>/setwebhook</code> to try again.`,
      { parse_mode: "HTML" },
    );
    return;
  }

  await setSetting("webhook_url", parsed.value!);
  await ctx.reply(
    `<b>Webhook URL set.</b>\n\n` +
      `<blockquote>` +
      `Base URL: <code>${escapeHtml(parsed.value!)}</code>\n` +
      `NOWPayments IPN: <code>${escapeHtml(`${parsed.value!}/api/webhook/nowpayments`)}</code>` +
      `</blockquote>`,
    { parse_mode: "HTML" },
  );
}

export async function handleBulkNumbersInput(ctx: MyContext): Promise<void> {
  if (!isAdmin(ctx)) return;
  ctx.session.waitingForBulkNumbers = undefined;
  const text = ctx.message && "text" in ctx.message ? ctx.message.text.trim() : "";
  const lines = text.split("\n").map((l) => l.trim()).filter(Boolean);
  let added = 0;
  const errors: string[] = [];

  for (const line of lines) {
    const parts = line.split("|");
    if (parts.length !== 5) {
      errors.push(`Invalid format (needs 5 parts): ${line}`);
      continue;
    }
    const [rawNumber, rawApiToken, rawCategory, rawLabel, rawPriceUsdt] = parts.map((p) => p.trim());
    const number = validatePhoneNumberInput(rawNumber);
    const apiToken = validateApiTokenInput(rawApiToken);
    const category = validateShortTextInput(rawCategory, "Category", 2, 40);
    const label = validateShortTextInput(rawLabel, "Label", 2, 80);
    const priceUsdt = validatePriceInput(rawPriceUsdt);

    const validationError =
      number.error ?? apiToken.error ?? category.error ?? label.error ?? priceUsdt.error;
    if (validationError) {
      errors.push(`${validationError}: ${line}`);
      continue;
    }

    try {
      if (await numberExists(number.value!)) {
        errors.push(`Duplicate number: ${number.value}`);
        continue;
      }

      await db
        .insert(phoneNumbersTable)
        .values({
          number: number.value!,
          apiToken: apiToken.value!,
          category: category.value!,
          label: label.value!,
          priceUsdt: priceUsdt.value!,
          numberType: "sale",
          status: "available",
        });
      added++;
    } catch {
      errors.push(`Failed database insert: ${number.value ?? rawNumber}`);
    }
  }

  let reply = `<b>Bulk Add Complete</b>\n\nAdded: ${added} numbers`;
  if (errors.length > 0) reply += `\n\nErrors (${errors.length}):\n${escapeHtml(errors.join("\n"))}`;
  await ctx.reply(reply, { parse_mode: "HTML" });
}

export async function handleAddBalanceInput(ctx: MyContext): Promise<void> {
  if (!isAdmin(ctx)) return;
  const text = ctx.message && "text" in ctx.message ? ctx.message.text.trim() : "";
  const step = ctx.session.addBalanceStep ?? 0;

  if (step === 0) {
    ctx.session.addBalanceUserId = text;
    ctx.session.addBalanceStep = 1;
    await ctx.reply(`User ID: <code>${escapeHtml(text)}</code>\n\nStep 2/2 — Send the amount to add (USDT):`, {
      parse_mode: "HTML",
    });
  } else {
    const amount = parseFloat(text);
    if (isNaN(amount) || amount <= 0) {
      await ctx.reply("Invalid amount. Send a positive number.");
      return;
    }
    const userId = ctx.session.addBalanceUserId!;
    ctx.session.waitingForAddBalance = undefined;
    ctx.session.addBalanceStep = undefined;
    ctx.session.addBalanceUserId = undefined;

    const newBal = await adjustBalance(userId, undefined, amount);
    await ctx.reply(
      `Added $${amount.toFixed(2)} USDT to user <code>${escapeHtml(userId)}</code>\nNew balance: <b>$${newBal} USDT</b>`,
      { parse_mode: "HTML" },
    );

    try {
      await ctx.telegram.sendMessage(
        userId,
        `<b>Balance Topped Up</b>\n\nAdded: +$${amount.toFixed(2)} USDT\nNew balance: <b>$${newBal} USDT</b>`,
        { parse_mode: "HTML", ...mainMenuInline },
      );
    } catch (err) {
      logger.error({ err }, "Failed to notify user of balance top-up");
    }
  }
}

export async function handleAddNumberInput(ctx: MyContext): Promise<void> {
  if (!isAdmin(ctx)) return;
  const text = ctx.message && "text" in ctx.message ? ctx.message.text.trim() : "";
  const step = ctx.session.addNumberStep ?? 0;
  const newNumber = ctx.session.newNumber ?? {};

  if (step === 0) {
    const number = validatePhoneNumberInput(text);
    if (number.error) {
      await ctx.reply(`❌ ${number.error}`);
      return;
    }
    if (await numberExists(number.value!)) {
      await ctx.reply(`❌ Number <code>${escapeHtml(number.value!)}</code> already exists. Send another number.`, {
        parse_mode: "HTML",
      });
      return;
    }
    newNumber.number = number.value;
    ctx.session.addNumberStep = 1;
    await ctx.reply("Step 2/5 — Send the API token for this number:");
  } else if (step === 1) {
    const apiToken = validateApiTokenInput(text);
    if (apiToken.error) {
      await ctx.reply(`❌ ${apiToken.error}`);
      return;
    }
    newNumber.apiToken = apiToken.value;
    ctx.session.addNumberStep = 2;
    await ctx.reply("Step 3/5 — Send the Category (e.g. Telegram or WhatsApp):");
  } else if (step === 2) {
    const category = validateShortTextInput(text, "Category", 2, 40);
    if (category.error) {
      await ctx.reply(`❌ ${category.error}`);
      return;
    }
    newNumber.category = category.value;
    ctx.session.addNumberStep = 3;
    await ctx.reply("Step 4/5 — Send a label (e.g. US Number):");
  } else if (step === 3) {
    const label = validateShortTextInput(text, "Label", 2, 80);
    if (label.error) {
      await ctx.reply(`❌ ${label.error}`);
      return;
    }
    newNumber.label = label.value;
    ctx.session.addNumberStep = 4;
    await ctx.reply("Step 5/5 — Send the price in USDT (e.g. 5.00):");
  } else if (step === 4) {
    const priceUsdt = validatePriceInput(text);
    if (priceUsdt.error) {
      await ctx.reply(`❌ ${priceUsdt.error}`);
      return;
    }
    newNumber.priceUsdt = priceUsdt.value;

    try {
      if (await numberExists(newNumber.number!)) {
        await ctx.reply(
          `❌ <b>Error:</b> Number <code>${escapeHtml(newNumber.number!)}</code> already exists in the catalog.`,
          { parse_mode: "HTML", ...mainMenuInline }
        );
        return;
      }

      await db.insert(phoneNumbersTable).values({
        number: newNumber.number!,
        apiToken: newNumber.apiToken!,
        numberType: "sale",
        category: newNumber.category!,
        label: newNumber.label!,
        priceUsdt: newNumber.priceUsdt!,
        status: "available",
      });

      ctx.session.waitingForAddNumber = false;
      ctx.session.addNumberStep = undefined;
      ctx.session.newNumber = undefined;

      await ctx.reply(
        `<b>Number added successfully:</b>\n\n` +
          `<blockquote>` +
          `Number: <code>${escapeHtml(newNumber.number!)}</code>\n` +
          `Category: <b>${escapeHtml(newNumber.category!)}</b>\n` +
          `Label: ${escapeHtml(newNumber.label!)}\n` +
          `Price: <b>$${newNumber.priceUsdt!} USDT</b>` +
          `</blockquote>`,
        { parse_mode: "HTML", ...mainMenuInline }
      );
    } catch (err) {
      logger.error({ err }, "Failed to insert number");
      await ctx.reply("❌ Failed to add number due to a database error.", mainMenuInline);
    }
    return;
  }

  ctx.session.newNumber = newNumber;
}

export async function handleAddRentInput(ctx: MyContext): Promise<void> {
  if (!isAdmin(ctx)) return;
  const text = ctx.message && "text" in ctx.message ? ctx.message.text.trim() : "";
  const step = ctx.session.addRentStep ?? 0;
  const newRentNumber = ctx.session.newRentNumber ?? {};

  if (step === 0) {
    const number = validatePhoneNumberInput(text);
    if (number.error) {
      await ctx.reply(`❌ ${number.error}`);
      return;
    }
    newRentNumber.number = number.value;
    ctx.session.addRentStep = 1;
    await ctx.reply("Step 2/6 — Send the Category (e.g. Telegram or WhatsApp):");
  } else if (step === 1) {
    const category = validateShortTextInput(text, "Category", 2, 40);
    if (category.error) {
      await ctx.reply(`❌ ${category.error}`);
      return;
    }
    newRentNumber.category = category.value;
    ctx.session.addRentStep = 2;
    await ctx.reply("Step 3/6 — Send a label (e.g. USA Rent Account):");
  } else if (step === 2) {
    const label = validateShortTextInput(text, "Label", 2, 80);
    if (label.error) {
      await ctx.reply(`❌ ${label.error}`);
      return;
    }
    newRentNumber.label = label.value;
    ctx.session.addRentStep = 3;
    await ctx.reply("Step 4/6 — Send the 30-day rent price in USDT (e.g. 5.00):");
  } else if (step === 3) {
    const priceUsdt = validatePriceInput(text);
    if (priceUsdt.error) {
      await ctx.reply(`❌ ${priceUsdt.error}`);
      return;
    }

    newRentNumber.priceUsdt = priceUsdt.value!;
    ctx.session.addRentStep = 4;
    await ctx.reply("Step 5/6 — Send the 60-day rent price in USDT (e.g. 9.00):");
  } else if (step === 4) {
    const priceUsdt = validatePriceInput(text);
    if (priceUsdt.error) {
      await ctx.reply(`❌ ${priceUsdt.error}`);
      return;
    }

    newRentNumber.rentPrice60Usdt = priceUsdt.value!;
    ctx.session.addRentStep = 5;
    await ctx.reply("Step 6/6 — Send the 1-year rent price in USDT (e.g. 50.00):");
  } else if (step === 5) {
    const priceUsdt = validatePriceInput(text);
    if (priceUsdt.error) {
      await ctx.reply(`❌ ${priceUsdt.error}`);
      return;
    }

    newRentNumber.rentPrice365Usdt = priceUsdt.value!;

    try {
      const [existing] = await db
        .select()
        .from(phoneNumbersTable)
        .where(eq(phoneNumbersTable.number, newRentNumber.number!));

      if (existing && existing.numberType !== "rent") {
        await ctx.reply(
          `❌ <b>Error:</b> Number <code>${escapeHtml(newRentNumber.number!)}</code> already exists as a one-time sale number. Use a different demo number.`,
          { parse_mode: "HTML", ...mainMenuInline },
        );
        return;
      }

      if (existing) {
        await db
          .update(phoneNumbersTable)
          .set({
            category: newRentNumber.category!,
            label: newRentNumber.label!,
            priceUsdt: newRentNumber.priceUsdt!,
            rentPrice60Usdt: newRentNumber.rentPrice60Usdt!,
            rentPrice365Usdt: newRentNumber.rentPrice365Usdt!,
            status: "available",
          })
          .where(eq(phoneNumbersTable.id, existing.id));
      } else {
        await db.insert(phoneNumbersTable).values({
          number: newRentNumber.number!,
          apiToken: "",
          numberType: "rent",
          category: newRentNumber.category!,
          label: newRentNumber.label!,
          priceUsdt: newRentNumber.priceUsdt!,
          rentPrice60Usdt: newRentNumber.rentPrice60Usdt!,
          rentPrice365Usdt: newRentNumber.rentPrice365Usdt!,
          status: "available",
        });
      }

      ctx.session.waitingForAddRent = false;
      ctx.session.addRentStep = undefined;
      ctx.session.newRentNumber = undefined;

      await ctx.reply(
        `<b>Rent demo ${existing ? "updated" : "added"} successfully:</b>\n\n` +
          `<blockquote>` +
          `Demo Number: <code>${escapeHtml(newRentNumber.number!)}</code>\n` +
          `Category: <b>${escapeHtml(newRentNumber.category!)}</b>\n` +
          `Label: ${escapeHtml(newRentNumber.label!)}\n` +
          `30-Day Price: <b>$${newRentNumber.priceUsdt} USDT</b>\n` +
          `60-Day Price: <b>$${newRentNumber.rentPrice60Usdt} USDT</b>\n` +
          `1-Year Price: <b>$${newRentNumber.rentPrice365Usdt} USDT</b>\n` +
          `Real Number/API Token: <b>added after purchase via /deliver</b>` +
          `</blockquote>`,
        { parse_mode: "HTML", ...mainMenuInline },
      );
    } catch (err) {
      logger.error({ err }, "Failed to insert rent number");
      await ctx.reply("❌ Failed to add rent number due to a database error.", mainMenuInline);
    }
    return;
  }

  ctx.session.newRentNumber = newRentNumber;
}
