"""Bounded model selection and one short cooldown wait, independent of SDK I/O."""

import asyncio
import random
from collections.abc import AsyncIterator
from dataclasses import dataclass

from ..agent.contracts import ConversationMessage
from ..core.errors import ServiceError
from .model_pool import ModelPool


@dataclass(frozen=True)
class ModelRoute:
    model: str
    contents: list[ConversationMessage]


class ModelRouting:
    def __init__(self, pool: ModelPool, max_wait: float):
        self.pool, self.max_wait = pool, max_wait

    async def routes(
        self,
        contents: list[ConversationMessage],
        pinned: str | None,
        alternative: list[ConversationMessage] | None,
    ) -> AsyncIterator[ModelRoute]:
        strict_pin = pinned if alternative is None else None
        for cycle in range(2):
            try:
                names = self.pool.candidates(strict_pin, advance=not pinned and cycle == 0)
            except ServiceError as error:
                if error.code != "gemini_rate_limited":
                    raise
                names = []
            if pinned and alternative is not None and self.pool.ready(pinned):
                names = [pinned, *(name for name in names if name != pinned)]
            for name in names:
                if self.pool.ready(name):
                    selected = contents if not pinned or name == pinned else alternative
                    if selected is not None:
                        yield ModelRoute(name, selected)
            delay = self.pool.next_ready_delay(strict_pin)
            if cycle or not 0 < delay <= self.max_wait:
                return
            jitter = random.uniform(0, min(0.25, self.max_wait - delay))
            await asyncio.sleep(delay + jitter)
