"""Fetch OTPs from a number's API link."""
from __future__ import annotations

import asyncio
import re

import aiohttp

OTP_REGEX = re.compile(r"\b(\d{4,8})\b")


async def fetch_otp(api_link: str, timeout: float = 15.0) -> str | None:
    """Call the supplied API link and try to extract an OTP code.

    Strategy:
      1. GET the URL.
      2. If JSON, look for common keys (otp, code, sms, message, text).
      3. Otherwise scan the response body with a numeric regex.
    """
    try:
        async with aiohttp.ClientSession(timeout=aiohttp.ClientTimeout(total=timeout)) as session:
            async with session.get(api_link) as resp:
                if resp.status >= 400:
                    return None
                ctype = (resp.headers.get("content-type") or "").lower()
                if "application/json" in ctype:
                    try:
                        data = await resp.json(content_type=None)
                        return _extract_from_json(data)
                    except Exception:
                        text = await resp.text()
                        return _extract_from_text(text)
                text = await resp.text()
                return _extract_from_text(text)
    except (aiohttp.ClientError, asyncio.TimeoutError):
        return None


def _extract_from_json(data) -> str | None:
    if isinstance(data, dict):
        for key in ("otp", "code", "sms", "message", "text", "msg", "Sms"):
            if key in data and data[key] is not None:
                found = _extract_from_text(str(data[key]))
                if found:
                    return found
        # Some APIs nest the SMS under "data" / "result".
        for nested in ("data", "result", "payload"):
            if nested in data:
                found = _extract_from_json(data[nested])
                if found:
                    return found
    elif isinstance(data, list):
        for item in data:
            found = _extract_from_json(item)
            if found:
                return found
    elif data is not None:
        return _extract_from_text(str(data))
    return None


def _extract_from_text(text: str) -> str | None:
    if not text:
        return None
    matches = OTP_REGEX.findall(text)
    if not matches:
        return None
    # Prefer 5-6 digit codes (most common), else the first match.
    for m in matches:
        if 5 <= len(m) <= 6:
            return m
    return matches[0]
