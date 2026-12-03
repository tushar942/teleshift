import { Telegraf, session } from "telegraf";
import type { MyContext, SessionData } from "./types.js";
import { isAdmin } from "./types.js";
import { mainMenuInline } from "./keyboards.js";
import { logger } from "../utils/logger.js";

// Handler registrations
import { registerMenuHandlers } from "./handlers/menu.js";
import { registerPurchaseHandlers, handleTxHashInput } from "./handlers/purchase.js";
import { registerOtpHandlers } from "./handlers/otp.js";
import { registerDepositHandlers, handleDepositAmountInput } from "./handlers/deposit.js";
import {
  registerAdminHandlers,
  handleAdminNoteInput,
  handleDeliveryInput,
  handleSetChannelInput,
  handleSetWebhookInput,
  handleBulkNumbersInput,
  handleAddBalanceInput,
  handleAddNumberInput,
  handleAddRentInput,
} from "./handlers/admin.js";

export function createBot(token: string): Telegraf<MyContext> {
  const bot = new Telegraf<MyContext>(token);

  // Session middleware
  bot.use(session({ defaultSession: (): SessionData => ({}) }));

  // Middleware to handle editMessageText on photo messages (deletes photo & replies as text)
  bot.use(async (ctx, next) => {
    const originalEditMessageText = ctx.editMessageText.bind(ctx);

    ctx.editMessageText = async (text: any, extra?: any) => {
      const msg = ctx.callbackQuery?.message;
      const isPhoto = msg && "photo" in msg;

      if (isPhoto) {
        await ctx.deleteMessage().catch(() => {});
        return (await ctx.reply(text, extra)) as any;
      }

      return await originalEditMessageText(text, extra);
    };

    await next();
  });

  // Register all handler groups
  registerMenuHandlers(bot);
  registerPurchaseHandlers(bot);
  registerOtpHandlers(bot);
  registerDepositHandlers(bot);
  registerAdminHandlers(bot);

  // ─── Central text dispatcher ──────────────────────────────────────────────
  bot.on("text", async (ctx) => {
    const s = ctx.session;

    // Deposit amount input
    if (s.waitingForDepositAmount) return handleDepositAmountInput(ctx);

    // TX hash submission
    if (s.waitingForTxHash) return handleTxHashInput(ctx);

    // Admin-only text inputs
    if (s.waitingForAdminNote && isAdmin(ctx)) return handleAdminNoteInput(ctx);
    if (s.waitingForDelivery && isAdmin(ctx)) return handleDeliveryInput(ctx);
    if (s.waitingForSetChannel && isAdmin(ctx)) return handleSetChannelInput(ctx);
    if (s.waitingForSetWebhook && isAdmin(ctx)) return handleSetWebhookInput(ctx);
    if (s.waitingForBulkNumbers && isAdmin(ctx)) return handleBulkNumbersInput(ctx);
    if (s.waitingForAddBalance && isAdmin(ctx)) return handleAddBalanceInput(ctx);
    if (s.waitingForAddNumber && isAdmin(ctx)) return handleAddNumberInput(ctx);
    if (s.waitingForAddRent && isAdmin(ctx)) return handleAddRentInput(ctx);

    // Ignore unknown commands
    const text = ctx.message.text.trim();
    if (text.startsWith("/")) return;

    // Default — show menu
    await ctx.reply("Use the menu below:", mainMenuInline);
  });

  // ─── Error handler ────────────────────────────────────────────────────────
  bot.catch((err, ctx) => {
    logger.error({ err, update: ctx.update }, "Bot error");
  });

  return bot;
}
