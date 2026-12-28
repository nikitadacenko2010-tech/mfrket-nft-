import asyncio
import hashlib
import hmac
import html as html_lib
import json
import logging
import re as re_mod
import uuid
from contextlib import asynccontextmanager
from datetime import datetime
from urllib.parse import parse_qsl

import httpx
from fastapi import FastAPI, UploadFile, File, Form, Header, HTTPException
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles

from aiogram import Bot, Dispatcher
from aiogram.client.default import DefaultBotProperties
from aiogram.enums import ParseMode
from aiogram.filters import CommandStart
from aiogram.types import (
    Message, WebAppInfo,
    InlineKeyboardMarkup, InlineKeyboardButton,
)

import database
from config import (
    BOT_TOKEN, ADMIN_USERNAME, CARD_NUMBER, WEBAPP_URL, DEBUG,
    STATIC_DIR, UPLOADS_DIR,
)

UPLOADS_DIR.mkdir(parents=True, exist_ok=True)

MAX_IMAGE_BYTES = 5 * 1024 * 1024
ALLOWED_EXTS = {".jpg", ".jpeg", ".png", ".webp", ".gif"}

logging.basicConfig(level=logging.INFO)

bot_instance: Bot | None = None


def _fmt_price(v: float) -> str:
    return str(int(v)) if v == int(v) else f"{v:.2f}"


def _plural_days(n: int) -> str:
    m10 = n % 10
    m100 = n % 100
    if m10 == 1 and m100 != 11:
        return "день"
    if 2 <= m10 <= 4 and not (10 <= m100 <= 20):
        return "дня"
    return "дней"


def verify_init_data(init_data: str) -> dict | None:
    if not init_data:
        return None
    try:
        parsed = dict(parse_qsl(init_data, strict_parsing=True))
    except ValueError:
        return None
    if "hash" not in parsed:
        return None
    received_hash = parsed.pop("hash")
    check_string = "\n".join(f"{k}={v}" for k, v in sorted(parsed.items()))
    secret_key = hmac.new(b"WebAppData", BOT_TOKEN.encode(), hashlib.sha256).digest()
    calc = hmac.new(secret_key, check_string.encode(), hashlib.sha256).hexdigest()
    if not hmac.compare_digest(calc, received_hash):
        return None
    if "user" not in parsed:
        return None
    try:
        return json.loads(parsed["user"])
    except json.JSONDecodeError:
        return None


def get_user(x_telegram_init_data: str = Header(default="")) -> dict | None:
    if DEBUG and not x_telegram_init_data:
        return {"id": 0, "username": ADMIN_USERNAME, "first_name": "DEBUG"}
    return verify_init_data(x_telegram_init_data)


def is_admin(user: dict | None) -> bool:
    if not user:
        logging.warning("[is_admin] DENY: user is None (initData не прошёл проверку)")
        return False

    username = (user.get("username") or "").strip().lstrip("@").lower()
    uid = user.get("id")

    if username and username == ADMIN_USERNAME:
        logging.info(f"[is_admin] OK @{username} id={uid}")
        return True

    if DEBUG and uid == 0:
        logging.info("[is_admin] OK debug fallback id=0")
        return True

    logging.warning(
        f"[is_admin] DENY username={username!r} id={uid} "
        f"(ожидается {ADMIN_USERNAME!r})"
    )
    return False


# ═══════════════════════════════════════════════════════════════
#  Парсер метаданных NFT подарков со страницы t.me/nft/<slug>
# ═══════════════════════════════════════════════════════════════

def _parse_attrs_from_text(text: str) -> dict:
    """Вытаскивает пары Key: Value для Backdrop / Model / Symbol / Pattern / Collection."""
    if not text:
        return {}
    labels = ["Backdrop", "Model", "Symbol", "Pattern", "Collection"]
    positions = []
    for label in labels:
        for m in re_mod.finditer(rf'\b{label}\b', text, re_mod.IGNORECASE):
            positions.append((m.start(), m.end(), label.lower()))
    positions.sort()
    attrs = {}
    for i, (start, end, key) in enumerate(positions):
        next_start = positions[i + 1][0] if i + 1 < len(positions) else len(text)
        chunk = text[end:next_start]
        chunk = re_mod.sub(r'^[\s:\-–—]+', '', chunk).strip()
        chunk = re_mod.sub(r'[\s,;|.\-–—]+$', '', chunk).strip()
        if chunk and len(chunk) <= 60 and key not in attrs:
            attrs[key] = chunk
    return attrs


