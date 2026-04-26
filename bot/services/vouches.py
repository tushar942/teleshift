"""Resolve a public/clickable link for the vouches channel."""
from __future__ import annotations

import logging
from typing import Optional

from telegram import Bot

log = logging.getLogger("teleshift")

_cached_link: Optional[str] = None


async def get_vouches_link(bot: Bot, channel_id: str) -> Optional[str]:
    """Return a t.me URL for the vouches channel, or None if unavailable.

    Tries (in order):
      1. cached result
      2. public username -> https://t.me/<username>
      3. exported private invite link (requires bot to be channel admin)
    """
    global _cached_link
    if _cached_link:
        return _cached_link

    try:
        chat = await bot.get_chat(channel_id)
    except Exception as exc:  # noqa: BLE001
        log.warning("Could not resolve vouches channel %s: %s", channel_id, exc)
        return None

    if getattr(chat, "username", None):
        _cached_link = f"https://t.me/{chat.username}"
        return _cached_link

    try:
        invite = await bot.export_chat_invite_link(channel_id)
        _cached_link = invite
        return invite
    except Exception as exc:  # noqa: BLE001
        log.warning("Could not export invite link for %s: %s", channel_id, exc)
        return None
