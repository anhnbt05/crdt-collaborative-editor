import pytest

from syncwrite_ai.core.config import Settings
from syncwrite_ai.core.errors import ServiceError
from syncwrite_ai.integrations.model_pool import ModelPool
from syncwrite_ai.integrations.model_routing import ModelRouting


async def test_waits_once_for_a_short_provider_cooldown(monkeypatch):
    now = [100.0]
    sleeps = []
    monkeypatch.setattr("syncwrite_ai.integrations.model_pool.time.monotonic", lambda: now[0])

    async def sleep(delay):
        sleeps.append(delay)
        now[0] += delay

    monkeypatch.setattr("syncwrite_ai.integrations.model_routing.asyncio.sleep", sleep)
    monkeypatch.setattr("syncwrite_ai.integrations.model_routing.random.uniform", lambda *_: 0)
    pool = ModelPool(Settings(_env_file=None, gemini_models=["a", "b"]))
    for name in ("a", "b"):
        pool.defer(name, 2)
    router = ModelRouting(pool, 5)
    assert len([route async for route in router.routes([], None, None)]) == 2
    assert sleeps == [2]


async def test_long_cooldown_does_not_keep_a_request_waiting_indefinitely():
    pool = ModelPool(Settings(_env_file=None, gemini_models=["a"]))
    pool.failed("a", ServiceError("gemini_rate_limited", 429, retry_after=120))
    assert [route async for route in ModelRouting(pool, 5).routes([], None, None)] == []
    assert pool.next_ready_delay() > 119


async def test_nonconfigured_pool_remains_a_configuration_error():
    pool = ModelPool(Settings(_env_file=None))
    with pytest.raises(ServiceError, match="gemini_not_configured"):
        _ = [route async for route in ModelRouting(pool, 5).routes([], None, None)]