def _apply_attrs(result: dict, attrs: dict):
    if not attrs:
        return
    if attrs.get("model") and not result["title"]:
        result["title"] = attrs["model"]
        result["model"] = attrs["model"]
    if attrs.get("collection") and not result["collection"]:
        result["collection"] = attrs["collection"]
    if attrs.get("backdrop") and not result["background"]:
        result["background"] = attrs["backdrop"]
    if attrs.get("pattern") and not result["background"]:
        result["background"] = attrs["pattern"]
    if attrs.get("symbol") and not result["symbol"]:
        result["symbol"] = attrs["symbol"]


async def fetch_nft_metadata(slug: str) -> dict | None:
    """
    Тянет метаданные NFT подарка прямо со страницы t.me/nft/<slug>.
    Никакого fragment.com для парсинга (только CDN для картинки/анимации).
    """
    if not slug:
        return None

    result = {
        "slug": slug,
        "title": None,
        "collection": None,
        "number": None,
        "background": None,
        "symbol": None,
        "model": None,
        "preview_url": f"https://nft.fragment.com/gift/{slug}.medium.jpg",
        "animation_url": f"https://nft.fragment.com/gift/{slug}.lottie.json",
    }

    headers = {
        "User-Agent": (
            "Mozilla/5.0 (Windows NT 10.0; Win64; x64) "
            "AppleWebKit/537.36 (KHTML, like Gecko) "
            "Chrome/120.0.0.0 Safari/537.36"
        ),
        "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
        "Accept-Language": "en-US,en;q=0.9",
    }

    url = f"https://t.me/nft/{slug}"
    html_text = None

    try:
        async with httpx.AsyncClient(timeout=15, follow_redirects=True) as client:
            r = await client.get(url, headers=headers)
            if r.status_code != 200:
                logging.warning(f"[fetch_nft_metadata] status={r.status_code} slug={slug}")
                return result
            html_text = r.text
    except Exception as e:
        logging.error(f"[fetch_nft_metadata] error slug={slug}: {e}")
        return result

    # ── 1) og:title: "Plush Pepe #1234"
    m = re_mod.search(
        r'<meta[^>]+property=["\']og:title["\'][^>]+content=["\']([^"\']+)["\']',
        html_text,
    )
    if m:
        raw = html_lib.unescape(m.group(1)).strip()
        m2 = re_mod.match(r'^(.*?)\s*#(\d+)', raw)
        if m2:
            result["title"] = m2.group(1).strip()
            result["model"] = result["title"]
            result["number"] = m2.group(2)
        else:
            result["title"] = raw
            result["model"] = raw

    # ── 2) og:image
    m = re_mod.search(
        r'<meta[^>]+property=["\']og:image["\'][^>]+content=["\']([^"\']+)["\']',
        html_text,
    )
    if m:
        result["preview_url"] = html_lib.unescape(m.group(1))

    # ── 3) og:description — обычно "Model: ..., Backdrop: ..., Symbol: ..."
    m = re_mod.search(
        r'<meta[^>]+property=["\']og:description["\'][^>]+content=["\']([^"\']+)["\']',
        html_text,
    )
    if m:
        desc = html_lib.unescape(m.group(1))
        _apply_attrs(result, _parse_attrs_from_text(desc))

    # ── 4) tgme_page_description — текст в теле страницы
    m = re_mod.search(
        r'<div[^>]+class=["\'][^"\']*tgme_page_description[^"\']*["\'][^>]*>(.*?)</div>',
        html_text, re_mod.DOTALL,
    )
    if m:
        desc_text = re_mod.sub(r'<[^>]+>', ' ', m.group(1))
        desc_text = html_lib.unescape(desc_text)
        _apply_attrs(result, _parse_attrs_from_text(desc_text))

    # ── 5) JSON-LD
    for match in re_mod.finditer(
        r'<script[^>]+type=["\']application/ld\+json["\'][^>]*>(.*?)</script>',
        html_text, re_mod.DOTALL,
    ):
        try:
            ld = json.loads(match.group(1))
            if isinstance(ld, dict):
                name = ld.get("name")
                if name and not result["title"]:
                    m2 = re_mod.match(r'^(.*?)\s*#(\d+)', str(name))
                    if m2:
                        result["title"] = m2.group(1).strip()
                        result["model"] = result["title"]
                        result["number"] = result["number"] or m2.group(2)
                    else:
                        result["title"] = str(name)
                        result["model"] = str(name)
                desc = ld.get("description")
                if desc:
                    _apply_attrs(result, _parse_attrs_from_text(str(desc)))
        except Exception:
            pass

    # ── 6) фолбэк: ищем в HTML пары "Label ... Value"
    for attr, key in [("Model", "title"), ("Backdrop", "background"), ("Symbol", "symbol")]:
        if result.get(key):
            continue
        pat = rf'>{attr}<[^>]*>[^<]*<[^>]*>([^<]{{1,60}})<'
        m = re_mod.search(pat, html_text, re_mod.IGNORECASE)
        if not m:
            pat = rf'{attr}\s*</[^>]+>\s*<[^>]*>([^<]{{1,60}})<'
            m = re_mod.search(pat, html_text, re_mod.IGNORECASE)
        if m:
            val = html_lib.unescape(m.group(1)).strip()
            if val:
                result[key] = val
                if key == "title":
                    result["model"] = val

    # ── 7) коллекция = модель (для Telegram-подарков обычно так и есть)
    if not result["collection"]:
        result["collection"] = result["title"]

    logging.info(f"[fetch_nft_metadata] slug={slug} -> {result}")
    return result


