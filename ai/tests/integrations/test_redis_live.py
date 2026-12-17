import os

import pytest

from syncwrite_ai.integrations.redis_cache import RedisCache
from syncwrite_ai.memory.repository import ConversationRepository


@pytest.mark.skipif(
    not os.environ.get("TEST_REDIS_URL"), reason="Set TEST_REDIS_URL for a real Redis server"
)
async def test_live_redis_lua_commit_and_delete():
    from redis.asyncio import Redis

    cache = RedisCache(Redis.from_url(os.environ["TEST_REDIS_URL"], decode_responses=True))
    repo = ConversationRepository(cache, ttl=60, max_messages=4, lease_seconds=15)
    conversation = await repo.create("integration-test")
    try:
        lease = await repo.acquire("integration-test", conversation.id)
        await repo.commit(lease, "Hi", "Hello", [])
        await repo.release(lease)
        assert len((await repo.get("integration-test", conversation.id)).messages) == 2
    finally:
        await repo.delete("integration-test", conversation.id)
        await cache.close()
