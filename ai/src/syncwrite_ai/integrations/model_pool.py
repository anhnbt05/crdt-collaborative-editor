"""Process-local round robin and bounded failover; no extra SDK retries."""

import time

from ..core.config import Settings
from ..core.errors import ServiceError


class ModelPool:
    def __init__(self, settings: Settings):
        self.settings = settings
        self.cursor = 0
        self.unavailable_until: dict[str, float] = {}

    def ready(self, model: str) -> bool:
        return self.unavailable_until.get(model, 0) <= time.monotonic()

    def next_ready_delay(self, pinned: str | None = None) -> float:
        models = (
            [pinned]
            if pinned
            else [
                *self.settings.primary_models,
                self.settings.gemini_fallback_model,
            ]
        )
        delays = [
            max(0, self.unavailable_until.get(model, 0) - time.monotonic())
            for model in models
            if model
        ]
        return min(delays, default=0)

    def candidates(self, pinned: str | None = None, *, advance: bool = True) -> list[str]:
        # Tool continuations carry opaque, model-specific thought signatures.
        # Never replay them into a different model or re-run earlier tools.
        if pinned:
            if self.ready(pinned):
                return [pinned]
            raise ServiceError(
                "gemini_rate_limited",
                429,
                retry_after=self.next_ready_delay(pinned),
            )
        primaries = self.settings.primary_models
        if not primaries:
            raise ServiceError("gemini_not_configured", 503)
        now = time.monotonic()
        ready = [name for name in primaries if self.unavailable_until.get(name, 0) <= now]
        offset = self.cursor % len(ready) if ready else 0
        if advance:
            self.cursor += 1
        ordered = ready[offset:] + ready[:offset]
        fallback = self.settings.gemini_fallback_model
        if fallback and fallback not in ordered and self.unavailable_until.get(fallback, 0) <= now:
            ordered.append(fallback)
        if not ordered:
            raise ServiceError(
                "gemini_rate_limited",
                429,
                retry_after=self.next_ready_delay(),
            )
        return ordered

    def failed(self, model: str, error: ServiceError) -> bool:
        if error.code not in {
            "gemini_rate_limited",
            "gemini_quota_unavailable",
            "gemini_model_not_found",
            "gemini_overloaded",
            "gemini_server_error",
            "gemini_timeout",
            "gemini_unavailable",
        }:
            return False
        delay = error.retry_after
        self.defer(model, delay if delay is not None else self.settings.model_cooldown_seconds)
        return True

    def defer(self, model: str, seconds: float) -> None:
        self.unavailable_until[model] = max(
            self.unavailable_until.get(model, 0), time.monotonic() + seconds
        )
