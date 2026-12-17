import asyncio
import time
from contextlib import asynccontextmanager

from .errors import ServiceError


class RequestBudget:
    """Bound generation traffic per user and per process, before invoking the model."""

    def __init__(self):
        self._windows: dict[str, tuple[float, int]] = {}
        self._active = asyncio.Semaphore(4)

    @asynccontextmanager
    async def reserve(self, user_id: str):
        now = time.monotonic()
        self._windows = {key: value for key, value in self._windows.items() if value[0] > now}
        expires, count = self._windows.get(user_id, (now + 60, 0))
        if count >= 20 or len(self._windows) >= 4096 or self._active.locked():
            raise ServiceError("agent_rate_limited", 429)
        self._windows[user_id] = expires, count + 1
        async with self._active:
            yield
