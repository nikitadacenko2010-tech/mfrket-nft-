import hashlib
import json
import re
from datetime import datetime, timezone
import aiosqlite
from config import DB_PATH

KNOWN_BG = {
    "black": "#1a1a1a", "white": "#f5f5f5", "red": "#e53935",
    "blue": "#1e88e5", "green": "#43a047", "purple": "#8e24aa",
    "gold": "#fbc02d", "silver": "#bdbdbd", "pink": "#ec407a",
    "orange": "#fb8c00", "yellow": "#fdd835", "gray": "#757575",
    "grey": "#757575", "brown": "#6d4c41", "cyan": "#00acc1",
    "dark": "#141414",
}


def bg_color(name: str | None) -> str:
    if not name:
        return "#2a2a2a"
    n = name.strip().lower()
    if n in KNOWN_BG:
        return KNOWN_BG[n]
    h = int(hashlib.md5(name.encode()).hexdigest(), 16) % 360
    return f"hsl({h}, 45%, 45%)"


def _now() -> str:
    return datetime.now(timezone.utc).isoformat(timespec="seconds")


def digits_only(s: str | None) -> str:
    return re.sub(r"\D", "", s or "")


def number_length_ok(num: str | None, length: str | None) -> bool:
    if not length or length == "any":
        return True
    n = len(digits_only(num))
    if length == "short":
        return n < 4
    if length == "long":
        return n >= 4
    return True


def number_digits_ok(num: str | None, spec: dict | None) -> bool:
    if not spec:
        return True
    d = digits_only(num)
    for digit, mode in spec.items():
        if mode == "must" and digit not in d:
            return False
        if mode == "mustnot" and digit in d:
            return False
    return True


def number_unique_ok(num: str | None, min_unique: int | None) -> bool:
    if not min_unique:
        return True
    return len(set(digits_only(num))) >= min_unique


def number_mirror_ok(num: str | None, mirror: bool | None) -> bool:
    if not mirror:
        return True
    d = digits_only(num)
    return len(d) >= 2 and d == d[::-1]


def username_length_ok(username: str | None, length: str | None) -> bool:
    if not length or length == "any":
        return True
    n = len(username or "")
    if length == "10+":
        return n >= 10
    try:
        return n == int(length)
    except ValueError:
        return True


def username_digits_ok(username: str | None, mode: str | None) -> bool:
    if not mode or mode == "any":
        return True
    has_digit = any(c.isdigit() for c in (username or ""))
    if mode == "only_with":
        return has_digit
    if mode == "only_without":
        return not has_digit
    return True


def username_underscore_ok(username: str | None, mode: str | None) -> bool:
    if not mode or mode == "any":
        return True
    has_underscore = "_" in (username or "")
    if mode == "only_with":
        return has_underscore
    if mode == "only_without":
        return not has_underscore
    return True


def slug_from_link(link: str | None) -> str | None:
    """Извлекает slug из ссылки t.me/nft/<slug> или fragment.com/gift/<slug>."""
    if not link:
        return None
    m = re.search(r"(?:t\.me/nft|fragment\.com/gift)/([A-Za-z0-9_-]+)", link.strip())
    return m.group(1) if m else None


async def _ensure_columns(db, table: str, columns: list[tuple[str, str]]) -> None:
    cur = await db.execute(f"PRAGMA table_info({table})")
    existing = {row[1] for row in await cur.fetchall()}
    for name, ddl in columns:
        if name not in existing:
            await db.execute(f"ALTER TABLE {table} ADD COLUMN {name} {ddl}")


async def init_db() -> None:
    async with aiosqlite.connect(DB_PATH) as db:
        await db.execute("""
            CREATE TABLE IF NOT EXISTS listings (
                id              INTEGER PRIMARY KEY AUTOINCREMENT,
                owner_id        INTEGER,
                owner_username  TEXT NOT NULL,
                title           TEXT NOT NULL,
                number          TEXT NOT NULL,
                nft_link        TEXT,
                preview_url     TEXT,
                animation_url   TEXT,
                kind            TEXT NOT NULL CHECK(kind IN ('sale','rent')),
                category        TEXT NOT NULL DEFAULT 'nft',
                price           REAL NOT NULL,
                rental_days     INTEGER,
                collection      TEXT,
                background      TEXT,
                symbol          TEXT,
                number_value    TEXT,
                status          TEXT NOT NULL DEFAULT 'active',
                created_at      TEXT NOT NULL,
                updated_at      TEXT NOT NULL
            )
        """)
        await db.execute("""
            CREATE TABLE IF NOT EXISTS settings (
                key   TEXT PRIMARY KEY,
                value TEXT
            )
        """)
        await db.execute("""
            CREATE TABLE IF NOT EXISTS orders (
                id              INTEGER PRIMARY KEY AUTOINCREMENT,
                listing_id      INTEGER NOT NULL,
                buyer_id        INTEGER NOT NULL,
                buyer_username  TEXT,
                buyer_name      TEXT,
                kind            TEXT NOT NULL,
                days            INTEGER,
                amount          REAL NOT NULL,
                title           TEXT,
                number          TEXT,
                preview_url     TEXT,
                category        TEXT,
                created_at      TEXT NOT NULL
            )
        """)
        await _ensure_columns(db, "listings", [
            ("category", "TEXT DEFAULT 'nft'"),
            ("symbol", "TEXT"),
            ("number_value", "TEXT"),
            ("updated_at", "TEXT"),
            ("nft_link", "TEXT"),
            ("preview_url", "TEXT"),
            ("animation_url", "TEXT"),
        ])
        await _ensure_columns(db, "orders", [
            ("preview_url", "TEXT"),
        ])
        await db.commit()


