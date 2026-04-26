"""Translations for TeleShift user-facing UI.

Languages: English (en), Russian (ru), Chinese (zh).
Use ``t(lang, key, **kw)`` to look up a translated string.
"""
from __future__ import annotations

LANGUAGES: dict[str, str] = {
    "en": "English",
    "ru": "Русский",
    "zh": "中文",
}

DEFAULT_LANG = "en"


def normalize_lang(code: str | None) -> str:
    """Map a Telegram language code to one of our supported languages."""
    if not code:
        return DEFAULT_LANG
    code = code.lower()
    if code.startswith("ru"):
        return "ru"
    if code.startswith("zh"):
        return "zh"
    return "en"


TRANSLATIONS: dict[str, dict[str, str]] = {
    "en": {
        # Main menu
        "menu.welcome": "Welcome to TeleShift!",
        "menu.body": "Get premium-quality Telegram numbers with long-lasting reliability.",
        "menu.balance": "Balance",
        "menu.orders": "Orders",
        "menu.trust": "Fast Delivery • Secure Payments • Trusted Service",
        "menu.choose": "Choose an option below:",

        # Buttons
        "btn.buy": "Buy",
        "btn.vouches": "Vouches",
        "btn.cart": "Cart",
        "btn.orders": "My Orders",
        "btn.balance": "Balance",
        "btn.deposit": "Deposit",
        "btn.language": "Language",
        "btn.main_menu": "Main Menu",
        "btn.back": "Back",
        "btn.previous": "Previous",
        "btn.next": "Next",
        "btn.add_to_cart": "Add to Cart",
        "btn.buy_now": "Buy Now",
        "btn.checkout": "Checkout",
        "btn.continue_shopping": "Continue Shopping",
        "btn.remove": "Remove",
        "btn.get_otp": "Get OTP — Order",
        "btn.custom_amount": "Custom Amount",
        "btn.check_status": "Check Status",
        "btn.page": "Page",

        # Buy
        "buy.no_stock": "No numbers available right now. Check back soon!",
        "buy.title": "Available Numbers",
        "buy.showing": "Showing {n} of {total} listings.",
        "buy.tap_listing": "Tap a listing below to buy or add to cart.",
        "buy.your_balance": "Your Balance",
        "buy.price": "Price",
        "buy.sold_out_msg": "This listing is no longer available.",
        "buy.added": "Added to cart",
        "buy.exists": "Already in your cart",
        "buy.unavailable": "This number is no longer available.",
        "buy.invalid": "Invalid action.",
        "buy.sold_out_alert": "Sold out.",
        "buy.just_sold": "Just sold to someone else.",
        "buy.insufficient": "Insufficient balance.",
        "buy.tap_deposit": "Tap *Deposit* to top up.",
        "buy.purchase_complete_title": "Purchase Complete",
        "buy.purchase_complete_alert": "Purchase complete",
        "buy.open_orders_hint": "Open *My Orders* to fetch your OTP when the SMS arrives.",

        # Cart
        "cart.empty": "Your cart is empty.",
        "cart.empty_hint": "Tap *Buy* to browse available numbers.",
        "cart.empty_alert": "Your cart is empty.",
        "cart.title": "Your Cart",
        "cart.total": "Total",
        "cart.removed": "Removed",
        "cart.not_in": "Not in cart.",
        "cart.checkout_complete": "Checkout Complete",
        "cart.total_charged": "Total Charged",
        "cart.some_sold_out": "Some items were sold out. Cart updated.",
        "cart.open_orders_hint": "Open *My Orders* to fetch OTPs when SMS arrive.",

        # Orders
        "orders.empty": "No orders yet.",
        "orders.empty_hint": "Tap *Buy* to grab your first number.",
        "orders.title": "Your Orders",
        "orders.fetching": "Fetching OTP…",
        "orders.your_otp": "Your OTP",
        "orders.no_otp": "No OTP yet for order #{order}.",
        "orders.try_again": "Try again in a few seconds — SMS can take a moment to arrive.",
        "orders.invalid": "Invalid order.",
        "orders.not_found": "Order not found.",

        # Balance
        "balance.title": "Your Wallet",
        "balance.balance": "Balance",
        "balance.lifetime": "Lifetime orders",

        # Deposit
        "deposit.title": "Deposit",
        "deposit.choose_amount": "Choose how much you'd like to add to your wallet (USD).\nPayment is processed automatically in crypto.",
        "deposit.amount": "Amount",
        "deposit.choose_currency": "Choose the cryptocurrency you'd like to pay with:",
        "deposit.invoice_title": "Invoice Created",
        "deposit.pay_exactly": "Pay exactly",
        "deposit.to_address": "To this address:",
        "deposit.auto_credit": "Your wallet will be credited automatically once the network confirms the payment.",
        "deposit.invoice_id": "Invoice ID",
        "deposit.could_not_create": "Could not create invoice.",
        "deposit.try_different": "Try a different amount or currency.",
        "deposit.invalid_request": "Invalid request.",
        "deposit.incomplete_response": "Invoice response was incomplete. Please try again.",
        "deposit.creating": "Creating invoice…",
        "deposit.checking": "Checking…",
        "deposit.received": "Received",
        "deposit.custom_title": "Custom Deposit",
        "deposit.custom_prompt": "Type the USD amount you want to deposit (min ${min}, max ${max}).\n\nExample: `42.50`\n\nSend /cancel to abort.",
        "deposit.not_a_number": "That doesn't look like a number. Try something like `42.50`.",
        "deposit.out_of_range": "Amount must be between ${min} and ${max}. Try again.",
        "deposit.cancelled": "Cancelled. Use the Deposit button anytime to start again.",

        # Status
        "status.waiting": "Waiting for payment",
        "status.confirming": "Confirming on blockchain",
        "status.confirmed": "Confirmed",
        "status.sending": "Sending funds",
        "status.partially_paid": "Partially paid",
        "status.finished": "Finished — wallet credited",
        "status.failed": "Failed",
        "status.refunded": "Refunded",
        "status.expired": "Expired",

        # Language
        "lang.title": "Choose your language:",
        "lang.set": "Language set to English.",

        # Credit notify
        "credit.notify": "Your balance was credited with *{amount}*.\nNew balance: *{balance}*",
    },

    "ru": {
        "menu.welcome": "Добро пожаловать в TeleShift!",
        "menu.body": "Получайте качественные Telegram-номера с долгой надёжностью.",
        "menu.balance": "Баланс",
        "menu.orders": "Заказы",
        "menu.trust": "Быстрая доставка • Безопасные платежи • Надёжный сервис",
        "menu.choose": "Выберите действие ниже:",

        "btn.buy": "Купить",
        "btn.vouches": "Отзывы",
        "btn.cart": "Корзина",
        "btn.orders": "Мои заказы",
        "btn.balance": "Баланс",
        "btn.deposit": "Пополнить",
        "btn.language": "Язык",
        "btn.main_menu": "Главное меню",
        "btn.back": "Назад",
        "btn.previous": "Назад",
        "btn.next": "Вперёд",
        "btn.add_to_cart": "В корзину",
        "btn.buy_now": "Купить сейчас",
        "btn.checkout": "Оформить заказ",
        "btn.continue_shopping": "Продолжить покупки",
        "btn.remove": "Удалить",
        "btn.get_otp": "Получить OTP — Заказ",
        "btn.custom_amount": "Своя сумма",
        "btn.check_status": "Проверить статус",
        "btn.page": "Стр.",

        "buy.no_stock": "Сейчас нет доступных номеров. Загляните позже!",
        "buy.title": "Доступные номера",
        "buy.showing": "Показано {n} из {total} объявлений.",
        "buy.tap_listing": "Нажмите на объявление, чтобы купить или добавить в корзину.",
        "buy.your_balance": "Ваш баланс",
        "buy.price": "Цена",
        "buy.sold_out_msg": "Это объявление больше недоступно.",
        "buy.added": "Добавлено в корзину",
        "buy.exists": "Уже в вашей корзине",
        "buy.unavailable": "Этот номер больше недоступен.",
        "buy.invalid": "Неверное действие.",
        "buy.sold_out_alert": "Продано.",
        "buy.just_sold": "Только что продано другому покупателю.",
        "buy.insufficient": "Недостаточно средств.",
        "buy.tap_deposit": "Нажмите *Пополнить*, чтобы пополнить баланс.",
        "buy.purchase_complete_title": "Покупка завершена",
        "buy.purchase_complete_alert": "Покупка завершена",
        "buy.open_orders_hint": "Откройте *Мои заказы*, чтобы получить OTP, когда придёт SMS.",

        "cart.empty": "Ваша корзина пуста.",
        "cart.empty_hint": "Нажмите *Купить*, чтобы посмотреть доступные номера.",
        "cart.empty_alert": "Ваша корзина пуста.",
        "cart.title": "Ваша корзина",
        "cart.total": "Итого",
        "cart.removed": "Удалено",
        "cart.not_in": "Нет в корзине.",
        "cart.checkout_complete": "Заказ оформлен",
        "cart.total_charged": "Списано всего",
        "cart.some_sold_out": "Некоторые товары распроданы. Корзина обновлена.",
        "cart.open_orders_hint": "Откройте *Мои заказы*, чтобы получить OTP, когда придёт SMS.",

        "orders.empty": "Заказов пока нет.",
        "orders.empty_hint": "Нажмите *Купить*, чтобы получить свой первый номер.",
        "orders.title": "Ваши заказы",
        "orders.fetching": "Получаем OTP…",
        "orders.your_otp": "Ваш OTP",
        "orders.no_otp": "OTP для заказа #{order} ещё не пришёл.",
        "orders.try_again": "Попробуйте через несколько секунд — SMS может прийти не сразу.",
        "orders.invalid": "Неверный заказ.",
        "orders.not_found": "Заказ не найден.",

        "balance.title": "Ваш кошелёк",
        "balance.balance": "Баланс",
        "balance.lifetime": "Всего заказов",

        "deposit.title": "Пополнение",
        "deposit.choose_amount": "Выберите, на сколько пополнить кошелёк (USD).\nОплата автоматически в крипто.",
        "deposit.amount": "Сумма",
        "deposit.choose_currency": "Выберите криптовалюту для оплаты:",
        "deposit.invoice_title": "Счёт создан",
        "deposit.pay_exactly": "Оплатите ровно",
        "deposit.to_address": "На этот адрес:",
        "deposit.auto_credit": "Кошелёк будет пополнен автоматически после подтверждения сети.",
        "deposit.invoice_id": "ID счёта",
        "deposit.could_not_create": "Не удалось создать счёт.",
        "deposit.try_different": "Попробуйте другую сумму или валюту.",
        "deposit.invalid_request": "Неверный запрос.",
        "deposit.incomplete_response": "Ответ счёта неполный. Попробуйте ещё раз.",
        "deposit.creating": "Создаём счёт…",
        "deposit.checking": "Проверяем…",
        "deposit.received": "Получено",
        "deposit.custom_title": "Своя сумма",
        "deposit.custom_prompt": "Введите сумму в USD для пополнения (мин ${min}, макс ${max}).\n\nПример: `42.50`\n\nОтправьте /cancel для отмены.",
        "deposit.not_a_number": "Это не похоже на число. Попробуйте, например, `42.50`.",
        "deposit.out_of_range": "Сумма должна быть от ${min} до ${max}. Попробуйте ещё раз.",
        "deposit.cancelled": "Отменено. Нажмите *Пополнить* в любое время, чтобы начать заново.",

        "status.waiting": "Ожидание оплаты",
        "status.confirming": "Подтверждение в сети",
        "status.confirmed": "Подтверждено",
        "status.sending": "Отправка средств",
        "status.partially_paid": "Оплачено частично",
        "status.finished": "Готово — кошелёк пополнен",
        "status.failed": "Не удалось",
        "status.refunded": "Возвращено",
        "status.expired": "Истёк срок",

        "lang.title": "Выберите язык:",
        "lang.set": "Язык установлен: Русский.",

        "credit.notify": "Ваш баланс пополнен на *{amount}*.\nНовый баланс: *{balance}*",
    },

    "zh": {
        "menu.welcome": "欢迎使用 TeleShift!",
        "menu.body": "获取高品质、长期稳定的 Telegram 号码。",
        "menu.balance": "余额",
        "menu.orders": "订单",
        "menu.trust": "快速交付 • 安全支付 • 值得信赖",
        "menu.choose": "请选择下方操作:",

        "btn.buy": "购买",
        "btn.vouches": "评价",
        "btn.cart": "购物车",
        "btn.orders": "我的订单",
        "btn.balance": "余额",
        "btn.deposit": "充值",
        "btn.language": "语言",
        "btn.main_menu": "主菜单",
        "btn.back": "返回",
        "btn.previous": "上一页",
        "btn.next": "下一页",
        "btn.add_to_cart": "加入购物车",
        "btn.buy_now": "立即购买",
        "btn.checkout": "结算",
        "btn.continue_shopping": "继续购物",
        "btn.remove": "移除",
        "btn.get_otp": "获取验证码 — 订单",
        "btn.custom_amount": "自定义金额",
        "btn.check_status": "查看状态",
        "btn.page": "第",

        "buy.no_stock": "目前暂无可用号码,请稍后再来!",
        "buy.title": "可用号码",
        "buy.showing": "显示 {n} / 共 {total} 条。",
        "buy.tap_listing": "点击下方号码可购买或加入购物车。",
        "buy.your_balance": "您的余额",
        "buy.price": "价格",
        "buy.sold_out_msg": "此号码已不可用。",
        "buy.added": "已加入购物车",
        "buy.exists": "已在购物车中",
        "buy.unavailable": "此号码已不可用。",
        "buy.invalid": "无效操作。",
        "buy.sold_out_alert": "已售出。",
        "buy.just_sold": "刚被其他用户购买。",
        "buy.insufficient": "余额不足。",
        "buy.tap_deposit": "点击 *充值* 来增加余额。",
        "buy.purchase_complete_title": "购买完成",
        "buy.purchase_complete_alert": "购买完成",
        "buy.open_orders_hint": "短信到达后,打开 *我的订单* 获取验证码。",

        "cart.empty": "您的购物车为空。",
        "cart.empty_hint": "点击 *购买* 浏览可用号码。",
        "cart.empty_alert": "您的购物车为空。",
        "cart.title": "您的购物车",
        "cart.total": "合计",
        "cart.removed": "已移除",
        "cart.not_in": "不在购物车中。",
        "cart.checkout_complete": "结算完成",
        "cart.total_charged": "总计扣款",
        "cart.some_sold_out": "部分商品已售完,购物车已更新。",
        "cart.open_orders_hint": "短信到达后,打开 *我的订单* 获取验证码。",

        "orders.empty": "暂无订单。",
        "orders.empty_hint": "点击 *购买* 获取您的第一个号码。",
        "orders.title": "您的订单",
        "orders.fetching": "正在获取验证码…",
        "orders.your_otp": "您的验证码",
        "orders.no_otp": "订单 #{order} 暂未收到验证码。",
        "orders.try_again": "请稍等几秒再试 — 短信可能稍有延迟。",
        "orders.invalid": "无效订单。",
        "orders.not_found": "找不到订单。",

        "balance.title": "您的钱包",
        "balance.balance": "余额",
        "balance.lifetime": "历史订单",

        "deposit.title": "充值",
        "deposit.choose_amount": "选择充值金额 (USD)。\n通过加密货币自动处理。",
        "deposit.amount": "金额",
        "deposit.choose_currency": "请选择支付的加密货币:",
        "deposit.invoice_title": "已创建账单",
        "deposit.pay_exactly": "请精确支付",
        "deposit.to_address": "到此地址:",
        "deposit.auto_credit": "网络确认后,余额将自动充值。",
        "deposit.invoice_id": "账单 ID",
        "deposit.could_not_create": "无法创建账单。",
        "deposit.try_different": "请尝试其他金额或币种。",
        "deposit.invalid_request": "无效请求。",
        "deposit.incomplete_response": "账单响应不完整,请重试。",
        "deposit.creating": "正在创建账单…",
        "deposit.checking": "查询中…",
        "deposit.received": "已收到",
        "deposit.custom_title": "自定义充值",
        "deposit.custom_prompt": "请输入充值金额 USD (最小 ${min},最大 ${max})。\n\n例如: `42.50`\n\n发送 /cancel 取消。",
        "deposit.not_a_number": "这不是一个有效数字。请尝试 `42.50` 这样的格式。",
        "deposit.out_of_range": "金额必须在 ${min} 到 ${max} 之间。请重试。",
        "deposit.cancelled": "已取消。随时点击 *充值* 重新开始。",

        "status.waiting": "等待付款",
        "status.confirming": "区块链确认中",
        "status.confirmed": "已确认",
        "status.sending": "正在发送资金",
        "status.partially_paid": "部分已付",
        "status.finished": "完成 — 余额已充值",
        "status.failed": "失败",
        "status.refunded": "已退款",
        "status.expired": "已过期",

        "lang.title": "请选择语言:",
        "lang.set": "语言已设置为中文。",

        "credit.notify": "您的余额已充值 *{amount}*。\n新余额: *{balance}*",
    },
}


def t(lang: str | None, key: str, **kw) -> str:
    """Translate ``key`` for ``lang``. Falls back to English, then to the key."""
    lang = lang if lang in TRANSLATIONS else DEFAULT_LANG
    table = TRANSLATIONS.get(lang, TRANSLATIONS[DEFAULT_LANG])
    text = table.get(key) or TRANSLATIONS[DEFAULT_LANG].get(key) or key
    if kw:
        try:
            return text.format(**kw)
        except (KeyError, IndexError):
            return text
    return text
