"""User identity and document data returned by the authenticated backend."""

from typing import Literal

from pydantic import Field

from .validation import StrictModel


class Session(StrictModel):
    user_id: str = Field(min_length=1, max_length=200)
    can_create_documents: bool = False


class DocumentSummary(StrictModel):
    id: str = Field(min_length=1, max_length=200)
    title: str = Field(max_length=300)
    revision: str = Field(min_length=1, max_length=200, pattern=r"^[A-Za-z0-9_-]+$")
    role: Literal["owner", "editor", "viewer"]


class Document(DocumentSummary):
    text: str = Field(max_length=100000)


class DocumentList(StrictModel):
    documents: list[DocumentSummary] = Field(max_length=20)
    has_more: bool = False
