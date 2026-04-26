"""Admin /add flow for creating new number listings."""
from __future__ import annotations

import asyncio
import logging

from telegram import InlineKeyboardButton, InlineKeyboardMarkup, Update
from telegram.error import Forbidden, TelegramError
from telegram.ext import (
    CallbackQueryHandler,
    CommandHandler,
    ContextTypes,
    ConversationHandler,
    MessageHandler,
    filters,
)

from .. import db
from ..config import settings
from ..utils import country_meta, fmt_money, mask_number, normalize_number

log = logging.getLogger("teleshift.admin")


async def stats_command(update: Update, context: ContextTypes.DEFAULT_TYPE) -> None:
    """Admin-only: /stats — show marketplace KPIs."""
    user = update.effective_user
    if user is None or user.id != settings.admin_user_id:
        return
    s = await db.run(db.stats_overview)

    lines = [
        "📊 *Marketplace Stats*",
        "",
        "*Sales*",
        f"• Today: {s['day_sold']} orders · {fmt_money(s['day_revenue'])}",
        f"• Last 7 days: {s['week_sold']} orders · {fmt_money(s['week_revenue'])}",
        f"• All-time: {s['all_sold']} orders · {fmt_money(s['all_revenue'])}",
        "",
        "*Inventory*",
        f"• Available: {s['available']}",
        f"• Reserved: {s['reserved']}",
        "",
        "*Wallets & Deposits*",
        f"• Total user balances: {fmt_money(s['wallet_total'])}",
        f"• Lifetime crypto deposits: {fmt_money(s['deposits_total'])}",
        f"• Pending payments: {s['pending_pay_count']} ({fmt_money(s['pending_pay_amount'])})",
        "",
        "*Users*",
        f"• Total users: {s['total_users']}",
    ]

    if s["top_countries"]:
        lines.append("")
        lines.append("*Top Countries*")
        for row in s["top_countries"]:
            country = row["country"] or "Unknown"
            lines.append(f"• {country}: {row['n']} sold · {fmt_money(float(row['rev']))}")

    await update.message.reply_text("\n".join(lines), parse_mode="Markdown")

ASK_PAYLOAD, ASK_PRICE = range(2)
ASK_BULK_LINES, ASK_BULK_PRICE = range(20, 22)


def _is_admin(update: Update) -> bool:
    return update.effective_user is not None and update.effective_user.id == settings.admin_user_id


async def add_start(update: Update, context: ContextTypes.DEFAULT_TYPE) -> int:
    if not _is_admin(update):
        return ConversationHandler.END
    await update.message.reply_text(
        "➕ *Add a new number*\n\n"
        "Send the listing in this format:\n"
        "`+number|api_link`\n\n"
        "Example:\n"
        "`+19435551246|https://api.example.com/sms/12345`\n\n"
        "Send /cancel to abort.",
        parse_mode="Markdown",
    )
    return ASK_PAYLOAD


async def add_payload(update: Update, context: ContextTypes.DEFAULT_TYPE) -> int:
    text = (update.message.text or "").strip()
    if "|" not in text:
        await update.message.reply_text("❌ Invalid format. Use `+number|api_link`.")
        return ASK_PAYLOAD
    raw_number, _, api_link = text.partition("|")
    number = normalize_number(raw_number)
    api_link = api_link.strip()
    if not number or not api_link.startswith(("http://", "https://")):
        await update.message.reply_text("❌ Invalid number or API link. Try again.")
        return ASK_PAYLOAD

    context.user_data["pending_number"] = number
    context.user_data["pending_api"] = api_link

    flag, country = country_meta(number)
    await update.message.reply_text(
        f"✅ Got it.\n\n{flag} {country}\n`{mask_number(number)}`\n\n"
        "Now send the *price* in USD (e.g. `1.00`).",
        parse_mode="Markdown",
    )
    return ASK_PRICE


