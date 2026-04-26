"""Balance view, deposit instructions, and admin top-up."""
from __future__ import annotations

from telegram import Update
from telegram.ext import ContextTypes

from .. import db
from ..config import settings
from ..i18n import t
from ..keyboards import back_to_menu, deposit_keyboard
from ..utils import fmt_money


async def show_balance(update: Update, context: ContextTypes.DEFAULT_TYPE) -> None:
    query = update.callback_query
    user = update.effective_user
    if not query or user is None:
        return
    await query.answer()
    lang = await db.run(db.get_user_lang, user.id)

    user_row = await db.run(db.get_user, user.id)
    balance = float(user_row["balance"]) if user_row else 0.0
    orders = await db.run(db.count_user_orders, user.id)

    await query.edit_message_text(
        f"💰 *{t(lang, 'balance.title')}*\n\n"
        f"{t(lang, 'balance.balance')}: *{fmt_money(balance)}*\n"
        f"{t(lang, 'balance.lifetime')}: {orders}",
        reply_markup=back_to_menu(lang),
        parse_mode="Markdown",
    )


async def show_deposit(update: Update, context: ContextTypes.DEFAULT_TYPE) -> None:
    query = update.callback_query
    user = update.effective_user
    if not query or user is None:
        return
    await query.answer()
    lang = await db.run(db.get_user_lang, user.id)

    await query.edit_message_text(
        f"➕ *{t(lang, 'deposit.title')}*\n\n"
        "To top up your balance, contact the admin with the amount you want to add.\n\n"
        f"Your User ID: `{user.id}`\n\n"
        "_The admin can credit your wallet using_ `/credit <user_id> <amount>`.",
        reply_markup=deposit_keyboard(lang),
        parse_mode="Markdown",
    )


async def credit_command(update: Update, context: ContextTypes.DEFAULT_TYPE) -> None:
    """Admin-only: /credit <user_id> <amount> — top up a user's balance."""
    user = update.effective_user
    if user is None or user.id != settings.admin_user_id:
        return
    if not context.args or len(context.args) != 2:
        await update.message.reply_text("Usage: /credit <user_id> <amount>")
        return
    try:
        target_id = int(context.args[0])
        amount = float(context.args[1])
    except ValueError:
        await update.message.reply_text("Invalid arguments. Usage: /credit <user_id> <amount>")
        return

    await db.run(db.upsert_user, target_id, None)
    new_balance = await db.run(db.add_balance, target_id, amount)
    await update.message.reply_text(
        f"✅ Credited {fmt_money(amount)} to user `{target_id}`.\nNew balance: {fmt_money(new_balance)}",
        parse_mode="Markdown",
    )
    try:
        target_lang = await db.run(db.get_user_lang, target_id)
        await context.bot.send_message(
            chat_id=target_id,
            text=f"💰 {t(target_lang, 'credit.notify', amount=fmt_money(amount), balance=fmt_money(new_balance))}",
            parse_mode="Markdown",
        )
    except Exception:
        pass