async def get_setting(key: str) -> str | None:
    async with aiosqlite.connect(DB_PATH) as db:
        cur = await db.execute("SELECT value FROM settings WHERE key = ?", (key,))
        row = await cur.fetchone()
        return row[0] if row else None


async def set_setting(key: str, value: str) -> None:
    async with aiosqlite.connect(DB_PATH) as db:
        await db.execute(
            "INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)",
            (key, value),
        )
        await db.commit()


async def add_listing(
    owner_id: int | None,
    owner_username: str,
    title: str,
    number: str,
    nft_link: str | None,
    preview_url: str | None,
    animation_url: str | None,
    kind: str,
    price: float,
    rental_days: int | None,
    category: str = "nft",
    collection: str | None = None,
    background: str | None = None,
    symbol: str | None = None,
    number_value: str | None = None,
) -> int:
    now = _now()
    async with aiosqlite.connect(DB_PATH) as db:
        cur = await db.execute("""
            INSERT INTO listings
              (owner_id, owner_username, title, number, nft_link,
               preview_url, animation_url, kind, category, price, rental_days,
               collection, background, symbol, number_value, created_at, updated_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        """, (owner_id, owner_username, title, number, nft_link,
              preview_url, animation_url, kind, category, price, rental_days,
              collection, background, symbol, number_value, now, now))
        await db.commit()
        return cur.lastrowid


async def get_listing(listing_id: int) -> dict | None:
    async with aiosqlite.connect(DB_PATH) as db:
        db.row_factory = aiosqlite.Row
        cur = await db.execute("SELECT * FROM listings WHERE id = ?", (listing_id,))
        row = await cur.fetchone()
        return dict(row) if row else None


async def list_listings(
    category: str = "nft",
    kind: str | None = None,
    q: str | None = None,
    collection: str | None = None,
    model: str | None = None,
    background: str | None = None,
    symbol: str | None = None,
    price_min: float | None = None,
    price_max: float | None = None,
    sort: str | None = None,
    num_length: str | None = None,
    num_digits: str | None = None,
    num_unique_min: int | None = None,
    num_mirror: bool | None = None,
    un_length: str | None = None,
    un_digits: str | None = None,
    un_underscore: str | None = None,
) -> list[dict]:
    sql = ("SELECT id, owner_username, title, number, nft_link, "
           "preview_url, animation_url, kind, category, price, rental_days, "
           "collection, background, symbol, number_value, status, created_at, updated_at "
           "FROM listings WHERE status='active' AND category = ?")
    params: list = [category]
    if kind in ("sale", "rent"):
        sql += " AND kind = ?"; params.append(kind)
    if q:
        sql += (" AND (LOWER(title) LIKE ? OR number LIKE ? "
                "OR LOWER(COALESCE(collection,'')) LIKE ? "
                "OR LOWER(COALESCE(symbol,'')) LIKE ? "
                "OR LOWER(COALESCE(number_value,'')) LIKE ?)")
        params += [f"%{q.lower()}%", f"%{q}%", f"%{q.lower()}%",
                   f"%{q.lower()}%", f"%{q.lower()}%"]
    if collection:
        sql += " AND LOWER(COALESCE(collection,'')) = LOWER(?)"; params.append(collection)
    if model:
        sql += " AND LOWER(title) = LOWER(?)"; params.append(model)
    if background:
        sql += " AND LOWER(COALESCE(background,'')) = LOWER(?)"; params.append(background)
    if symbol:
        sql += " AND LOWER(COALESCE(symbol,'')) = LOWER(?)"; params.append(symbol)
    if price_min is not None:
        sql += " AND price >= ?"; params.append(price_min)
    if price_max is not None:
        sql += " AND price <= ?"; params.append(price_max)

    order_map = {
        None: "id DESC",
        "default": "id DESC",
        "updated": "COALESCE(updated_at, created_at) DESC, id DESC",
        "price_asc": "price ASC",
        "rent_days_asc": "COALESCE(rental_days, 999999) ASC",
        "rent_days_desc": "COALESCE(rental_days, 0) DESC",
        "number_asc": "CAST(number AS INTEGER) ASC",
        "number_desc": "CAST(number AS INTEGER) DESC",
    }
    sql += " ORDER BY " + order_map.get(sort, "id DESC")

    async with aiosqlite.connect(DB_PATH) as db:
        db.row_factory = aiosqlite.Row
        cur = await db.execute(sql, params)
        items = [dict(r) for r in await cur.fetchall()]

    if category == "number":
        if num_length and num_length != "any":
            items = [x for x in items if number_length_ok(x.get("number_value") or x.get("number"), num_length)]
        if num_digits:
            try:
                spec = json.loads(num_digits)
            except Exception:
                spec = None
            if spec:
                items = [x for x in items if number_digits_ok(x.get("number_value") or x.get("number"), spec)]
        if num_unique_min:
            items = [x for x in items if number_unique_ok(x.get("number_value") or x.get("number"), num_unique_min)]
        if num_mirror:
            items = [x for x in items if number_mirror_ok(x.get("number_value") or x.get("number"), num_mirror)]

    if category == "username":
        if un_length and un_length != "any":
            items = [x for x in items if username_length_ok(x.get("number") or "", un_length)]
        if un_digits and un_digits != "any":
            items = [x for x in items if username_digits_ok(x.get("number") or "", un_digits)]
        if un_underscore and un_underscore != "any":
            items = [x for x in items if username_underscore_ok(x.get("number") or "", un_underscore)]

    return items


