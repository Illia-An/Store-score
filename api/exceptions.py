from fastapi import Request
from fastapi.responses import JSONResponse

from models.errors import InsufficientDataError


def register_exception_handlers(app) -> None:
    @app.exception_handler(InsufficientDataError)
    async def insufficient_data_handler(_: Request, exc: InsufficientDataError) -> JSONResponse:
        return JSONResponse(status_code=422, content=exc.app_error.to_dict())
