from unittest.mock import AsyncMock

import httpx
from conftest import FakeModel

from syncwrite_ai.bootstrap import create_app
from syncwrite_ai.core.config import Settings
from syncwrite_ai.core.errors import ServiceError


async def test_session_does_not_replace_identity_when_history_store_is_unavailable(monkeypatch):
    model = FakeModel()
    app = create_app(Settings(_env_file=None, access_mode="local"), model=model)
    async with app.router.lifespan_context(app):
        cache = app.state.services.history.cache
        monkeypatch.setattr(
            cache, "get", AsyncMock(side_effect=ServiceError("history_store_unavailable", 503))
        )
        create = AsyncMock()
        monkeypatch.setattr(cache, "create", create)
        async with httpx.AsyncClient(
            base_url="http://127.0.0.1:8001", transport=httpx.ASGITransport(app=app)
        ) as client:
            response = await client.post("/v1/session", headers={"X-SyncWrite-AI": "1"})
        assert response.status_code == 503
        assert response.json() == {"error": "history_store_unavailable"}
        assert "set-cookie" not in response.headers
        create.assert_not_awaited()
        assert not model.calls
