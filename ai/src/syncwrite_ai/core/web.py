"""Public search contracts; no document credentials or HTTP dependencies."""

import re
from typing import Literal, Protocol
from urllib.parse import urlsplit

from pydantic import Field, field_validator

from .validation import StrictModel


class WebSource(StrictModel):
    kind: Literal["web"] = "web"
    title: str = Field(min_length=1, max_length=200)
    url: str = Field(min_length=1, max_length=2048)

    @field_validator("url")
    @classmethod
    def public_url(cls, value: str) -> str:
        parsed = urlsplit(value)
        host = parsed.hostname or ""
        if (
            parsed.scheme not in {"http", "https"}
            or parsed.username is not None
            or parsed.password is not None
            or "\\" in value
            or not re.fullmatch(r"[a-z\d-]+(?:\.[a-z\d-]+)*\.[a-z][a-z\d-]*", host, re.I)
            or host.endswith((".localhost", ".local", ".internal"))
            or any(character.isspace() or ord(character) < 32 for character in value)
        ):
            raise ValueError("Expected a public HTTP URL")
        return value


class WebSearchHit(WebSource):
    snippet: str = Field(min_length=1, max_length=600)


class WebSearch(Protocol):
    async def search(self, query: str) -> list[WebSearchHit]: ...
