from __future__ import annotations

import os
import time

from models.types import PreparedData
from services.data_service import load_and_prepare_from_db

_prepared_cache: PreparedData | None = None
_prepared_loaded_at: float = 0.0


def _cache_ttl_seconds() -> int:
    return int(os.environ.get("API_CACHE_TTL_SECONDS", "3600"))


def get_prepared_data(*, force_reload: bool = False) -> PreparedData:
    """Return cached PreparedData, reloading from SQL when the TTL expires."""
    global _prepared_cache, _prepared_loaded_at

    now = time.time()
    ttl = _cache_ttl_seconds()
    if (
        force_reload
        or _prepared_cache is None
        or now - _prepared_loaded_at >= ttl
    ):
        _prepared_cache = load_and_prepare_from_db()
        _prepared_loaded_at = now

    return _prepared_cache


def clear_prepared_data_cache() -> None:
    """Clear the in-memory prepared-data cache (useful in tests)."""
    global _prepared_cache, _prepared_loaded_at
    _prepared_cache = None
    _prepared_loaded_at = 0.0


def prepared_data_dependency() -> PreparedData:
    return get_prepared_data()
