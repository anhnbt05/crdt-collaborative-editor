from unittest.mock import AsyncMock

import httpx
import pytest
from conftest import FakeModel

from syncwrite_ai.bootstrap import create_app
from syncwrite_ai.core.config import Settings
from syncwrite_ai.core.errors import ServiceError
from syncwrite_ai.integrations.memory_cache import MemoryCache
from syncwrite_ai.integrations.redis_cache import RedisCache


async def test_failed_redis_startup_closes_cache_and_model(monkeypatch):
    model = FakeModel()
    model.close = AsyncMock()
    close_cache = AsyncMock()
    monkeypatch.setattr(RedisCache, "close", close_cache)
    monkeypatch.setattr(
        RedisCache,
        "get",
        AsyncMock(side_effect=ServiceError("history_store_unavailable", 503)),
    )
    app = create_app(Settings(_env_file=None, history_store="redis"), model=model)
    with pytest.raises(ServiceError, match="history_store_unavailable"):
        async with app.router.lifespan_context(app):
            pytest.fail("An unavailable history store must prevent startup")
    close_cache.assert_awaited_once()
    model.close.assert_awaited_once()


async def test_shutdown_finishes_cleanup_and_preserves_caller_owned_http_client(monkeypatch):
    model = FakeModel()
    model.close = AsyncMock()
    monkeypatch.setattr(MemoryCache, "close", AsyncMock(side_effect=RuntimeError("close failed")))
    async with httpx.AsyncClient() as external_client:
        app = create_app(Settings(_env_file=None), model=model, backend_http=external_client)
        with pytest.raises(RuntimeError, match="close failed"):
            async with app.router.lifespan_context(app):
                pass
        assert not external_client.is_closed
        model.close.assert_awaited_once()
