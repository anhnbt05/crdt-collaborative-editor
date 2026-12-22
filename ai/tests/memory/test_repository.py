import pytest
from fakeredis.aioredis import FakeRedis

from syncwrite_ai.core.errors import ServiceError
from syncwrite_ai.integrations.memory_cache import MemoryCache
from syncwrite_ai.integrations.redis_cache import RedisCache
from syncwrite_ai.memory.repository import ConversationRepository


@pytest.fixture(params=["memory", "redis"])
async def repository(request):
    cache = (
        MemoryCache() if request.param == "memory" else RedisCache(FakeRedis(decode_responses=True))
    )
    yield ConversationRepository(cache, ttl=60, max_messages=4, lease_seconds=15)
    await cache.close()


async def test_history_is_owner_scoped_and_retains_complete_pairs(repository):
    conversation = await repository.create("alice")
    with pytest.raises(ServiceError, match="conversation_not_found"):
        await repository.get("bob", conversation.id)
    for index in range(3):
        lease = await repository.acquire("alice", conversation.id)
        await repository.commit(lease, f"question {index}", f"answer {index}", [])
        await repository.release(lease)
    history = await repository.get("alice", conversation.id)
    assert len(history.messages) == 4
    assert history.messages[0].content == "question 1"
    assert history.context_limited
    await repository.delete("alice", conversation.id)
    with pytest.raises(ServiceError, match="conversation_not_found"):
        await repository.get("alice", conversation.id)


async def test_single_turn_lease_and_fenced_commit(repository):
    conversation = await repository.create("alice")
    first = await repository.acquire("alice", conversation.id)
    with pytest.raises(ServiceError, match="conversation_busy"):
        await repository.acquire("alice", conversation.id)
    # Simulate expiration/replacement of a lease while its old process is still alive.
    await repository.cache.compare_delete(first.lock, first.token)
    second = await repository.acquire("alice", conversation.id)
    with pytest.raises(ServiceError, match="conversation_changed_or_expired"):
        await repository.commit(first, "old", "stale", [])
    await repository.release(first)
    assert await repository.cache.get(second.lock) == second.token
    await repository.commit(second, "new", "current", ["doc-1"])
    await repository.release(second)
    assert (await repository.get("alice", conversation.id)).messages[-1].content == "current"
    assert not (await repository.get("alice", conversation.id)).context_limited


async def test_local_session_opaque_tokens_and_missing_session(repository):
    token = await repository.create_local_session()
    assert (await repository.local_owner(token)).startswith("local:")
    with pytest.raises(ServiceError, match="local_session_expired"):
        await repository.local_owner("invented")


async def test_cache_expiry_and_capacity():
    cache = MemoryCache(capacity=1)
    assert await cache.create("expired", "value", -1)
    assert await cache.get("expired") is None
    assert await cache.create("live", "value", 60)
    with pytest.raises(ServiceError, match="history_capacity_reached"):
        await cache.create("other", "value", 60)
