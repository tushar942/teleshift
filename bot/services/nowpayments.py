"""NowPayments API client for crypto deposits."""
from __future__ import annotations

import logging
from typing import Any

import aiohttp

from ..config import settings

log = logging.getLogger("teleshift.nowpayments")

API_BASE = "https://api.nowpayments.io/v1"

# Map of (label, NowPayments currency code, network description)
SUPPORTED_CURRENCIES: list[tuple[str, str]] = [
    ("Bitcoin (BTC)", "btc"),
    ("USDT (TRC20)", "usdttrc20"),
    ("USDT (ERC20)", "usdterc20"),
    ("Ethereum (ETH)", "eth"),
    ("Litecoin (LTC)", "ltc"),
    ("TRON (TRX)", "trx"),
    ("Dogecoin (DOGE)", "doge"),
    ("BNB (BSC)", "bnbbsc"),
]


class NowPaymentsError(Exception):
    pass


def _headers() -> dict[str, str]:
    if not settings.nowpayments_api_key:
        raise NowPaymentsError("NOWPAYMENTS_API_KEY is not configured.")
    return {
        "x-api-key": settings.nowpayments_api_key,
        "Content-Type": "application/json",
    }


async def create_payment(
    amount_usd: float,
    pay_currency: str,
    user_id: int,
) -> dict[str, Any]:
    """Create a NowPayments invoice and return the payment details."""
    payload = {
        "price_amount": round(amount_usd, 2),
        "price_currency": "usd",
        "pay_currency": pay_currency,
        "order_id": f"teleshift-{user_id}-{int(__import__('time').time())}",
        "order_description": f"TeleShift wallet top-up for user {user_id}",
    }
    async with aiohttp.ClientSession() as session:
        async with session.post(
            f"{API_BASE}/payment", json=payload, headers=_headers(), timeout=30
        ) as resp:
            data = await resp.json(content_type=None)
            if resp.status >= 400:
                msg = data.get("message") if isinstance(data, dict) else str(data)
                log.warning("NowPayments create_payment failed: %s %s", resp.status, msg)
                raise NowPaymentsError(msg or f"HTTP {resp.status}")
            return data


async def get_payment_status(payment_id: str) -> dict[str, Any]:
    async with aiohttp.ClientSession() as session:
        async with session.get(
            f"{API_BASE}/payment/{payment_id}", headers=_headers(), timeout=30
        ) as resp:
            data = await resp.json(content_type=None)
            if resp.status >= 400:
                msg = data.get("message") if isinstance(data, dict) else str(data)
                raise NowPaymentsError(msg or f"HTTP {resp.status}")
            return data


async def get_min_amount(pay_currency: str) -> float | None:
    """Return minimum payable amount for a currency (in pay_currency units)."""
    try:
        async with aiohttp.ClientSession() as session:
            async with session.get(
                f"{API_BASE}/min-amount",
                params={"currency_from": "usd", "currency_to": pay_currency},
                headers=_headers(),
                timeout=15,
            ) as resp:
                data = await resp.json(content_type=None)
                if resp.status >= 400:
                    return None
                return float(data.get("min_amount", 0)) or None
    except Exception:
        return None
