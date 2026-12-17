import asyncio
import time

from ..core.errors import ServiceError


class MemoryCache:
    """Bounded, expiring local cache. Restart intentionally discards all data."""

    def __init__(self, capacity: int = 512):
        self.capacity = capacity
        self._values: dict[str, tuple[str, float]] = {}
        self._lock = asyncio.Lock()

    def _prune(self):
        now = time.monotonic()
        self._values = {key: item for key, item in self._values.items() if item[1] > now}

    async def get(self, key: str) -> str | None:
        async with self._lock:
            self._prune()
            item = self._values.get(key)
            return item[0] if item else None

    async def create(self, key: str, value: str, ttl: int) -> bool:
        async with self._lock:
            self._prune()
            if key in self._values:
                return False
            if len(self._values) >= self.capacity:
                raise ServiceError("history_capacity_reached", 429)
            self._values[key] = value, time.monotonic() + ttl
            return True

    async def compare_delete(self, key: str, value: str) -> bool:
        async with self._lock:
            self._prune()
            if self._values.get(key, (None, 0))[0] != value:
                return False
            del self._values[key]
            return True

    async def save_locked(
        self, key: str, expected: str, value: str, *, lock: str, token: str, ttl: int
    ) -> bool:
        async with self._lock:
            self._prune()
            if (
                self._values.get(key, (None, 0))[0] != expected
                or self._values.get(lock, (None, 0))[0] != token
            ):
                return False
            self._values[key] = value, time.monotonic() + ttl
            return True

    async def close(self) -> None:
        self._values.clear()
