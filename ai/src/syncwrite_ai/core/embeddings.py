"""Internal embedding contract, independent of transport and provider SDK."""

from typing import Literal, Protocol

from pydantic import Field

from .validation import StrictModel


class EmbeddingRequest(StrictModel):
    model: str = Field(min_length=1, max_length=100, pattern=r"^[A-Za-z0-9._-]+$")
    text: str = Field(min_length=1, max_length=1200)
    task: Literal["document", "query"]
    title: str | None = Field(default=None, max_length=300)


class EmbeddingProvider(Protocol):
    async def embed(self, request: EmbeddingRequest) -> list[float]: ...

    async def close(self) -> None: ...
