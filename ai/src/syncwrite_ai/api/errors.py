from math import ceil

from fastapi import FastAPI
from fastapi.responses import JSONResponse

from ..core.errors import ServiceError


def register_error_handlers(app: FastAPI) -> None:
    @app.exception_handler(ServiceError)
    async def service_error(_request, error: ServiceError):
        headers = {"WWW-Authenticate": "Bearer"} if error.status == 401 else {}
        if error.retry_after is not None:
            headers["Retry-After"] = str(max(1, ceil(error.retry_after)))
        return JSONResponse(error.public_data(), status_code=error.status, headers=headers)

    @app.exception_handler(Exception)
    async def unexpected_error(_request, _error):
        return JSONResponse({"error": "internal_error"}, status_code=500)
