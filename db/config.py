import os
from dataclasses import dataclass
from functools import lru_cache
from pathlib import Path

from dotenv import load_dotenv

_PROJECT_ROOT = Path(__file__).resolve().parents[1]


@dataclass(frozen=True)
class Settings:
    data_source: str
    database_url: str
    targets_database_url: str
    store_id_max: int


@lru_cache
def get_settings() -> Settings:
    load_dotenv(_PROJECT_ROOT / ".env")
    database_url = os.environ.get("DATABASE_URL", "").strip()
    if not database_url:
        raise ValueError("DATABASE_URL is not set in .env")
    targets_database_url = os.environ.get("TARGETS_DATABASE_URL", "").strip()
    return Settings(
        data_source=os.environ.get("DATA_SOURCE", "sql").strip().lower(),
        database_url=database_url,
        targets_database_url=targets_database_url,
        store_id_max=int(os.environ.get("STORE_ID_MAX", "499")),
    )