async def add_price(update: Update, context: ContextTypes.DEFAULT_TYPE) -> int:
    text = (update.message.text or "").strip().lstrip("$")
    try:
        price = float(text)
        if price < 0:
            raise ValueError
    except ValueError:
        await update.message.reply_text("❌ Invalid price. Send a number like `1.00`.")
        return ASK_PRICE

    number = context.user_data.pop("pending_number", None)
    api_link = context.user_data.pop("pending_api", None)
    if not number or not api_link:
        await update.message.reply_text("⚠️ Session expired. Run /add again.")
        return ConversationHandler.END

    flag, country = country_meta(number)
    try:
        nid = await db.run(db.add_number, country, "Telegram", number, api_link, price)
    except Exception as exc:  # noqa: BLE001
        await update.message.reply_text(f"❌ Could not save: {exc}")
        return ConversationHandler.END

    await update.message.reply_text(
        f"✅ *Number #{nid} added*\n"
        f"{flag} {country}\n"
        f"`{mask_number(number)}`\n"
        f"Price: {fmt_money(price)}\n"
        f"Status: available",
        parse_mode="Markdown",
    )
    return ConversationHandler.END


async def add_cancel(update: Update, context: ContextTypes.DEFAULT_TYPE) -> int:
    context.user_data.pop("pending_number", None)
    context.user_data.pop("pending_api", None)
    await update.message.reply_text("Cancelled.")
    return ConversationHandler.END


def add_conversation() -> ConversationHandler:
    return ConversationHandler(
        entry_points=[CommandHandler("add", add_start)],
        states={
            ASK_PAYLOAD: [MessageHandler(filters.TEXT & ~filters.COMMAND, add_payload)],
            ASK_PRICE: [MessageHandler(filters.TEXT & ~filters.COMMAND, add_price)],
        },
        fallbacks=[CommandHandler("cancel", add_cancel)],
        allow_reentry=True,
    )


# ---------------- /bulkadd ---------------- #

def _parse_bulk_lines(text: str) -> tuple[list[tuple[str, str]], list[str]]:
    """Parse a multi-line block of `+number<sep>api_link` entries.

    Supports `|`, `----`, and tab separators. Returns (parsed, errors)
    where `parsed` is a list of (number, api_link) and `errors` are
    human-readable rejection messages.
    """
    parsed: list[tuple[str, str]] = []
    errors: list[str] = []
    seen: set[str] = set()

    for raw in text.splitlines():
        line = raw.strip()
        if not line:
            continue

        sep = None
        for candidate in ("----", "|", "\t"):
            if candidate in line:
                sep = candidate
                break
        if sep is None:
            errors.append(f"`{line[:60]}` — missing separator (use `|` or `----`)")
            continue

        raw_number, _, raw_link = line.partition(sep)
        number = normalize_number(raw_number)
        api_link = raw_link.strip()

        if not number:
            errors.append(f"`{line[:60]}` — invalid phone number")
            continue
        if not api_link.startswith(("http://", "https://")):
            errors.append(f"`{number}` — invalid api link")
            continue
        if number in seen:
            errors.append(f"`{number}` — duplicate in this list")
            continue
        seen.add(number)
        parsed.append((number, api_link))

    return parsed, errors


async def bulkadd_start(update: Update, context: ContextTypes.DEFAULT_TYPE) -> int:
    if not _is_admin(update):
        return ConversationHandler.END
    await update.message.reply_text(
        "📥 *Bulk Add Numbers*\n\n"
        "Paste your listings, one per line. Both separators work:\n"
        "`+19435551246|https://api.example.com/sms/abc`\n"
        "`+19435551246----https://api.example.com/sms/abc`\n\n"
        "Send /cancel to abort.",
        parse_mode="Markdown",
    )
    return ASK_BULK_LINES


