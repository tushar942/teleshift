"""TeleShift — premium numbers marketplace bot."""
from __future__ import annotations

import logging

from telegram.ext import (
    Application,
    CallbackQueryHandler,
    CommandHandler,
)

from . import db
from .config import settings
from .handlers import admin as admin_h
from .handlers import balance as balance_h
from .handlers import buy as buy_h
from .handlers import cart as cart_h
from .handlers import deposit as deposit_h
from .handlers import menu as menu_h
from .handlers import orders as orders_h
from .services.payment_poller import run_poller


logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s | %(levelname)s | %(name)s | %(message)s",
)
log = logging.getLogger("teleshift")


def build_app() -> Application:
    app = Application.builder().token(settings.bot_token).post_init(_on_startup).build()

    # Commands
    app.add_handler(CommandHandler("start", menu_h.start))
    app.add_handler(CommandHandler("menu", menu_h.show_menu))
    app.add_handler(CommandHandler("credit", balance_h.credit_command))
    app.add_handler(CommandHandler("stats", admin_h.stats_command))
    app.add_handler(admin_h.add_conversation())
    app.add_handler(admin_h.bulkadd_conversation())
    app.add_handler(admin_h.broadcast_conversation())
    app.add_handler(deposit_h.custom_amount_conversation())

    # Inline button callbacks
    app.add_handler(CallbackQueryHandler(menu_h.show_menu, pattern=r"^menu$"))
    app.add_handler(CallbackQueryHandler(menu_h.noop, pattern=r"^noop$"))
    app.add_handler(CallbackQueryHandler(menu_h.show_language_picker, pattern=r"^lang_pick$"))
    app.add_handler(CallbackQueryHandler(menu_h.set_language, pattern=r"^lang_set:(en|ru|zh)$"))

    app.add_handler(CallbackQueryHandler(buy_h.show_buy, pattern=r"^buy:\d+$"))
    app.add_handler(CallbackQueryHandler(buy_h.view_number, pattern=r"^view:\d+:\d+$"))
    app.add_handler(CallbackQueryHandler(buy_h.add_to_cart, pattern=r"^cart_add:\d+:\d+$"))
    app.add_handler(CallbackQueryHandler(buy_h.buy_now, pattern=r"^buy_now:\d+:\d+$"))
    app.add_handler(CallbackQueryHandler(buy_h.show_vouches, pattern=r"^vouches$"))

    app.add_handler(CallbackQueryHandler(cart_h.show_cart, pattern=r"^cart$"))
    app.add_handler(CallbackQueryHandler(cart_h.remove_from_cart, pattern=r"^cart_remove:\d+$"))
    app.add_handler(CallbackQueryHandler(cart_h.checkout, pattern=r"^checkout$"))

    app.add_handler(CallbackQueryHandler(orders_h.show_orders, pattern=r"^orders$"))
    app.add_handler(CallbackQueryHandler(orders_h.get_otp, pattern=r"^otp:\d+$"))

    app.add_handler(CallbackQueryHandler(balance_h.show_balance, pattern=r"^balance$"))
    app.add_handler(CallbackQueryHandler(deposit_h.show_deposit, pattern=r"^deposit$"))
    app.add_handler(CallbackQueryHandler(deposit_h.choose_currency, pattern=r"^dep_amt:\d+$"))
    app.add_handler(CallbackQueryHandler(deposit_h.create_invoice, pattern=r"^dep_cur:\d+:[a-z0-9]+$"))
    app.add_handler(CallbackQueryHandler(deposit_h.check_status, pattern=r"^dep_chk:.+$"))

    return app


async def _on_startup(app: Application) -> None:
    if settings.nowpayments_api_key:
        import asyncio
        asyncio.create_task(run_poller(app.bot))
        log.info("Crypto payment poller scheduled.")
    else:
        log.warning("NOWPAYMENTS_API_KEY not set — crypto deposits disabled.")


def main() -> None:
    db.init_db()
    log.info("TeleShift starting (admin_id=%s)", settings.admin_user_id)
    app = build_app()
    app.run_polling(drop_pending_updates=True)


if __name__ == "__main__":
    main()
