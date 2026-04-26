"""Shared formatting / masking helpers."""
from __future__ import annotations

import re

# Common country code -> flag emoji mapping. Falls back to a globe.
_COUNTRY_FLAGS = {
    "1": ("🇺🇸", "USA"),
    "44": ("🇬🇧", "UK"),
    "7": ("🇷🇺", "Russia"),
    "33": ("🇫🇷", "France"),
    "49": ("🇩🇪", "Germany"),
    "39": ("🇮🇹", "Italy"),
    "34": ("🇪🇸", "Spain"),
    "31": ("🇳🇱", "Netherlands"),
    "46": ("🇸🇪", "Sweden"),
    "47": ("🇳🇴", "Norway"),
    "45": ("🇩🇰", "Denmark"),
    "358": ("🇫🇮", "Finland"),
    "61": ("🇦🇺", "Australia"),
    "64": ("🇳🇿", "New Zealand"),
    "81": ("🇯🇵", "Japan"),
    "82": ("🇰🇷", "South Korea"),
    "86": ("🇨🇳", "China"),
    "91": ("🇮🇳", "India"),
    "62": ("🇮🇩", "Indonesia"),
    "60": ("🇲🇾", "Malaysia"),
    "65": ("🇸🇬", "Singapore"),
    "66": ("🇹🇭", "Thailand"),
    "84": ("🇻🇳", "Vietnam"),
    "63": ("🇵🇭", "Philippines"),
    "92": ("🇵🇰", "Pakistan"),
    "880": ("🇧🇩", "Bangladesh"),
    "971": ("🇦🇪", "UAE"),
    "966": ("🇸🇦", "Saudi Arabia"),
    "20": ("🇪🇬", "Egypt"),
    "27": ("🇿🇦", "South Africa"),
    "234": ("🇳🇬", "Nigeria"),
    "55": ("🇧🇷", "Brazil"),
    "52": ("🇲🇽", "Mexico"),
    "54": ("🇦🇷", "Argentina"),
    "56": ("🇨🇱", "Chile"),
    "57": ("🇨🇴", "Colombia"),
    "351": ("🇵🇹", "Portugal"),
    "30": ("🇬🇷", "Greece"),
    "48": ("🇵🇱", "Poland"),
    "380": ("🇺🇦", "Ukraine"),
    "90": ("🇹🇷", "Turkey"),
    "972": ("🇮🇱", "Israel"),
    "98": ("🇮🇷", "Iran"),
    "964": ("🇮🇶", "Iraq"),
    "962": ("🇯🇴", "Jordan"),
    "961": ("🇱🇧", "Lebanon"),
    "212": ("🇲🇦", "Morocco"),
    "213": ("🇩🇿", "Algeria"),
}


def normalize_number(raw: str) -> str:
    """Strip everything except digits and a leading '+'."""
    raw = raw.strip()
    digits = re.sub(r"\D", "", raw)
    return "+" + digits if digits else ""


def split_country_code(number: str) -> tuple[str, str]:
    """Return (country_code, rest_digits) for a number like '+19435551246'."""
    digits = re.sub(r"\D", "", number)
    for length in (3, 2, 1):
        if len(digits) > length and digits[:length] in _COUNTRY_FLAGS:
            return digits[:length], digits[length:]
    return digits[:1], digits[1:]


def country_meta(number: str) -> tuple[str, str]:
    """Return (flag_emoji, country_name) for a number."""
    code, _ = split_country_code(number)
    flag, name = _COUNTRY_FLAGS.get(code, ("🌍", f"+{code}"))
    return flag, name


def mask_number(number: str) -> str:
    """Mask only the last 4 digits of a phone number.

    Example: +19435551246 -> '+1 943 555 ****'
    """
    code, rest = split_country_code(number)
    if len(rest) <= 4:
        return f"+{code} {'*' * len(rest)}"
    visible = rest[:-4]
    # Group visible digits into 3-digit chunks for readability.
    chunks = [visible[i:i + 3] for i in range(0, len(visible), 3)]
    return f"+{code} {' '.join(chunks)} ****".strip()


def mask_user_id(user_id: int) -> str:
    """Mask a Telegram user ID, keeping the last 3 digits visible."""
    s = str(user_id)
    if len(s) <= 3:
        return "***"
    return "*" * (len(s) - 3) + s[-3:]


def fmt_money(amount: float) -> str:
    return f"${amount:,.2f}"
