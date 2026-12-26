import os
from pathlib import Path

BOT_TOKEN      = (os.getenv("BOT_TOKEN") or "").strip()
ADMIN_USERNAME = (os.getenv("ADMIN_USERNAME", "gllok17") or "gllok17").strip().lstrip("@").lower()
CARD_NUMBER    = (os.getenv("CARD_NUMBER", "4874070065896027") or "").strip()

if not BOT_TOKEN or BOT_TOKEN == "ВСТАВЬ_НОВЫЙ_ТОКЕН":
    raise RuntimeError(
        "BOT_TOKEN не задан! Установи переменную окружения BOT_TOKEN "
        "с реальным токеном бота (того же, через которого открывается WebApp)."
    )

BASE_DIR   = Path(__file__).resolve().parent
DATA_DIR   = Path(os.getenv("DATA_DIR", str(BASE_DIR)))
DATA_DIR.mkdir(parents=True, exist_ok=True)

DB_PATH     = DATA_DIR / "market.db"
UPLOADS_DIR = DATA_DIR / "uploads"
UPLOADS_DIR.mkdir(parents=True, exist_ok=True)

STATIC_DIR = BASE_DIR / "static"

WEBAPP_URL = (os.getenv("WEBAPP_URL", "http://localhost:8000") or "").rstrip("/")

# В продакшене DEBUG должен быть 0, иначе любой без initData станет админом
DEBUG = os.getenv("DEBUG", "0") == "1"