async def bulkadd_received(update: Update, context: ContextTypes.DEFAULT_TYPE) -> int:
    text = (update.message.text or "").strip()
    if not text:
        await update.message.reply_text("❌ Empty message. Paste your listings or /cancel.")
        return ASK_BULK_LINES

    parsed, errors = _parse_bulk_lines(text)
    if not parsed:
        msg = "❌ No valid lines found.\n\n"
        if errors:
            msg += "Issues:\n" + "\n".join(f"• {e}" for e in errors[:10])
        await update.message.reply_text(msg, parse_mode="Markdown")
        return ASK_BULK_LINES

    context.user_data["bulk_parsed"] = parsed
    context.user_data["bulk_errors"] = errors

    summary = [f"✅ Parsed *{len(parsed)}* valid number(s)."]
    if errors:
        summary.append(f"⚠️ Skipped *{len(errors)}* invalid line(s).")
    summary.append("")
    summary.append("Preview (first 10):")
    for number, _link in parsed[:10]:
        flag, country = country_meta(number)
        summary.append(f"• {flag} {country} — `{mask_number(number)}`")
    summary.append("")
    summary.append("Now send the *price in USD* to apply to all of them (e.g. `1.50`).")

    await update.message.reply_text("\n".join(summary), parse_mode="Markdown")
    return ASK_BULK_PRICE


async def bulkadd_price(update: Update, context: ContextTypes.DEFAULT_TYPE) -> int:
    text = (update.message.text or "").strip().lstrip("$")
    try:
        price = float(text)
        if price < 0:
            raise ValueError
    except ValueError:
        await update.message.reply_text("❌ Invalid price. Send a number like `1.50`.")
        return ASK_BULK_PRICE

    parsed: list[tuple[str, str]] = context.user_data.pop("bulk_parsed", []) or []
    errors: list[str] = context.user_data.pop("bulk_errors", []) or []
    if not parsed:
        await update.message.reply_text("⚠️ Session expired. Run /bulkadd again.")
        return ConversationHandler.END

    added = 0
    failures: list[str] = []
    for number, api_link in parsed:
        flag, country = country_meta(number)
        try:
            await db.run(db.add_number, country, "Telegram", number, api_link, price)
            added += 1
        except Exception as exc:  # likely duplicate UNIQUE
            failures.append(f"`{number}` — {exc}")

    lines = [
        "✅ *Bulk Add Complete*",
        "",
        f"• Added: *{added}*",
        f"• Price: *{fmt_money(price)}* each",
    ]
    if failures:
        lines.append(f"• Failed: *{len(failures)}* (likely already in stock)")
    if errors:
        lines.append(f"• Skipped earlier: *{len(errors)}*")

    if failures:
        lines.append("")
        lines.append("Failures:")
        for f in failures[:10]:
            lines.append(f"• {f}")
        if len(failures) > 10:
            lines.append(f"…and {len(failures) - 10} more")

    await update.message.reply_text("\n".join(lines), parse_mode="Markdown")
    return ConversationHandler.END


async def bulkadd_cancel(update: Update, context: ContextTypes.DEFAULT_TYPE) -> int:
    context.user_data.pop("bulk_parsed", None)
    context.user_data.pop("bulk_errors", None)
    if update.message:
        await update.message.reply_text("Cancelled.")
    return ConversationHandler.END


def bulkadd_conversation() -> ConversationHandler:
    return ConversationHandler(
        entry_points=[CommandHandler("bulkadd", bulkadd_start)],
        states={
            ASK_BULK_LINES: [MessageHandler(filters.TEXT & ~filters.COMMAND, bulkadd_received)],
            ASK_BULK_PRICE: [MessageHandler(filters.TEXT & ~filters.COMMAND, bulkadd_price)],
        },
        fallbacks=[CommandHandler("cancel", bulkadd_cancel)],
        allow_reentry=True,
    )


# ---------------- /broadcast ---------------- #

ASK_BROADCAST_TEXT, CONFIRM_BROADCAST = range(10, 12)


async def broadcast_start(update: Update, context: ContextTypes.DEFAULT_TYPE) -> int:
    if not _is_admin(update):
        return ConversationHandler.END
    await update.message.reply_text(
        "📣 *Broadcast a message*\n\n"
        "Send the message you want to deliver to every user.\n"
        "Markdown formatting is supported.\n\n"
        "Send /cancel to abort.",
        parse_mode="Markdown",
    )
    return ASK_BROADCAST_TEXT


