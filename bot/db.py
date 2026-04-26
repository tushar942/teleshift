"""SQLite data layer for TeleShift.

All access goes through a single shared connection guarded by an asyncio lock so
the bot stays consistent under concurrent updates (preventing double-selling).
"""
from __future__ import annotations

import asyncio
import os
import sqlite3
import time
from contextlib import contextmanager
from typing import Iterable, Iterator

from .config import settings

_lock = asyncio.Lock()
_conn: sqlite3.Connection | None = None


def _connect() -> sqlite3.Connection:
    os.makedirs(os.path.dirname(settings.db_path) or ".", exist_ok=True)
    conn = sqlite3.connect(settings.db_path, check_same_thread=False, isolation_level=None)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA journal_mode=WAL")
    conn.execute("PRAGMA foreign_keys=ON")
    return conn


def init_db() -> None:
    global _conn
    _conn = _connect()
    with _conn:
        _conn.executescript(
            """
            CREATE TABLE IF NOT EXISTS users (
                user_id    INTEGER PRIMARY KEY,
                username   TEXT,
                balance    REAL NOT NULL DEFAULT 0,
                lang       TEXT NOT NULL DEFAULT 'en',
                created_at INTEGER NOT NULL
            );

            CREATE TABLE IF NOT EXISTS numbers (
                id         INTEGER PRIMARY KEY AUTOINCREMENT,
                country    TEXT NOT NULL,
                service    TEXT NOT NULL DEFAULT 'Telegram',
                number     TEXT NOT NULL UNIQUE,
                api_link   TEXT NOT NULL,
                price      REAL NOT NULL,
                status     TEXT NOT NULL DEFAULT 'available',  -- available | reserved | sold
                created_at INTEGER NOT NULL
            );
            CREATE INDEX IF NOT EXISTS idx_numbers_status ON numbers(status);

            CREATE TABLE IF NOT EXISTS cart_items (
                id         INTEGER PRIMARY KEY AUTOINCREMENT,
                user_id    INTEGER NOT NULL,
                number_id  INTEGER NOT NULL UNIQUE,
                added_at   INTEGER NOT NULL,
                FOREIGN KEY (number_id) REFERENCES numbers(id) ON DELETE CASCADE
            );
            CREATE INDEX IF NOT EXISTS idx_cart_user ON cart_items(user_id);

            CREATE TABLE IF NOT EXISTS orders (
                id         INTEGER PRIMARY KEY AUTOINCREMENT,
                user_id    INTEGER NOT NULL,
                number_id  INTEGER NOT NULL,
                price      REAL NOT NULL,
                created_at INTEGER NOT NULL,
                FOREIGN KEY (number_id) REFERENCES numbers(id)
            );
            CREATE INDEX IF NOT EXISTS idx_orders_user ON orders(user_id);

            CREATE TABLE IF NOT EXISTS payments (
                id            INTEGER PRIMARY KEY AUTOINCREMENT,
                user_id       INTEGER NOT NULL,
                payment_id    TEXT NOT NULL UNIQUE,
                amount_usd    REAL NOT NULL,
                pay_currency  TEXT NOT NULL,
                pay_amount    REAL NOT NULL,
                pay_address   TEXT NOT NULL,
                status        TEXT NOT NULL DEFAULT 'waiting',
                credited      INTEGER NOT NULL DEFAULT 0,
                created_at    INTEGER NOT NULL,
                updated_at    INTEGER NOT NULL
            );
            CREATE INDEX IF NOT EXISTS idx_payments_user ON payments(user_id);
            CREATE INDEX IF NOT EXISTS idx_payments_status ON payments(status);
            """
        )
        # Migration: add `lang` column to existing users table if missing.
        cols = {row["name"] for row in _conn.execute("PRAGMA table_info(users)").fetchall()}
        if "lang" not in cols:
            _conn.execute("ALTER TABLE users ADD COLUMN lang TEXT NOT NULL DEFAULT 'en'")


