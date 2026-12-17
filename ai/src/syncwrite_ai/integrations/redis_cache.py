"""Single Redis primary cache, with atomic fenced commits and compare-and-delete unlocks."""

from ..core.errors import ServiceError

SAVE = """
if redis.call('GET', KEYS[1]) ~= ARGV[1] or redis.call('GET', KEYS[2]) ~= ARGV[3] then
    return 0
end
redis.call('SET', KEYS[1], ARGV[2], 'EX', ARGV[4])
return 1
"""
DELETE = """
if redis.call('GET', KEYS[1]) == ARGV[1] then return redis.call('DEL', KEYS[1]) end
return 0
"""


class RedisCache:
    def __init__(self, client):
        self.client = client

    async def _call(self, command, *args, **kwargs):
        try:
            return await command(*args, **kwargs)
        except Exception as error:
            # Connection strings may contain a password. Do not expose exception messages.
            raise ServiceError("history_store_unavailable", 503) from error

    async def get(self, key: str) -> str | None:
        return await self._call(self.client.get, key)

    async def create(self, key: str, value: str, ttl: int) -> bool:
        return bool(await self._call(self.client.set, key, value, ex=ttl, nx=True))

    async def compare_delete(self, key: str, value: str) -> bool:
        return bool(await self._call(self.client.eval, DELETE, 1, key, value))

    async def save_locked(
        self, key: str, expected: str, value: str, *, lock: str, token: str, ttl: int
    ) -> bool:
        return bool(
            await self._call(self.client.eval, SAVE, 2, key, lock, expected, value, token, ttl)
        )

    async def close(self) -> None:
        await self.client.aclose()
