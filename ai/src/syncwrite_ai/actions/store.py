"""Write proposals are held server-side and consumed only by a separate human API request."""

import asyncio
import secrets
import time
from copy import deepcopy
from dataclasses import dataclass
from typing import Literal

from ..core.errors import ServiceError


@dataclass(frozen=True)
class PendingAction:
    id: str
    user_id: str
    kind: Literal["create", "update", "delete", "share"]
    payload: dict
    expires_at: float
    preview: dict

    def public(self) -> dict:
        return {
            "id": self.id,
            "kind": self.kind,
            "payload": deepcopy(self.payload),
            "expires_at": self.expires_at,
            "preview": deepcopy(self.preview),
        }


class ActionStore:
    # Intentionally one process for this starter. A shared transactional store is needed
    # before multiple workers, so approval and single-use semantics stay consistent.
    def __init__(self, ttl_seconds: int = 300, max_entries: int = 256):
        self._items: dict[str, PendingAction] = {}
        self._lock = asyncio.Lock()
        self.ttl_seconds = ttl_seconds
        self.max_entries = max_entries

    async def propose(
        self, user_id: str, kind, payload: dict, preview: dict | None = None
    ) -> PendingAction:
        async with self._lock:
            now = time.time()
            self._items = {key: item for key, item in self._items.items() if item.expires_at > now}
            if len(self._items) >= self.max_entries:
                raise ServiceError("too_many_pending_actions", 429)
            action = PendingAction(
                secrets.token_urlsafe(24),
                user_id,
                kind,
                deepcopy(payload),
                now + self.ttl_seconds,
                deepcopy(preview or {}),
            )
            self._items[action.id] = action
            return action

    async def consume(self, action_id: str, user_id: str) -> PendingAction:
        async with self._lock:
            action = self._items.get(action_id)
            if not action or action.expires_at <= time.time():
                self._items.pop(action_id, None)
                raise ServiceError("action_missing_or_expired", 404)
            if action.user_id != user_id:
                raise ServiceError("action_access_denied", 403)
            return self._items.pop(action_id)
