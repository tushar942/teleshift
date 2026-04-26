"""Crypto deposit flow powered by NowPayments."""
from __future__ import annotations

import logging

from telegram import InlineKeyboardButton, InlineKeyboardMarkup, Update
from telegram.ext import (
    CallbackQueryHandler,
    CommandHandler,
    ContextTypes,
    ConversationHandler,
    MessageHandler,
    filters,
)

from .. import db
from ..i18n import t
from ..keyboards import back_to_menu
from ..services.nowpayments import (
    SUPPORTED_CURRENCIES,
    NowPaymentsError,
    create_payment,
    get_payment_status,
)
from ..utils import fmt_money

log = logging.getLogger("teleshift.deposit")

PRESET_AMOUNTS_USD = [10, 25, 50, 100, 250, 500]
MIN_CUSTOM_USD = 5
MAX_CUSTOM_USD = 10_000

ASK_CUSTOM_AMOUNT = 0


def _amount_keyboard(lang: str) -> InlineKeyboardMarkup:
    rows: list[list[InlineKeyboardButton]] = []
    row: list[InlineKeyboardButton] = []
    for amt in PRESET_AMOUNTS_USD:
        row.append(InlineKeyboardButton(f"${amt}", callback_data=f"dep_amt:{amt}"))
        if len(row) == 3:
            rows.append(row)
            row = []
    if row:
        rows.append(row)
    rows.append([InlineKeyboardButton(t(lang, "btn.custom_amount"), callback_data="dep_custom")])
    rows.append([InlineKeyboardButton(t(lang, "btn.main_menu"), callback_data="menu")])
    return InlineKeyboardMarkup(rows)


def _currency_keyboard(amount: int, lang: str) -> InlineKeyboardMarkup:
    rows: list[list[InlineKeyboardButton]] = []
    row: list[InlineKeyboardButton] = []
    for label, code in SUPPORTED_CURRENCIES:
        row.append(InlineKeyboardButton(label, callback_data=f"dep_cur:{amount}:{code}"))
        if len(row) == 2:
            rows.append(row)
            row = []
    if row:
        rows.append(row)
    rows.append([InlineKeyboardButton(t(lang, "btn.back"), callback_data="deposit")])
    return InlineKeyboardMarkup(rows)


def _payment_keyboard(payment_id: str, lang: str) -> InlineKeyboardMarkup:
    return InlineKeyboardMarkup(
        [
            [InlineKeyboardButton(t(lang, "btn.check_status"), callback_data=f"dep_chk:{payment_id}")],
            [InlineKeyboardButton(t(lang, "btn.main_menu"), callback_data="menu")],
        ]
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
        f"{t(lang, 'deposit.choose_amount')}",
        reply_markup=_amount_keyboard(lang),
        parse_mode="Markdown",
    )


async def choose_currency(update: Update, context: ContextTypes.DEFAULT_TYPE) -> None:
    query = update.callback_query
    user = update.effective_user
    if not query or not query.data or user is None:
        return
    await query.answer()
    lang = await db.run(db.get_user_lang, user.id)
    try:
        amount = int(query.data.split(":")[1])
    except (IndexError, ValueError):
        return
    await query.edit_message_text(
        f"💵 {t(lang, 'deposit.amount')}: *${amount} USD*\n\n"
        f"{t(lang, 'deposit.choose_currency')}",
        reply_markup=_currency_keyboard(amount, lang),
        parse_mode="Markdown",
    )


async def create_invoice(update: Update, context: ContextTypes.DEFAULT_TYPE) -> None:
    query = update.callback_query
    user = update.effective_user
    if not query or not query.data or user is None:
        return
    lang = await db.run(db.get_user_lang, user.id)
    await query.answer(t(lang, "deposit.creating"))

    try:
        _, amount_str, currency = query.data.split(":")
        amount = int(amount_str)
    except (ValueError, IndexError):
        await query.edit_message_text(t(lang, "deposit.invalid_request"), reply_markup=back_to_menu(lang))
        return

    try:
        result = await create_payment(amount_usd=float(amount), pay_currency=currency, user_id=user.id)
    except NowPaymentsError as e:
        await query.edit_message_text(
            f"❌ {t(lang, 'deposit.could_not_create')}\n\n_{e}_\n\n"
            f"{t(lang, 'deposit.try_different')}",
            reply_markup=_amount_keyboard(lang),
            parse_mode="Markdown",
        )
        return

    payment_id = str(result.get("payment_id"))
    pay_address = str(result.get("pay_address", ""))
    pay_amount = float(result.get("pay_amount", 0))
    pay_currency = str(result.get("pay_currency", currency)).upper()

    if not payment_id or not pay_address or not pay_amount:
        await query.edit_message_text(
            f"❌ {t(lang, 'deposit.incomplete_response')}",
            reply_markup=_amount_keyboard(lang),
        )
        return

    await db.run(
        db.create_payment,
        user.id,
        payment_id,
        float(amount),
        pay_currency.lower(),
        pay_amount,
        pay_address,
    )

    await query.edit_message_text(
        f"🧾 *{t(lang, 'deposit.invoice_title')}*\n\n"
        f"{t(lang, 'deposit.amount')}: *${amount} USD*\n"
        f"{t(lang, 'deposit.pay_exactly')}: `{pay_amount}` *{pay_currency}*\n\n"
        f"{t(lang, 'deposit.to_address')}\n`{pay_address}`\n\n"
        f"{t(lang, 'deposit.auto_credit')}\n"
        f"_{t(lang, 'deposit.invoice_id')}: `{payment_id}`_",
        reply_markup=_payment_keyboard(payment_id, lang),
        parse_mode="Markdown",
    )


