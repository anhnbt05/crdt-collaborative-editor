import httpx
from fastapi import FastAPI

from syncwrite_ai.api.errors import register_error_handlers
from syncwrite_ai.core.errors import ServiceError


async def test_busy_response_exposes_safe_retry_information_without_claiming_quota_exhaustion():
    app = FastAPI()
    register_error_handlers(app)

    @app.get("/busy")
    async def busy():
        raise ServiceError("agent_busy", 503, retry_after=1.2)

    async with httpx.AsyncClient(
        base_url="http://test",
        transport=httpx.ASGITransport(app=app),
    ) as client:
        result = await client.get("/busy")
    assert result.status_code == 503
    assert result.headers["Retry-After"] == "2"
    assert result.json() == {"error": "agent_busy", "retry_after_seconds": 1.2}
