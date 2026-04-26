"""Start command, main menu rendering, and language picker."""
from __future__ import annotations

from telegram import Update
from telegram.ext import ContextTypes

from .. import db
from ..config import settings
from ..i18n import LANGUAGES, normalize_lang, t
from ..keyboards import language_keyboard, main_menu
from ..services.vouches import get_vouches_link
from ..utils import fmt_money


async def _menu_text(user_id: int, lang: str) -> str:
    user = await db.run(db.get_user, user_id)
    balance = float(user["balance"]) if user else 0.0
    orders = await db.run(db.count_user_orders, user_id)
    tagline = "[Premium Numbers Marketplace](https://t.me/teleshiftupdates)"
    return (
        f"👋 *{t(lang, 'menu.welcome')}*\n"
        f"{tagline}\n\n"
        f"{t(lang, 'menu.body')}\n"
        "━━━━━━━━━━━━━━━━━━━━\n"
        f"👛 {t(lang, 'menu.balance')}: *{fmt_money(balance)}*\n"
        f"📋 {t(lang, 'menu.orders')}: *{orders}*\n"
        "━━━━━━━━━━━━━━━━━━━━\n"
        f"🛡 {t(lang, 'menu.trust')}\n\n"
        f"{t(lang, 'menu.choose')}"
    )


async def _resolve_link(context: ContextTypes.DEFAULT_TYPE) -> str | None:
    return await get_vouches_link(context.bot, settings.vouches_channel_id)


async def start(update: Update, context: ContextTypes.DEFAULT_TYPE) -> None:
    user = update.effective_user
    if user is None:
        return
    # Auto-detect language for new users from their Telegram client setting.
    auto_lang = normalize_lang(getattr(user, "language_code", None))
    await db.run(db.upsert_user, user.id, user.username, auto_lang)
    lang = await db.run(db.get_user_lang, user.id)
    link = await _resolve_link(context)
    text = await _menu_text(user.id, lang)
    if update.message:
        await update.message.reply_text(
            text,
            reply_markup=main_menu(link, lang),
            parse_mode="Markdown",
            disable_web_page_preview=True,
        )


async def show_menu(update: Update, context: ContextTypes.DEFAULT_TYPE) -> None:
    user = update.effective_user
    if user is None:
        return
    lang = await db.run(db.get_user_lang, user.id)
    link = await _resolve_link(context)
    text = await _menu_text(user.id, lang)
    query = update.callback_query
    if query:
        await query.answer()
        await query.edit_message_text(
            text,
            reply_markup=main_menu(link, lang),
            parse_mode="Markdown",
            disable_web_page_preview=True,
        )
    elif update.message:
        await update.message.reply_text(
            text,
            reply_markup=main_menu(link, lang),
            parse_mode="Markdown",
            disable_web_page_preview=True,
        )


async def noop(update: Update, context: ContextTypes.DEFAULT_TYPE) -> None:
    if update.callback_query:
        await update.callback_query.answer()


async def show_language_picker(update: Update, context: ContextTypes.DEFAULT_TYPE) -> None:
    query = update.callback_query
    user = update.effective_user
    if not query or user is None:
        return
    await query.answer()
    lang = await db.run(db.get_user_lang, user.id)
    await query.edit_message_text(
        f"🌐 *{t(lang, 'lang.title')}*",
        reply_markup=language_keyboard(lang),
        parse_mode="Markdown",
    )


async def set_language(update: Update, context: ContextTypes.DEFAULT_TYPE) -> None:
    query = update.callback_query
    user = update.effective_user
    if not query or not query.data or user is None:
        return
    try:
        new_lang = query.data.split(":", 1)[1]
    except IndexError:
        await query.answer()
        return
    if new_lang not in LANGUAGES:
        await query.answer()
        return
    await db.run(db.set_user_lang, user.id, new_lang)
    await query.answer(t(new_lang, "lang.set"))
    # Refresh into the main menu in the new language.
    link = await _resolve_link(context)
    text = await _menu_text(user.id, new_lang)
    await query.edit_message_text(
        text,
        reply_markup=main_menu(link, new_lang),
        parse_mode="Markdown",
        disable_web_page_preview=True,
    )