@contextmanager
def _cursor() -> Iterator[sqlite3.Cursor]:
    assert _conn is not None, "init_db() not called"
    cur = _conn.cursor()
    try:
        yield cur
    finally:
        cur.close()


# ---------- users ----------

def upsert_user(user_id: int, username: str | None, lang: str | None = None) -> None:
    """Insert a user if missing. If ``lang`` is given, set it for new users only."""
    with _cursor() as c:
        c.execute(
            "INSERT INTO users(user_id, username, lang, created_at) VALUES (?, ?, ?, ?) "
            "ON CONFLICT(user_id) DO UPDATE SET username=excluded.username",
            (user_id, username or "", lang or "en", int(time.time())),
        )


def get_user(user_id: int) -> sqlite3.Row | None:
    with _cursor() as c:
        c.execute("SELECT * FROM users WHERE user_id=?", (user_id,))
        return c.fetchone()


def get_user_lang(user_id: int) -> str:
    with _cursor() as c:
        c.execute("SELECT lang FROM users WHERE user_id=?", (user_id,))
        row = c.fetchone()
        if row and row["lang"] in ("en", "ru", "zh"):
            return row["lang"]
        return "en"


def set_user_lang(user_id: int, lang: str) -> None:
    if lang not in ("en", "ru", "zh"):
        lang = "en"
    with _cursor() as c:
        c.execute("UPDATE users SET lang=? WHERE user_id=?", (lang, user_id))


def add_balance(user_id: int, amount: float) -> float:
    with _cursor() as c:
        c.execute("UPDATE users SET balance = balance + ? WHERE user_id=?", (amount, user_id))
        c.execute("SELECT balance FROM users WHERE user_id=?", (user_id,))
        row = c.fetchone()
        return float(row["balance"]) if row else 0.0


# ---------- numbers ----------

def add_number(country: str, service: str, number: str, api_link: str, price: float) -> int:
    with _cursor() as c:
        c.execute(
            "INSERT INTO numbers(country, service, number, api_link, price, created_at) "
            "VALUES (?, ?, ?, ?, ?, ?)",
            (country, service, number, api_link, price, int(time.time())),
        )
        return int(c.lastrowid)


def list_available_numbers(limit: int, offset: int) -> list[sqlite3.Row]:
    with _cursor() as c:
        c.execute(
            "SELECT * FROM numbers WHERE status='available' "
            "ORDER BY created_at ASC LIMIT ? OFFSET ?",
            (limit, offset),
        )
        return c.fetchall()


def count_available_numbers() -> int:
    with _cursor() as c:
        c.execute("SELECT COUNT(*) AS n FROM numbers WHERE status='available'")
        return int(c.fetchone()["n"])


def get_number(number_id: int) -> sqlite3.Row | None:
    with _cursor() as c:
        c.execute("SELECT * FROM numbers WHERE id=?", (number_id,))
        return c.fetchone()


def reserve_numbers_atomic(number_ids: Iterable[int]) -> list[int]:
    """Atomically mark numbers as reserved if they are still available.

    Returns the IDs that could not be reserved (already sold/reserved/missing).
    """
    failed: list[int] = []
    assert _conn is not None
    with _conn:  # transaction
        for nid in number_ids:
            cur = _conn.execute(
                "UPDATE numbers SET status='reserved' WHERE id=? AND status='available'",
                (nid,),
            )
            if cur.rowcount == 0:
                failed.append(int(nid))
    return failed


def mark_sold(number_id: int) -> None:
    with _cursor() as c:
        c.execute("UPDATE numbers SET status='sold' WHERE id=?", (number_id,))


def release_reservation(number_id: int) -> None:
    with _cursor() as c:
        c.execute(
            "UPDATE numbers SET status='available' WHERE id=? AND status='reserved'",
            (number_id,),
        )


# ---------- cart ----------