async def run_bot():
    global bot_instance
    bot_instance = Bot(
        token=BOT_TOKEN,
        default=DefaultBotProperties(parse_mode=ParseMode.HTML),
    )
    dp = Dispatcher()

    @dp.message(CommandStart())
    async def cmd_start(msg: Message):
        uname = (msg.from_user.username or "").lower()
        if uname == ADMIN_USERNAME.lower() and msg.from_user.id:
            await database.set_setting("owner_id", str(msg.from_user.id))
            logging.info(f"Owner id saved: {msg.from_user.id}")

        kb = InlineKeyboardMarkup(inline_keyboard=[[
            InlineKeyboardButton(
                text="🛒 Открыть маркет",
                web_app=WebAppInfo(url=WEBAPP_URL),
            )
        ]])
        await msg.answer("Привет! Открой маркет кнопкой ниже.", reply_markup=kb)

    try:
        await dp.start_polling(bot_instance)
    finally:
        await bot_instance.session.close()


@asynccontextmanager
async def lifespan(app: FastAPI):
    await database.init_db()
    bot_task = asyncio.create_task(run_bot())
    try:
        yield
    finally:
        bot_task.cancel()
        try:
            await bot_task
        except asyncio.CancelledError:
            pass


app = FastAPI(lifespan=lifespan, title="NFT Market Mini App")


@app.get("/")
async def root():
    return FileResponse(STATIC_DIR / "index.html")


@app.get("/api/me")
async def api_me(x_telegram_init_data: str = Header(default="")):
    user = get_user(x_telegram_init_data)
    admin = is_admin(user)
    if admin and user and user.get("id") and user["id"] != 0:
        await database.set_setting("owner_id", str(user["id"]))
    return {
        "id": user.get("id") if user else None,
        "username": user.get("username") if user else None,
        "is_admin": admin,
        "card_number": CARD_NUMBER,
    }


@app.get("/api/debug/whoami")
async def api_whoami(x_telegram_init_data: str = Header(default="")):
    raw = verify_init_data(x_telegram_init_data)
    return {
        "has_header": bool(x_telegram_init_data),
        "verified": raw is not None,
        "user": raw,
        "admin_username_expected": ADMIN_USERNAME,
        "is_admin": is_admin(raw),
        "debug": DEBUG,
        "bot_token_len": len(BOT_TOKEN),
    }


# ═══════════════════════════════════════════════════════════════
#  Эндпоинт для подтягивания метаданных NFT
# ═══════════════════════════════════════════════════════════════

@app.get("/api/nft/metadata")
async def api_nft_metadata(url: str = ""):
    """
    Принимает ссылку на NFT (t.me/nft/... или fragment.com/gift/...)
    Возвращает подтянутые с t.me/nft/<slug> поля:
    title, collection, number, background, symbol,
    preview_url, animation_url.
    """
    slug = database.slug_from_link(url)
    if not slug:
        raise HTTPException(
            status_code=400,
            detail="Ссылка должна быть вида https://t.me/nft/<slug>",
        )
    data = await fetch_nft_metadata(slug)
    if not data:
        raise HTTPException(status_code=502, detail="Не удалось получить данные")
    return data


