"""Validated search passages returned by the permission-owning editor backend."""

from typing import Literal

from pydantic import Field

from .validation import StrictModel


class SearchSource(StrictModel):
    document_id: str = Field(min_length=1, max_length=200)
    title: str = Field(max_length=300)
    revision: str = Field(min_length=1, max_length=200, pattern=r"^[A-Za-z0-9_-]+$")
    start: int = Field(ge=0, le=100000)
    text: str = Field(min_length=1, max_length=1200)


class SearchResult(StrictModel):
    sources: list[SearchSource] = Field(max_length=5)
    coverage: Literal["indexed_accessible_documents"]
    retrieval: Literal["hybrid", "lexical"]
    degraded: bool
    indexing_pending: bool
