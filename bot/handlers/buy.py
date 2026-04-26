"""Browse available numbers and place orders."""
from __future__ import annotations

from telegram import Update
from telegram.ext import ContextTypes

from .. import db
from ..config import settings
from ..i18n import t
from ..keyboards import (
    back_to_menu,
    buy_pagination,
    main_menu,
    number_actions,
)
from ..utils import country_meta, fmt_money, mask_number, mask_user_id


def _format_listing(num, balance: float, lang: str) -> str:
    flag, country = country_meta(num["number"])
    masked = mask_number(num["number"])
    return (
        f"{flag} *{num['service']} {country}*\n"
        f"`{masked}`\n"
        f"{t(lang, 'buy.price')}: {fmt_money(num['price'])}\n"
        f"{t(lang, 'buy.your_balance')}: {fmt_money(balance)}"
    )


async def show_buy(update: Update, context: ContextTypes.DEFAULT_TYPE) -> None:
    query = update.callback_query
    if not query or not query.data:
        return
    await query.answer()
    try:
        page = max(0, int(query.data.split(":")[1]))
    except (IndexError, ValueError):
        page = 0

    user = update.effective_user
    if user is None:
        return
    lang = await db.run(db.get_user_lang, user.id)

    total = await db.run(db.count_available_numbers)
    if total == 0:
        await query.edit_message_text(
            f"📭 {t(lang, 'buy.no_stock')}",
            reply_markup=back_to_menu(lang),
        )
        return

    page_size = settings.page_size
    total_pages = max(1, (total + page_size - 1) // page_size)
    if page >= total_pages:
        page = total_pages - 1

    rows = await db.run(db.list_available_numbers, page_size, page * page_size)
    user_row = await db.run(db.get_user, user.id)
    balance = float(user_row["balance"]) if user_row else 0.0

    header = (
        f"🛒 *{t(lang, 'buy.title')}*\n"
        f"{t(lang, 'buy.showing', n=len(rows), total=total)}\n"
        f"{t(lang, 'buy.tap_listing')}\n"
    )
    listing_lines = []
    buttons = []
    for num in rows:
        flag, country = country_meta(num["number"])
        masked = mask_number(num["number"])
        listing_lines.append(
            f"\n{flag} *{country} — {num['service']}*\n"
            f"`{masked}` · {fmt_money(num['price'])}"
        )
        buttons.append([
            _listing_button(num, page, flag, country),
        ])

    nav_rows = buy_pagination(page, total_pages, lang)
    keyboard = buttons + nav_rows

    from telegram import InlineKeyboardMarkup
    await query.edit_message_text(
        header + "".join(listing_lines) + f"\n\n💰 {t(lang, 'buy.your_balance')}: {fmt_money(balance)}",
        reply_markup=InlineKeyboardMarkup(keyboard),
        parse_mode="Markdown",
    )


def _listing_button(num, page: int, flag: str, country: str):
    from telegram import InlineKeyboardButton
    return InlineKeyboardButton(
        f"{flag} {country} · {fmt_money(num['price'])}",
        callback_data=f"view:{num['id']}:{page}",
    )


async def view_number(update: Update, context: ContextTypes.DEFAULT_TYPE) -> None:
    query = update.callback_query
    if not query or not query.data:
        return
    await query.answer()
    try:
        _, num_id, page = query.data.split(":")
        number_id = int(num_id)
        page_n = int(page)
    except ValueError:
        return

    user = update.effective_user
    if user is None:
        return
    lang = await db.run(db.get_user_lang, user.id)

    num = await db.run(db.get_number, number_id)
    if not num or num["status"] != "available":
        await query.edit_message_text(
            f"😢 {t(lang, 'buy.sold_out_msg')}",
            reply_markup=back_to_menu(lang),
        )
        return

    user_row = await db.run(db.get_user, user.id)
    balance = float(user_row["balance"]) if user_row else 0.0
    await query.edit_message_text(
        _format_listing(num, balance, lang),
        reply_markup=number_actions(number_id, page_n, lang),
        parse_mode="Markdown",
    )


async def add_to_cart(update: Update, context: ContextTypes.DEFAULT_TYPE) -> None:
    query = update.callback_query
    if not query or not query.data:
        return
    user = update.effective_user
    if user is None:
        return
    lang = await db.run(db.get_user_lang, user.id)
    try:
        _, num_id, page = query.data.split(":")
        number_id = int(num_id)
        page_n = int(page)
    except ValueError:
        await query.answer(t(lang, "buy.invalid"), show_alert=True)
        return

    result = await db.run(db.add_to_cart, user.id, number_id)
    if result == "ok":
        await query.answer(f"{t(lang, 'buy.added')} ✅")
    elif result == "exists":
        await query.answer(f"{t(lang, 'buy.exists')} 🛍", show_alert=False)
    else:
        await query.answer(t(lang, "buy.unavailable"), show_alert=True)

    # Refresh listing view
    query.data = f"view:{number_id}:{page_n}"
    await view_number(update, context)


async def buy_now(update: Update, context: ContextTypes.DEFAULT_TYPE) -> None:
    query = update.callback_query
    if not query or not query.data:
        return
    user = update.effective_user
    if user is None:
        return
    lang = await db.run(db.get_user_lang, user.id)
    try:
        _, num_id, page = query.data.split(":")
        number_id = int(num_id)
        page_n = int(page)
    except ValueError:
        await query.answer(t(lang, "buy.invalid"), show_alert=True)
        return

    num = await db.run(db.get_number, number_id)
    if not num or num["status"] != "available":
        await query.answer(t(lang, "buy.sold_out_alert"), show_alert=True)
        await show_buy(update, context)
        return

    user_row = await db.run(db.get_user, user.id)
    balance = float(user_row["balance"]) if user_row else 0.0
    price = float(num["price"])
    if balance < price:
        from ..services.vouches import get_vouches_link
        link = await get_vouches_link(context.bot, settings.vouches_channel_id)
        await query.answer(t(lang, "buy.insufficient"), show_alert=True)
        await query.edit_message_text(
            f"❌ {t(lang, 'buy.insufficient')}\n\n"
            f"{t(lang, 'buy.price')}: {fmt_money(price)}\n"
            f"{t(lang, 'buy.your_balance')}: {fmt_money(balance)}\n\n"
            f"{t(lang, 'buy.tap_deposit')}",
            reply_markup=main_menu(link, lang),
            parse_mode="Markdown",
        )
        return

    failed = await db.run(db.reserve_numbers_atomic, [number_id])
    if failed:
        await query.answer(t(lang, "buy.just_sold"), show_alert=True)
        await show_buy(update, context)
        return

    # Charge & finalize
    await db.run(db.add_balance, user.id, -price)
    await db.run(db.create_order, user.id, number_id, price)
    await db.run(db.mark_sold, number_id)
    await db.run(db.clear_cart_items, user.id, [number_id])

    flag, country = country_meta(num["number"])
    await _post_vouch(context, user.id, [num])

    from ..services.vouches import get_vouches_link
    link = await get_vouches_link(context.bot, settings.vouches_channel_id)
    await query.answer(f"{t(lang, 'buy.purchase_complete_alert')} ✅")
    await query.edit_message_text(
        f"✅ *{t(lang, 'buy.purchase_complete_title')}*\n\n"
        f"{flag} {num['service']} {country}\n"
        f"{t(lang, 'buy.price')}: {fmt_money(price)}\n\n"
        f"{t(lang, 'buy.open_orders_hint')}",
        reply_markup=main_menu(link, lang),
        parse_mode="Markdown",
    )


async def _post_vouch(context: ContextTypes.DEFAULT_TYPE, user_id: int, numbers: list) -> None:
    if not numbers:
        return
    lines = ["✅ *New Purchase Completed*", f"👤 User ID: `{mask_user_id(user_id)}`"]
    for n in numbers:
        flag, country = country_meta(n["number"])
        lines.append(f"📦 {flag} {n['service']} {country} — {fmt_money(n['price'])}")
    text = "\n".join(lines)
    try:
        await context.bot.send_message(
            chat_id=settings.vouches_channel_id,
            text=text,
            parse_mode="Markdown",
        )
    except Exception as exc:  # noqa: BLE001 — best-effort posting
        import logging
        logging.getLogger("teleshift").warning("Failed to post vouch: %s", exc)


async def show_vouches(update: Update, context: ContextTypes.DEFAULT_TYPE) -> None:
    """Fallback when we couldn't resolve a clickable channel link."""
    query = update.callback_query
    user = update.effective_user
    if not query or user is None:
        return
    await query.answer()
    lang = await db.run(db.get_user_lang, user.id)
    from ..services.vouches import get_vouches_link
    link = await get_vouches_link(context.bot, settings.vouches_channel_id)
    if link:
        text = (
            f"✅ *{t(lang, 'btn.vouches')}*\n\n{link}"
        )
    else:
        text = (
            f"✅ *{t(lang, 'btn.vouches')}*\n\n"
            "_Channel link is being resolved. Try again shortly._"
        )
    await query.edit_message_text(
        text,
        reply_markup=back_to_menu(lang),
        parse_mode="Markdown",
        disable_web_page_preview=False,
    )