@app.get("/api/my-orders")
async def api_my_orders(x_telegram_init_data: str = Header(default="")):
    user = get_user(x_telegram_init_data)
    if not user or "id" not in user:
        raise HTTPException(status_code=403, detail="Требуется авторизация")
    items = await database.list_user_orders(int(user["id"]))
    return {"items": items}


@app.get("/api/filters")
async def api_filters(category: str = "nft", kind: str | None = None):
    return await database.get_filter_options(category=category, kind=kind)


@app.get("/api/listings")
async def api_listings(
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
):
    items = await database.list_listings(
        category=category, kind=kind, q=q, collection=collection,
        model=model, background=background, symbol=symbol,
        price_min=price_min, price_max=price_max, sort=sort,
        num_length=num_length, num_digits=num_digits,
        num_unique_min=num_unique_min, num_mirror=num_mirror,
        un_length=un_length, un_digits=un_digits,
        un_underscore=un_underscore,
    )
    return {"items": items}


@app.get("/api/listings/{listing_id}")
async def api_get_listing(listing_id: int):
    item = await database.get_listing(listing_id)
    if not item or item.get("status") != "active":
        raise HTTPException(status_code=404, detail="Товар недоступен")
    return item


@app.post("/api/orders")
async def api_create_order(
    listing_id: int = Form(...),
    days: int = Form(default=1),
    x_telegram_init_data: str = Header(default=""),
):
    user = get_user(x_telegram_init_data)
    if not user:
        raise HTTPException(status_code=403, detail="Требуется авторизация")

    item = await database.get_listing(listing_id)
    if not item or item.get("status") != "active":
        raise HTTPException(status_code=404, detail="Товар недоступен")

    if item["kind"] == "rent":
        max_days = item.get("rental_days") or 30
        if days < 1 or days > max_days:
            raise HTTPException(status_code=400, detail=f"Срок аренды от 1 до {max_days} дней")
        amount = item["price"] * days
    else:
        days = 1
        amount = item["price"]

    await database.create_order(
        listing_id=listing_id,
        buyer_id=int(user["id"]),
        buyer_username=user.get("username"),
        buyer_name=(user.get("first_name") or "").strip() or None,
        kind=item["kind"],
        days=days if item["kind"] == "rent" else None,
        amount=amount,
        title=item["title"],
        number=item["number"],
        preview_url=item.get("preview_url"),
        category=item["category"],
    )

    notified = False
    owner_id_str = await database.get_setting("owner_id")
    if owner_id_str and bot_instance is not None:
        lines = ["🔔 <b>Новая заявка на оплату</b>", ""]

        if item["category"] == "nft":
            lines.append(
                f"📦 <b>Товар:</b> {html_lib.escape(item['title'])} "
                f"#{html_lib.escape(str(item['number']))}"
            )
            if item.get("collection"):
                lines.append(f"🏷 <b>Коллекция:</b> {html_lib.escape(item['collection'])}")
            if item.get("background"):
                lines.append(f"🎨 <b>Фон:</b> {html_lib.escape(item['background'])}")
            if item.get("symbol"):
                lines.append(f"⭐ <b>Символ:</b> {html_lib.escape(item['symbol'])}")
        elif item["category"] == "number":
            lines.append(
                f"📱 <b>Номер:</b> {html_lib.escape(item.get('number_value') or item['number'])}"
            )
        elif item["category"] == "username":
            lines.append(f"👤 <b>Юзернейм:</b> {html_lib.escape(item['title'])}")

        lines.append("")

        if item["kind"] == "rent":
            lines.append(f"💵 <b>Сумма:</b> {_fmt_price(amount)} ₽")
            lines.append(f"📅 <b>Срок аренды:</b> {days} {_plural_days(days)}")
            lines.append("🎯 <b>Тип:</b> Аренда")
        else:
            lines.append(f"💵 <b>Сумма:</b> {_fmt_price(amount)} ₽")
            lines.append("🎯 <b>Тип:</b> Покупка")

        lines.append("")

        buyer_name = (user.get("first_name") or "—").strip() or "—"
        buyer_username = user.get("username")
        if buyer_username:
            lines.append(
                f"👤 <b>Покупатель:</b> @{html_lib.escape(buyer_username)} "
                f"({html_lib.escape(buyer_name)})"
            )
        else:
            lines.append(f"👤 <b>Покупатель:</b> {html_lib.escape(buyer_name)}")
        lines.append(f"🆔 <b>ID:</b> <code>{user['id']}</code>")
        lines.append("")
        lines.append(f"🕐 {datetime.now().strftime('%d.%m.%Y %H:%M')}")

        try:
            await bot_instance.send_message(int(owner_id_str), "\n".join(lines))
            notified = True
        except Exception as e:
            logging.error(f"Не удалось отправить уведомление владельцу: {e}")

    logging.info(
        f"Order: listing={listing_id}, days={days}, amount={amount}, "
        f"buyer={user.get('id')}, notified={notified}"
    )
    return {"ok": True, "notified": notified}


