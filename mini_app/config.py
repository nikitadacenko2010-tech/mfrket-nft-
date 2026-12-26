import os
from pathlib import Path

BOT_TOKEN      = os.getenv("BOT_TOKEN", "ВСТАВЬ_НОВЫЙ_ТОКЕН")
ADMIN_USERNAME = os.getenv("ADMIN_USERNAME", "gllok17")
CARD_NUMBER    = os.getenv("CARD_NUMBER", "4874070065896027")

BASE_DIR   = Path(__file__).resolve().parent
DATA_DIR   = Path(os.getenv("DATA_DIR", str(BASE_DIR)))
DATA_DIR.mkdir(parents=True, exist_ok=True)

DB_PATH     = DATA_DIR / "market.db"
UPLOADS_DIR = DATA_DIR / "uploads"
UPLOADS_DIR.mkdir(parents=True, exist_ok=True)

STATIC_DIR = BASE_DIR / "static"

WEBAPP_URL = os.getenv("WEBAPP_URL", "http://localhost:8000")

DEBUG = os.getenv("DEBUG", "1") == "1"
