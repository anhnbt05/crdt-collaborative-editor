import asyncio
from contextlib import asynccontextmanager

from .errors import ServiceError


class RequestBudget:
    """Bound concurrent work and queue bursts without a per-message usage quota."""

    def __init__(self, *, max_active: int = 4, max_waiting: int = 8, wait_timeout: float = 10):
        self._active = asyncio.Semaphore(max_active)
        self._waiting: dict[str, int] = {}
        self._max_waiting = max_waiting
        self._wait_timeout = wait_timeout

    @asynccontextmanager
    async def reserve(self, user_id: str):
        if self._active.locked():
            if (
                sum(self._waiting.values()) >= self._max_waiting
                or self._waiting.get(user_id, 0) >= 2
            ):
                raise ServiceError("agent_busy", 503, retry_after=1)
            self._waiting[user_id] = self._waiting.get(user_id, 0) + 1
            try:
                async with asyncio.timeout(self._wait_timeout):
                    await self._active.acquire()
            except TimeoutError as error:
                raise ServiceError("agent_busy", 503, retry_after=1) from error
            finally:
                self._waiting[user_id] -= 1
                if not self._waiting[user_id]:
                    del self._waiting[user_id]
        else:
            await self._active.acquire()
        try:
            yield
        finally:
            self._active.release()