@app.post("/api/listings")
async def api_create_listing(
    title: str = Form(default=""),
    number: str = Form(default=""),
    nft_link: str | None = Form(default=None),
    kind: str = Form(...),
    category: str = Form("nft"),
    price: float = Form(...),
    rental_days: int | None = Form(default=None),
    collection: str | None = Form(default=None),
    background: str | None = Form(default="Black"),
    symbol: str | None = Form(default=None),
    number_value: str | None = Form(default=None),
    image: UploadFile | None = File(default=None),
    x_telegram_init_data: str = Header(default=""),
):
    user = get_user(x_telegram_init_data)
    if not is_admin(user):
        raise HTTPException(status_code=403, detail="Только владелец может добавлять объявления")

    if category not in ("nft", "number", "username"):
        raise HTTPException(status_code=400, detail="Некорректная категория")
    if kind not in ("sale", "rent"):
        raise HTTPException(status_code=400, detail="kind должен быть sale или rent")
    if price <= 0:
        raise HTTPException(status_code=400, detail="Цена должна быть больше нуля")
    if kind == "rent" and (not rental_days or rental_days <= 0):
        raise HTTPException(status_code=400, detail="Укажи срок аренды в днях")

    preview_url = None
    animation_url = None

    if category == "nft":
        if not nft_link:
            raise HTTPException(status_code=400, detail="Укажи ссылку на NFT")
        slug = database.slug_from_link(nft_link)
        if not slug:
            raise HTTPException(
                status_code=400,
                detail="Ссылка должна быть вида https://t.me/nft/<slug>",
            )

        preview_url = f"https://nft.fragment.com/gift/{slug}.medium.jpg"
        animation_url = f"https://nft.fragment.com/gift/{slug}.lottie.json"

        # Если фронт не подтянул поля — подтянем на бэкенде
        if not title or not number or not collection:
            meta = await fetch_nft_metadata(slug)
            if meta:
                title = title or (meta.get("title") or "")
                number = number or (meta.get("number") or "")
                collection = collection or (meta.get("collection") or "")
                background = background or meta.get("background")
                symbol = symbol or meta.get("symbol")
                if meta.get("preview_url"):
                    preview_url = meta["preview_url"]

        if not title or not number:
            raise HTTPException(
                status_code=400,
                detail="Не удалось подтянуть модель и номер. Заполни вручную или проверь ссылку.",
            )

    owner_username = (user or {}).get("username") or f"id{(user or {}).get('id', 0)}"
    listing_id = await database.add_listing(
        owner_id=(user or {}).get("id"),
        owner_username=owner_username,
        title=title.strip(),
        number=number.strip().lstrip("#"),
        nft_link=nft_link.strip() if nft_link else None,
        preview_url=preview_url,
        animation_url=animation_url,
        kind=kind,
        category=category,
        price=price,
        rental_days=rental_days if kind == "rent" else None,
        collection=collection.strip() if collection else None,
        background=background.strip() if background else None,
        symbol=symbol.strip() if symbol else None,
        number_value=number_value.strip() if number_value else None,
    )
    return {"id": listing_id, "ok": True}


@app.delete("/api/listings/{listing_id}")
async def api_delete_listing(
    listing_id: int,
    x_telegram_init_data: str = Header(default=""),
):
    user = get_user(x_telegram_init_data)
    if not is_admin(user):
        raise HTTPException(status_code=403, detail="Только владелец")
    ok = await database.delete_listing(listing_id)
    if not ok:
        raise HTTPException(status_code=404, detail="Не найдено")
    return {"ok": True}


app.mount("/static", StaticFiles(directory=STATIC_DIR), name="static")
app.mount("/uploads", StaticFiles(directory=UPLOADS_DIR), name="uploads")