async def broadcast_received(update: Update, context: ContextTypes.DEFAULT_TYPE) -> int:
    text = (update.message.text_markdown_v2 or update.message.text or "").strip()
    raw_text = (update.message.text or "").strip()
    if not raw_text:
        await update.message.reply_text("❌ Empty message. Send some text or /cancel.")
        return ASK_BROADCAST_TEXT

    context.user_data["broadcast_text"] = raw_text
    user_ids = await db.run(db.all_user_ids)
    context.user_data["broadcast_targets"] = user_ids

    keyboard = InlineKeyboardMarkup([
        [
            InlineKeyboardButton("Send", callback_data="bcast_send"),
            InlineKeyboardButton("Cancel", callback_data="bcast_cancel"),
        ],
    ])
    preview = (
        f"📋 *Preview* (will be sent to *{len(user_ids)}* users)\n\n"
        "─────────────\n"
        f"{raw_text}\n"
        "─────────────\n\n"
        "Confirm to send."
    )
    await update.message.reply_text(preview, parse_mode="Markdown", reply_markup=keyboard)
    return CONFIRM_BROADCAST


async def broadcast_confirm(update: Update, context: ContextTypes.DEFAULT_TYPE) -> int:
    query = update.callback_query
    if not query:
        return ConversationHandler.END
    await query.answer()

    text = context.user_data.pop("broadcast_text", None)
    targets: list[int] = context.user_data.pop("broadcast_targets", []) or []
    if not text or not targets:
        await query.edit_message_text("⚠️ Broadcast expired. Run /broadcast again.")
        return ConversationHandler.END

    await query.edit_message_text(f"📡 Sending to {len(targets)} users…")

    sent = 0
    blocked = 0
    failed = 0
    bot = context.bot
    for idx, uid in enumerate(targets, start=1):
        try:
            await bot.send_message(chat_id=uid, text=text, parse_mode="Markdown")
            sent += 1
        except Forbidden:
            blocked += 1
        except TelegramError as exc:
            failed += 1
            log.warning("broadcast to %s failed: %s", uid, exc)
        # ~25 msgs/sec, well below Telegram's 30/sec global limit
        if idx % 25 == 0:
            await asyncio.sleep(1.0)
        else:
            await asyncio.sleep(0.04)

    summary = (
        "✅ *Broadcast complete*\n\n"
        f"• Sent: {sent}\n"
        f"• Blocked the bot: {blocked}\n"
        f"• Failed: {failed}\n"
        f"• Total targets: {len(targets)}"
    )
    try:
        await query.edit_message_text(summary, parse_mode="Markdown")
    except TelegramError:
        await context.bot.send_message(chat_id=query.from_user.id, text=summary, parse_mode="Markdown")
    return ConversationHandler.END


async def broadcast_cancel_cb(update: Update, context: ContextTypes.DEFAULT_TYPE) -> int:
    query = update.callback_query
    if query:
        await query.answer()
        await query.edit_message_text("Broadcast cancelled.")
    context.user_data.pop("broadcast_text", None)
    context.user_data.pop("broadcast_targets", None)
    return ConversationHandler.END


async def broadcast_cancel_cmd(update: Update, context: ContextTypes.DEFAULT_TYPE) -> int:
    context.user_data.pop("broadcast_text", None)
    context.user_data.pop("broadcast_targets", None)
    if update.message:
        await update.message.reply_text("Broadcast cancelled.")
    return ConversationHandler.END


def broadcast_conversation() -> ConversationHandler:
    return ConversationHandler(
        entry_points=[CommandHandler("broadcast", broadcast_start)],
        states={
            ASK_BROADCAST_TEXT: [
                MessageHandler(filters.TEXT & ~filters.COMMAND, broadcast_received),
            ],
            CONFIRM_BROADCAST: [
                CallbackQueryHandler(broadcast_confirm, pattern=r"^bcast_send$"),
                CallbackQueryHandler(broadcast_cancel_cb, pattern=r"^bcast_cancel$"),
            ],
        },
        fallbacks=[CommandHandler("cancel", broadcast_cancel_cmd)],
        allow_reentry=True,
    )