async def custom_amount_start(update: Update, context: ContextTypes.DEFAULT_TYPE) -> int:
    query = update.callback_query
    user = update.effective_user
    if not query or user is None:
        return ConversationHandler.END
    lang = await db.run(db.get_user_lang, user.id)
    await query.answer()
    await query.edit_message_text(
        f"✏️ *{t(lang, 'deposit.custom_title')}*\n\n"
        f"{t(lang, 'deposit.custom_prompt', min=MIN_CUSTOM_USD, max=f'{MAX_CUSTOM_USD:,}')}",
        parse_mode="Markdown",
    )
    return ASK_CUSTOM_AMOUNT


async def custom_amount_received(update: Update, context: ContextTypes.DEFAULT_TYPE) -> int:
    user = update.effective_user
    if not update.message or not update.message.text or user is None:
        return ASK_CUSTOM_AMOUNT
    lang = await db.run(db.get_user_lang, user.id)
    text = update.message.text.strip().lstrip("$").replace(",", "")
    try:
        amount = float(text)
    except ValueError:
        await update.message.reply_text(
            f"❌ {t(lang, 'deposit.not_a_number')}",
            parse_mode="Markdown",
        )
        return ASK_CUSTOM_AMOUNT

    if amount < MIN_CUSTOM_USD or amount > MAX_CUSTOM_USD:
        await update.message.reply_text(
            f"❌ {t(lang, 'deposit.out_of_range', min=MIN_CUSTOM_USD, max=f'{MAX_CUSTOM_USD:,}')}",
        )
        return ASK_CUSTOM_AMOUNT

    # Round to whole dollars for the rest of the flow.
    amt_int = int(round(amount))
    await update.message.reply_text(
        f"💵 {t(lang, 'deposit.amount')}: *${amt_int} USD*\n\n"
        f"{t(lang, 'deposit.choose_currency')}",
        reply_markup=_currency_keyboard(amt_int, lang),
        parse_mode="Markdown",
    )
    return ConversationHandler.END


async def custom_amount_cancel(update: Update, context: ContextTypes.DEFAULT_TYPE) -> int:
    user = update.effective_user
    if update.message and user is not None:
        lang = await db.run(db.get_user_lang, user.id)
        await update.message.reply_text(t(lang, "deposit.cancelled"))
    return ConversationHandler.END


def custom_amount_conversation() -> ConversationHandler:
    return ConversationHandler(
        entry_points=[CallbackQueryHandler(custom_amount_start, pattern=r"^dep_custom$")],
        states={
            ASK_CUSTOM_AMOUNT: [
                MessageHandler(filters.TEXT & ~filters.COMMAND, custom_amount_received),
            ],
        },
        fallbacks=[CommandHandler("cancel", custom_amount_cancel)],
        allow_reentry=True,
    )


async def check_status(update: Update, context: ContextTypes.DEFAULT_TYPE) -> None:
    query = update.callback_query
    user = update.effective_user
    if not query or not query.data or user is None:
        return
    lang = await db.run(db.get_user_lang, user.id)
    payment_id = query.data.split(":", 1)[1]
    await query.answer(t(lang, "deposit.checking"))
    try:
        info = await get_payment_status(payment_id)
    except NowPaymentsError as e:
        await query.answer(f"Error: {e}", show_alert=True)
        return
    status = str(info.get("payment_status", "unknown"))
    actually_paid = info.get("actually_paid") or 0
    pretty = {
        "waiting": f"⏳ {t(lang, 'status.waiting')}",
        "confirming": f"🔄 {t(lang, 'status.confirming')}",
        "confirmed": f"✅ {t(lang, 'status.confirmed')}",
        "sending": f"📤 {t(lang, 'status.sending')}",
        "partially_paid": f"⚠️ {t(lang, 'status.partially_paid')}",
        "finished": f"✅ {t(lang, 'status.finished')}",
        "failed": f"❌ {t(lang, 'status.failed')}",
        "refunded": f"↩️ {t(lang, 'status.refunded')}",
        "expired": f"⌛ {t(lang, 'status.expired')}",
    }.get(status, f"Status: {status}")
    await query.answer(f"{pretty}\n{t(lang, 'deposit.received')}: {actually_paid}", show_alert=True)
