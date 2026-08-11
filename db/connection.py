from sqlalchemy import Engine, create_engine

from db.config import get_settings


def get_engine() -> Engine:
    """Create a SQLAlchemy engine from DATABASE_URL in .env (KPI source, e.g. AP)."""
    return create_engine(get_settings().database_url)


def get_targets_engine() -> Engine:
    """Engine for plan-target writes (``storeDetail.dbo.TargetsByMetrics``)."""
    url = get_settings().targets_database_url
    if not url:
        raise ValueError(
            "TARGETS_DATABASE_URL is not set in .env "
            "(required to save plans to storeDetail.dbo.TargetsByMetrics)"
        )
    return create_engine(url)