def add_to_cart(user_id: int, number_id: int) -> str:
    """Returns 'ok', 'exists', or 'unavailable'."""
    num = get_number(number_id)
    if not num or num["status"] != "available":
        return "unavailable"
    try:
        with _cursor() as c:
            c.execute(
                "INSERT INTO cart_items(user_id, number_id, added_at) VALUES (?, ?, ?)",
                (user_id, number_id, int(time.time())),
            )
        return "ok"
    except sqlite3.IntegrityError:
        return "exists"


def remove_from_cart(user_id: int, number_id: int) -> bool:
    with _cursor() as c:
        c.execute(
            "DELETE FROM cart_items WHERE user_id=? AND number_id=?",
            (user_id, number_id),
        )
        return c.rowcount > 0


def get_cart(user_id: int) -> list[sqlite3.Row]:
    with _cursor() as c:
        c.execute(
            "SELECT n.* FROM cart_items ci "
            "JOIN numbers n ON n.id = ci.number_id "
            "WHERE ci.user_id=? ORDER BY ci.added_at ASC",
            (user_id,),
        )
        return c.fetchall()


def clear_cart_items(user_id: int, number_ids: Iterable[int]) -> None:
    ids = list(number_ids)
    if not ids:
        return
    placeholders = ",".join("?" for _ in ids)
    with _cursor() as c:
        c.execute(
            f"DELETE FROM cart_items WHERE user_id=? AND number_id IN ({placeholders})",
            (user_id, *ids),
        )


# ---------- orders ----------

def create_order(user_id: int, number_id: int, price: float) -> int:
    with _cursor() as c:
        c.execute(
            "INSERT INTO orders(user_id, number_id, price, created_at) VALUES (?, ?, ?, ?)",
            (user_id, number_id, price, int(time.time())),
        )
        return int(c.lastrowid)


def count_user_orders(user_id: int) -> int:
    with _cursor() as c:
        c.execute("SELECT COUNT(*) AS n FROM orders WHERE user_id=?", (user_id,))
        return int(c.fetchone()["n"])


def get_user_orders(user_id: int, limit: int = 50) -> list[sqlite3.Row]:
    with _cursor() as c:
        c.execute(
            "SELECT o.id AS order_id, o.price, o.created_at, "
            "       n.id AS number_id, n.country, n.service, n.number, n.api_link "
            "FROM orders o JOIN numbers n ON n.id = o.number_id "
            "WHERE o.user_id=? ORDER BY o.created_at DESC LIMIT ?",
            (user_id, limit),
        )
        return c.fetchall()


def get_order_for_user(order_id: int, user_id: int) -> sqlite3.Row | None:
    with _cursor() as c:
        c.execute(
            "SELECT o.id AS order_id, o.price, o.created_at, "
            "       n.id AS number_id, n.country, n.service, n.number, n.api_link "
            "FROM orders o JOIN numbers n ON n.id = o.number_id "
            "WHERE o.id=? AND o.user_id=?",
            (order_id, user_id),
        )
        return c.fetchone()


# ---------- payments ----------

def create_payment(
    user_id: int,
    payment_id: str,
    amount_usd: float,
    pay_currency: str,
    pay_amount: float,
    pay_address: str,
) -> int:
    now = int(time.time())
    with _cursor() as c:
        c.execute(
            "INSERT INTO payments(user_id, payment_id, amount_usd, pay_currency, "
            "pay_amount, pay_address, status, credited, created_at, updated_at) "
            "VALUES (?, ?, ?, ?, ?, ?, 'waiting', 0, ?, ?)",
            (user_id, payment_id, amount_usd, pay_currency, pay_amount, pay_address, now, now),
        )
        return int(c.lastrowid)


def get_payment(payment_id: str) -> sqlite3.Row | None:
    with _cursor() as c:
        c.execute("SELECT * FROM payments WHERE payment_id=?", (payment_id,))
        return c.fetchone()


def update_payment_status(payment_id: str, status: str) -> None:
    with _cursor() as c:
        c.execute(
            "UPDATE payments SET status=?, updated_at=? WHERE payment_id=?",
            (status, int(time.time()), payment_id),
        )


