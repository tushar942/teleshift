"""Past orders + OTP fetch."""
from __future__ import annotations

from telegram import Update
from telegram.ext import ContextTypes

from .. import db
from ..i18n import t
from ..keyboards import back_to_menu, orders_keyboard
from ..services.otp import fetch_otp
from ..utils import country_meta, fmt_money


async def show_orders(update: Update, context: ContextTypes.DEFAULT_TYPE) -> None:
    query = update.callback_query
    user = update.effective_user
    if not query or user is None:
        return
    await query.answer()
    lang = await db.run(db.get_user_lang, user.id)

    orders = await db.run(db.get_user_orders, user.id, 25)
    if not orders:
        await query.edit_message_text(
            f"📦 *{t(lang, 'orders.empty')}*\n\n{t(lang, 'orders.empty_hint')}",
            reply_markup=back_to_menu(lang),
            parse_mode="Markdown",
        )
        return

    lines = [f"📦 *{t(lang, 'orders.title')}*\n"]
    for o in orders:
        flag, country = country_meta(o["number"])
        lines.append(
            f"\n*#{o['order_id']}* {flag} {o['service']} {country}\n"
            f"`{o['number']}` — {fmt_money(o['price'])}"
        )

    await query.edit_message_text(
        "".join(lines),
        reply_markup=orders_keyboard(orders, lang),
        parse_mode="Markdown",
    )


async def get_otp(update: Update, context: ContextTypes.DEFAULT_TYPE) -> None:
    query = update.callback_query
    user = update.effective_user
    if not query or not query.data or user is None:
        return
    lang = await db.run(db.get_user_lang, user.id)
    try:
        order_id = int(query.data.split(":")[1])
    except (IndexError, ValueError):
        await query.answer(t(lang, "orders.invalid"), show_alert=True)
        return

    order = await db.run(db.get_order_for_user, order_id, user.id)
    if not order:
        await query.answer(t(lang, "orders.not_found"), show_alert=True)
        return

    await query.answer(t(lang, "orders.fetching"))
    otp = await fetch_otp(order["api_link"])
    if otp:
        await context.bot.send_message(
            chat_id=user.id,
            text=f"🔐 *{t(lang, 'orders.your_otp')}:* `{otp}`\nOrder #{order['order_id']}",
            parse_mode="Markdown",
        )
    else:
        await context.bot.send_message(
            chat_id=user.id,
            text=(
                f"⏳ {t(lang, 'orders.no_otp', order=order['order_id'])}\n"
                f"{t(lang, 'orders.try_again')}"
            ),
        )
