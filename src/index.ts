import { config } from "./config/index.js";
import { logger } from "./utils/logger.js";
import { createBot } from "./bot/index.js";
import { createApp } from "./app.js";

// ─── Create bot ─────────────────────────────────────────────────────────────────

const bot = createBot(config.TELEGRAM_BOT_TOKEN);

// ─── Create Express app (pass bot's telegram API for webhook notifications) ────

const app = createApp(bot.telegram);

// ─── Start HTTP server ──────────────────────────────────────────────────────────

app.listen(config.PORT, () => {
  logger.info({ port: config.PORT }, "HTTP server listening");
});

// ─── Start Telegram bot (long polling) ──────────────────────────────────────────

bot
  .launch()
  .then(() => {
    logger.info("Telegram bot started (long polling)");
  })
  .catch((err) => {
    logger.error({ err }, "Failed to start Telegram bot");
    process.exit(1);
  });

// ─── Graceful shutdown ──────────────────────────────────────────────────────────

process.once("SIGINT", () => bot.stop("SIGINT"));
process.once("SIGTERM", () => bot.stop("SIGTERM"));
