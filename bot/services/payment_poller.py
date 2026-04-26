"""Background poller that watches pending NowPayments invoices and credits balances."""
from __future__ import annotations

import asyncio
import logging
import time

from telegram import Bot

from .. import db
from ..utils import fmt_money
from .nowpayments import NowPaymentsError, get_payment_status

log = logging.getLogger("teleshift.poller")

POLL_INTERVAL = 30           # seconds between status checks
MAX_LIFETIME = 60 * 60 * 6   # stop polling a payment after 6 hours

CREDIT_STATUSES = {"finished", "confirmed", "sending", "partially_paid"}
DEAD_STATUSES = {"failed", "expired", "refunded"}


async def _credit_if_paid(bot: Bot, payment_row) -> None:
    payment_id = payment_row["payment_id"]
    user_id = int(payment_row["user_id"])
    amount_usd = float(payment_row["amount_usd"])
    try:
        info = await get_payment_status(payment_id)
    except NowPaymentsError as e:
        log.warning("Status check failed for %s: %s", payment_id, e)
        return

    status = str(info.get("payment_status", "")).lower()
    if status and status != payment_row["status"]:
        await db.run(db.update_payment_status, payment_id, status)

    if status in CREDIT_STATUSES:
        # Use actually paid amount if available; fall back to invoice amount.
        actually_paid_usd = info.get("actually_paid_at_fiat") or info.get("price_amount") or amount_usd
        try:
            credit_amount = float(actually_paid_usd)
        except (TypeError, ValueError):
            credit_amount = amount_usd

        first_credit = await db.run(db.mark_payment_credited, payment_id)
        if not first_credit:
            return  # already credited by a previous run

        new_balance = await db.run(db.add_balance, user_id, credit_amount)
        log.info("Credited %.2f USD to user %s for payment %s", credit_amount, user_id, payment_id)
        try:
            await bot.send_message(
                chat_id=user_id,
                text=(
                    f"✅ *Payment received!*\n\n"
                    f"Credited: *{fmt_money(credit_amount)}*\n"
                    f"New balance: *{fmt_money(new_balance)}*\n\n"
                    f"Order ID: `{payment_id}`"
                ),
                parse_mode="Markdown",
            )
        except Exception as e:
            log.warning("Failed to notify user %s: %s", user_id, e)


async def _poll_once(bot: Bot) -> None:
    pending = await db.run(db.get_pending_payments)
    now = int(time.time())
    for row in pending:
        if now - int(row["created_at"]) > MAX_LIFETIME:
            await db.run(db.update_payment_status, row["payment_id"], "expired")
            continue
        await _credit_if_paid(bot, row)


async def run_poller(bot: Bot) -> None:
    log.info("Payment poller started (interval=%ss)", POLL_INTERVAL)
    while True:
        try:
            await _poll_once(bot)
        except Exception as e:
            log.exception("Payment poller iteration failed: %s", e)
        await asyncio.sleep(POLL_INTERVAL)