async def get_filter_options(category: str = "nft", kind: str | None = None) -> dict:
    where = ["l.status='active'", "l.category = ?"]
    wparams: list = [category]
    if kind in ("sale", "rent"):
        where.append("l.kind = ?"); wparams.append(kind)
    where_sql = " AND ".join(where)

    async with aiosqlite.connect(DB_PATH) as db:
        db.row_factory = aiosqlite.Row

        cur = await db.execute(f"""
            SELECT l.collection AS name,
                   (SELECT preview_url FROM listings l2
                    WHERE LOWER(COALESCE(l2.collection,'')) = LOWER(l.collection)
                      AND l2.status='active' AND l2.category = ?
                    ORDER BY l2.id ASC LIMIT 1) AS icon
            FROM listings l
            WHERE {where_sql}
              AND l.collection IS NOT NULL AND TRIM(l.collection) != ''
            GROUP BY LOWER(l.collection)
            ORDER BY LOWER(l.collection)
        """, [category] + wparams)
        collections = [{"name": r["name"], "icon": r["icon"]} for r in await cur.fetchall()]

        cur = await db.execute(f"""
            SELECT DISTINCT l.background AS name
            FROM listings l
            WHERE {where_sql}
              AND l.background IS NOT NULL AND TRIM(l.background) != ''
            ORDER BY LOWER(l.background)
        """, wparams)
        backgrounds = [{"name": r["name"], "color": bg_color(r["name"])} for r in await cur.fetchall()]

        cur = await db.execute(f"""
            SELECT DISTINCT l.title AS name, l.collection AS collection
            FROM listings l
            WHERE {where_sql} AND l.title IS NOT NULL
            ORDER BY LOWER(l.title)
        """, wparams)
        models = [{"name": r["name"], "collection": r["collection"] or ""} for r in await cur.fetchall()]

        cur = await db.execute(f"""
            SELECT l.symbol AS name,
                   (SELECT preview_url FROM listings l2
                    WHERE LOWER(COALESCE(l2.symbol,'')) = LOWER(l.symbol)
                      AND l2.status='active' AND l2.category = ?
                    ORDER BY l2.id ASC LIMIT 1) AS icon
            FROM listings l
            WHERE {where_sql}
              AND l.symbol IS NOT NULL AND TRIM(l.symbol) != ''
            GROUP BY LOWER(l.symbol)
            ORDER BY LOWER(l.symbol)
        """, [category] + wparams)
        symbols = [{"name": r["name"], "icon": r["icon"]} for r in await cur.fetchall()]

    return {
        "collections": collections,
        "backgrounds": backgrounds,
        "models": models,
        "symbols": symbols,
    }


async def delete_listing(listing_id: int) -> bool:
    async with aiosqlite.connect(DB_PATH) as db:
        cur = await db.execute("DELETE FROM listings WHERE id = ?", (listing_id,))
        await db.commit()
        return cur.rowcount > 0


async def create_order(
    listing_id: int,
    buyer_id: int,
    buyer_username: str | None,
    buyer_name: str | None,
    kind: str,
    days: int | None,
    amount: float,
    title: str,
    number: str,
    preview_url: str | None,
    category: str,
) -> int:
    async with aiosqlite.connect(DB_PATH) as db:
        cur = await db.execute("""
            INSERT INTO orders
              (listing_id, buyer_id, buyer_username, buyer_name,
               kind, days, amount, title, number, preview_url, category, created_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        """, (listing_id, buyer_id, buyer_username, buyer_name,
              kind, days, amount, title, number, preview_url, category, _now()))
        await db.commit()
        return cur.lastrowid


async def list_user_orders(buyer_id: int) -> list[dict]:
    async with aiosqlite.connect(DB_PATH) as db:
        db.row_factory = aiosqlite.Row
        cur = await db.execute(
            "SELECT * FROM orders WHERE buyer_id = ? ORDER BY id DESC",
            (buyer_id,),
        )
        return [dict(r) for r in await cur.fetchall()]
