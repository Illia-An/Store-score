import os
from contextlib import asynccontextmanager

from dotenv import load_dotenv
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from api.dependencies import clear_prepared_data_cache, get_prepared_data
from api.exceptions import register_exception_handlers
from api.routers import baseline, health, monitoring, plans

load_dotenv()

API_PREFIX = "/api/v1"


def _cors_origins() -> list[str]:
    raw = os.environ.get("API_CORS_ORIGINS", "http://localhost:4200")
    return [origin.strip() for origin in raw.split(",") if origin.strip()]


@asynccontextmanager
async def lifespan(_: FastAPI):
    clear_prepared_data_cache()
    if os.environ.get("API_PRELOAD_ON_STARTUP", "true").lower() == "true":
        get_prepared_data()
    yield
    clear_prepared_data_cache()


def create_app() -> FastAPI:
    app = FastAPI(
        title="Store Score Allocation API",
        version="0.1.0",
        lifespan=lifespan,
    )

    app.add_middleware(
        CORSMiddleware,
        allow_origins=_cors_origins(),
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
    )

    register_exception_handlers(app)

    app.include_router(health.router, prefix=API_PREFIX)
    app.include_router(baseline.router, prefix=API_PREFIX)
    app.include_router(plans.router, prefix=API_PREFIX)
    app.include_router(monitoring.router, prefix=API_PREFIX)

    return app


app = create_app()
