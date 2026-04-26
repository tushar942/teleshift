import os
from dataclasses import dataclass


def _get_env(name: str, required: bool = True, default: str | None = None) -> str:
    value = os.environ.get(name, default)
    if required and not value:
        raise RuntimeError(f"Missing required environment variable: {name}")
    return value or ""


@dataclass(frozen=True)
class Settings:
    bot_token: str
    admin_user_id: int
    vouches_channel_id: str
    db_path: str
    page_size: int
    nowpayments_api_key: str
    nowpayments_ipn_secret: str


def load_settings() -> Settings:
    return Settings(
        bot_token=_get_env("TELEGRAM_BOT_TOKEN"),
        admin_user_id=int(_get_env("ADMIN_USER_ID")),
        vouches_channel_id=_get_env("VOUCHES_CHANNEL_ID"),
        db_path=os.environ.get("TELESHIFT_DB_PATH", "data/teleshift.db"),
        page_size=int(os.environ.get("TELESHIFT_PAGE_SIZE", "5")),
        nowpayments_api_key=_get_env("NOWPAYMENTS_API_KEY", required=False),
        nowpayments_ipn_secret=_get_env("NOWPAYMENTS_IPN_SECRET", required=False),
    )


settings = load_settings()
