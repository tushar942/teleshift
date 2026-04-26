"""Cart view, removal, and checkout."""
from __future__ import annotations

from telegram import Update
from telegram.ext import ContextTypes

from .. import db
from ..i18n import t
from ..keyboards import back_to_menu, cart_keyboard, main_menu
from ..utils import country_meta, fmt_money, mask_number


async def show_cart(update: Update, context: ContextTypes.DEFAULT_TYPE) -> None:
    query = update.callback_query
    user = update.effective_user
    if not query or user is None:
        return
    await query.answer()
    lang = await db.run(db.get_user_lang, user.id)

    items = await db.run(db.get_cart, user.id)
    if not items:
        await query.edit_message_text(
            f"🛍 *{t(lang, 'cart.empty')}*\n\n{t(lang, 'cart.empty_hint')}",
            reply_markup=back_to_menu(lang),
            parse_mode="Markdown",
        )
        return

    lines = [f"🛍 *{t(lang, 'cart.title')}*\n"]
    total = 0.0
    for n in items:
        flag, country = country_meta(n["number"])
        masked = mask_number(n["number"])
        total += float(n["price"])
        lines.append(
            f"\n{flag} *{n['service']} {country}* (#{n['id']})\n"
            f"`{masked}` — {fmt_money(n['price'])}"
        )
    lines.append(f"\n\n*{t(lang, 'cart.total')}:* {fmt_money(total)}")

    user_row = await db.run(db.get_user, user.id)
    balance = float(user_row["balance"]) if user_row else 0.0
    lines.append(f"\n💰 {t(lang, 'buy.your_balance')}: {fmt_money(balance)}")

    await query.edit_message_text(
        "".join(lines),
        reply_markup=cart_keyboard(items, lang),
        parse_mode="Markdown",
    )


async def remove_from_cart(update: Update, context: ContextTypes.DEFAULT_TYPE) -> None:
    query = update.callback_query
    user = update.effective_user
    if not query or not query.data or user is None:
        return
    lang = await db.run(db.get_user_lang, user.id)
    try:
        number_id = int(query.data.split(":")[1])
    except (IndexError, ValueError):
        await query.answer(t(lang, "buy.invalid"), show_alert=True)
        return

    removed = await db.run(db.remove_from_cart, user.id, number_id)
    await query.answer(f"{t(lang, 'cart.removed')} ✅" if removed else t(lang, "cart.not_in"))
    await show_cart(update, context)


async def checkout(update: Update, context: ContextTypes.DEFAULT_TYPE) -> None:
    from .buy import _post_vouch  # avoid circular import

    query = update.callback_query
    user = update.effective_user
    if not query or user is None:
        return
    lang = await db.run(db.get_user_lang, user.id)

    items = await db.run(db.get_cart, user.id)
    if not items:
        await query.answer(t(lang, "cart.empty_alert"), show_alert=True)
        return

    total = sum(float(n["price"]) for n in items)
    user_row = await db.run(db.get_user, user.id)
    balance = float(user_row["balance"]) if user_row else 0.0
    if balance < total:
        from ..config import settings
        from ..services.vouches import get_vouches_link
        link = await get_vouches_link(context.bot, settings.vouches_channel_id)
        await query.answer(t(lang, "buy.insufficient"), show_alert=True)
        await query.edit_message_text(
            f"❌ {t(lang, 'buy.insufficient')}\n\n"
            f"{t(lang, 'cart.total')}: {fmt_money(total)}\n"
            f"{t(lang, 'buy.your_balance')}: {fmt_money(balance)}\n\n"
            f"{t(lang, 'buy.tap_deposit')}",
            reply_markup=main_menu(link, lang),
            parse_mode="Markdown",
        )
        return

    ids = [int(n["id"]) for n in items]
    failed = await db.run(db.reserve_numbers_atomic, ids)
    if failed:
        # Remove now-unavailable items from cart and re-render
        await db.run(db.clear_cart_items, user.id, failed)
        # Release any successfully reserved ones so they remain available
        succeeded = [i for i in ids if i not in failed]
        for nid in succeeded:
            await db.run(db.release_reservation, nid)
        await query.answer(t(lang, "cart.some_sold_out"), show_alert=True)
        await show_cart(update, context)
        return

    # All reserved — finalize
    await db.run(db.add_balance, user.id, -total)
    purchased = []
    for n in items:
        await db.run(db.create_order, user.id, int(n["id"]), float(n["price"]))
        await db.run(db.mark_sold, int(n["id"]))
        purchased.append(n)
    await db.run(db.clear_cart_items, user.id, ids)

    await _post_vouch(context, user.id, purchased)

    summary_lines = [f"✅ *{t(lang, 'cart.checkout_complete')}*\n"]
    for n in purchased:
        flag, country = country_meta(n["number"])
        summary_lines.append(f"\n{flag} {n['service']} {country} — {fmt_money(n['price'])}")
    summary_lines.append(f"\n\n*{t(lang, 'cart.total_charged')}:* {fmt_money(total)}")
    summary_lines.append(f"\n\n{t(lang, 'cart.open_orders_hint')}")

    from ..config import settings
    from ..services.vouches import get_vouches_link
    link = await get_vouches_link(context.bot, settings.vouches_channel_id)
    await query.answer(f"{t(lang, 'buy.purchase_complete_alert')} ✅")
    await query.edit_message_text(
        "".join(summary_lines),
        reply_markup=main_menu(link, lang),
        parse_mode="Markdown",
    )
