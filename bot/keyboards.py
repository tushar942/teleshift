from __future__ import annotations

from telegram import InlineKeyboardButton, InlineKeyboardMarkup

from .i18n import LANGUAGES, t


VOUCHES_URL = "https://t.me/TeleShiftUpdates"


def main_menu(vouches_url: str | None = None, lang: str = "en") -> InlineKeyboardMarkup:
    vouches_button = InlineKeyboardButton(t(lang, "btn.vouches"), url=VOUCHES_URL)
    return InlineKeyboardMarkup(
        [
            [InlineKeyboardButton(t(lang, "btn.buy"), callback_data="buy:0"), vouches_button],
            [InlineKeyboardButton(t(lang, "btn.cart"), callback_data="cart"),
             InlineKeyboardButton(t(lang, "btn.orders"), callback_data="orders")],
            [InlineKeyboardButton(t(lang, "btn.balance"), callback_data="balance"),
             InlineKeyboardButton(t(lang, "btn.deposit"), callback_data="deposit")],
            [InlineKeyboardButton(t(lang, "btn.language"), callback_data="lang_pick")],
        ]
    )


def back_to_menu(lang: str = "en") -> InlineKeyboardMarkup:
    return InlineKeyboardMarkup([[InlineKeyboardButton(t(lang, "btn.main_menu"), callback_data="menu")]])


def number_actions(number_id: int, page: int, lang: str = "en") -> InlineKeyboardMarkup:
    return InlineKeyboardMarkup(
        [
            [
                InlineKeyboardButton(t(lang, "btn.add_to_cart"), callback_data=f"cart_add:{number_id}:{page}"),
                InlineKeyboardButton(t(lang, "btn.buy_now"), callback_data=f"buy_now:{number_id}:{page}"),
            ],
            [InlineKeyboardButton(t(lang, "btn.back"), callback_data=f"buy:{page}")],
        ]
    )


def buy_pagination(page: int, total_pages: int, lang: str = "en") -> list[list[InlineKeyboardButton]]:
    rows: list[list[InlineKeyboardButton]] = []
    if total_pages > 1:
        nav: list[InlineKeyboardButton] = []
        if page > 0:
            nav.append(InlineKeyboardButton(t(lang, "btn.previous"), callback_data=f"buy:{page - 1}"))
        nav.append(InlineKeyboardButton(f"{t(lang, 'btn.page')} {page + 1}/{total_pages}", callback_data="noop"))
        if page < total_pages - 1:
            nav.append(InlineKeyboardButton(t(lang, "btn.next"), callback_data=f"buy:{page + 1}"))
        rows.append(nav)
    rows.append([InlineKeyboardButton(t(lang, "btn.main_menu"), callback_data="menu")])
    return rows


def cart_keyboard(items: list, lang: str = "en") -> InlineKeyboardMarkup:
    rows: list[list[InlineKeyboardButton]] = []
    for n in items:
        rows.append([
            InlineKeyboardButton(
                f"{t(lang, 'btn.remove')} #{n['id']}",
                callback_data=f"cart_remove:{n['id']}",
            )
        ])
    if items:
        rows.append([InlineKeyboardButton(t(lang, "btn.checkout"), callback_data="checkout")])
    rows.append([InlineKeyboardButton(t(lang, "btn.continue_shopping"), callback_data="buy:0"),
                 InlineKeyboardButton(t(lang, "btn.main_menu"), callback_data="menu")])
    return InlineKeyboardMarkup(rows)


def orders_keyboard(orders: list, lang: str = "en") -> InlineKeyboardMarkup:
    rows: list[list[InlineKeyboardButton]] = []
    for o in orders:
        rows.append([
            InlineKeyboardButton(
                f"{t(lang, 'btn.get_otp')} #{o['order_id']}",
                callback_data=f"otp:{o['order_id']}",
            )
        ])
    rows.append([InlineKeyboardButton(t(lang, "btn.main_menu"), callback_data="menu")])
    return InlineKeyboardMarkup(rows)


def deposit_keyboard(lang: str = "en") -> InlineKeyboardMarkup:
    return InlineKeyboardMarkup([
        [InlineKeyboardButton(t(lang, "btn.main_menu"), callback_data="menu")]
    ])


def language_keyboard(lang: str = "en") -> InlineKeyboardMarkup:
    rows: list[list[InlineKeyboardButton]] = []
    for code, name in LANGUAGES.items():
        marker = "✓ " if code == lang else ""
        rows.append([InlineKeyboardButton(f"{marker}{name}", callback_data=f"lang_set:{code}")])
    rows.append([InlineKeyboardButton(t(lang, "btn.main_menu"), callback_data="menu")])
    return InlineKeyboardMarkup(rows)