def mark_payment_credited(payment_id: str) -> bool:
    """Atomically mark a payment as credited. Returns True only on the first call."""
    assert _conn is not None
    with _conn:
        cur = _conn.execute(
            "UPDATE payments SET credited=1, updated_at=? "
            "WHERE payment_id=? AND credited=0",
            (int(time.time()), payment_id),
        )
        return cur.rowcount > 0


def get_pending_payments() -> list[sqlite3.Row]:
    with _cursor() as c:
        c.execute(
            "SELECT * FROM payments WHERE credited=0 "
            "AND status NOT IN ('failed','expired','refunded') "
            "ORDER BY created_at ASC"
        )
        return c.fetchall()


# ---------- stats ----------

def all_user_ids() -> list[int]:
    with _cursor() as c:
        c.execute("SELECT user_id FROM users ORDER BY user_id ASC")
        return [int(r["user_id"]) for r in c.fetchall()]


def stats_overview() -> dict:
    """Aggregate marketplace stats for the admin dashboard."""
    now = int(time.time())
    day_ago = now - 86400
    week_ago = now - 7 * 86400
    with _cursor() as c:
        c.execute("SELECT COUNT(*) AS n FROM users")
        total_users = int(c.fetchone()["n"])

        c.execute("SELECT COALESCE(SUM(price),0) AS rev, COUNT(*) AS n FROM orders")
        row = c.fetchone()
        all_revenue = float(row["rev"])
        all_sold = int(row["n"])

        c.execute(
            "SELECT COALESCE(SUM(price),0) AS rev, COUNT(*) AS n FROM orders WHERE created_at>=?",
            (day_ago,),
        )
        row = c.fetchone()
        day_revenue = float(row["rev"])
        day_sold = int(row["n"])

        c.execute(
            "SELECT COALESCE(SUM(price),0) AS rev, COUNT(*) AS n FROM orders WHERE created_at>=?",
            (week_ago,),
        )
        row = c.fetchone()
        week_revenue = float(row["rev"])
        week_sold = int(row["n"])

        c.execute("SELECT COUNT(*) AS n FROM numbers WHERE status='available'")
        available = int(c.fetchone()["n"])
        c.execute("SELECT COUNT(*) AS n FROM numbers WHERE status='reserved'")
        reserved = int(c.fetchone()["n"])

        c.execute(
            "SELECT n.country AS country, COUNT(*) AS n, COALESCE(SUM(o.price),0) AS rev "
            "FROM orders o JOIN numbers n ON n.id=o.number_id "
            "GROUP BY n.country ORDER BY n DESC LIMIT 5"
        )
        top_countries = [dict(r) for r in c.fetchall()]

        c.execute(
            "SELECT COUNT(*) AS n, COALESCE(SUM(amount_usd),0) AS amt "
            "FROM payments WHERE credited=0 AND status NOT IN ('failed','expired','refunded')"
        )
        row = c.fetchone()
        pending_pay_count = int(row["n"])
        pending_pay_amount = float(row["amt"])

        c.execute(
            "SELECT COALESCE(SUM(amount_usd),0) AS amt FROM payments WHERE credited=1"
        )
        deposits_total = float(c.fetchone()["amt"])

        c.execute("SELECT COALESCE(SUM(balance),0) AS bal FROM users")
        wallet_total = float(c.fetchone()["bal"])

    return {
        "total_users": total_users,
        "all_revenue": all_revenue,
        "all_sold": all_sold,
        "day_revenue": day_revenue,
        "day_sold": day_sold,
        "week_revenue": week_revenue,
        "week_sold": week_sold,
        "available": available,
        "reserved": reserved,
        "top_countries": top_countries,
        "pending_pay_count": pending_pay_count,
        "pending_pay_amount": pending_pay_amount,
        "deposits_total": deposits_total,
        "wallet_total": wallet_total,
    }


# ---------- async wrapper ----------

async def run(fn, *args, **kwargs):
    """Run a sync DB function under the global lock to serialize writes."""
    async with _lock:
        return await asyncio.to_thread(fn, *args, **kwargs)
