"""Detect a tool phase that repeats previous work instead of making progress."""

import json

from .contracts import ToolCall


class ToolLoopGuard:
    def __init__(self):
        self._attempted: set[tuple[str, str]] = set()

    def repeated(self, calls: list[ToolCall]) -> bool:
        keys = {
            (call.name, json.dumps(call.arguments, sort_keys=True, separators=(",", ":")))
            for call in calls
        }
        if keys <= self._attempted:
            return True
        self._attempted.update(keys)
        return False

    def allow_retry(self, name: str, arguments: dict) -> None:
        key = (name, json.dumps(arguments, sort_keys=True, separators=(",", ":")))
        self._attempted.discard(key)
