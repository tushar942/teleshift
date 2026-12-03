import { db, botSettingsTable, userBalancesTable } from "../database/index.js";
import { eq } from "drizzle-orm";
import { logger } from "../utils/logger.js";
import { config } from "../config/index.js";
import type { Telegram } from "telegraf";

// ─── Settings ───────────────────────────────────────────────────────────────────

export async function getSetting(key: string): Promise<string | null> {
  const [row] = await db
    .select()
    .from(botSettingsTable)
    .where(eq(botSettingsTable.key, key));
  return row?.value ?? null;
}

export async function setSetting(key: string, value: string): Promise<void> {
  await db
    .insert(botSettingsTable)
    .values({ key, value })
    .onConflictDoUpdate({
      target: botSettingsTable.key,
      set: { value, updatedAt: new Date() },
    });
}

export async function getWebhookBaseUrl(): Promise<string> {
  const webhookUrl = await getSetting("webhook_url");
  return (webhookUrl ?? config.WEBHOOK_URL).replace(/\/+$/, "");
}

// ─── Balances ───────────────────────────────────────────────────────────────────

export async function getBalance(userId: string): Promise<string> {
  const [row] = await db
    .select()
    .from(userBalancesTable)
    .where(eq(userBalancesTable.telegramUserId, userId));
  return row?.balanceUsdt ?? "0.00";
}

export async function adjustBalance(
  userId: string,
  username: string | undefined,
  delta: number,
): Promise<string> {
  return await db.transaction(async (tx) => {
    const [balanceRow] = await tx
      .select()
      .from(userBalancesTable)
      .where(eq(userBalancesTable.telegramUserId, userId))
      .for("update");

    const current = balanceRow ? parseFloat(balanceRow.balanceUsdt) : 0.0;
    const newBal = Math.max(0, current + delta).toFixed(2);

    await tx
      .insert(userBalancesTable)
      .values({
        telegramUserId: userId,
        telegramUsername: username ?? null,
        balanceUsdt: newBal,
      })
      .onConflictDoUpdate({
        target: userBalancesTable.telegramUserId,
        set: {
          balanceUsdt: newBal,
          telegramUsername: username ?? null,
          updatedAt: new Date(),
        },
      });

    return newBal;
  });
}

// ─── Messaging utilities ────────────────────────────────────────────────────────

export async function sendToAdmin(
  telegram: Telegram,
  text: string,
  extra?: object,
): Promise<void> {
  if (!config.TELEGRAM_ADMIN_ID) return;
  const adminIds = config.TELEGRAM_ADMIN_ID.split(",").map((id) => id.trim());
  for (const adminId of adminIds) {
    if (!adminId) continue;
    try {
      await telegram.sendMessage(adminId, text, {
        parse_mode: "HTML",
        ...extra,
      });
    } catch (err) {
      logger.error({ err, adminId }, "Failed to send message to admin");
    }
  }
}

export async function postToPurchasesChannel(
  telegram: Telegram,
  text: string,
): Promise<void> {
  const channelId = await getSetting("purchases_channel");
  if (!channelId) return;
  try {
    const botInfo = await telegram.getMe();
    const botUrl = `https://t.me/${botInfo.username}`;
    await telegram.sendMessage(channelId, text, {
      parse_mode: "HTML",
      reply_markup: {
        inline_keyboard: [
          [{ text: "🤖 Start Me", url: botUrl }]
        ]
      }
    });
  } catch (err) {
    logger.error({ err }, "Failed to post to purchases channel");
  }
}
