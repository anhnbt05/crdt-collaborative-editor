from typing import Literal

from pydantic import Field, field_validator, model_validator

from ..core.validation import StrictModel


class NoArguments(StrictModel):
    pass


class CreateDocument(StrictModel):
    title: str = Field(min_length=1, max_length=80)
    text: str = Field(default="", max_length=16000)


class UpdateDocument(StrictModel):
    document_id: str = Field(min_length=1, max_length=200)
    expected_revision: str = Field(min_length=1, max_length=200, pattern=r"^[A-Za-z0-9_-]+$")
    title: str | None = Field(default=None, min_length=1, max_length=80)
    find_text: str | None = Field(default=None, min_length=1, max_length=16000)
    replacement: str | None = Field(default=None, max_length=16000)
    append_text: str | None = Field(default=None, min_length=1, max_length=16000)

    @model_validator(mode="after")
    def has_changes(self):
        if self.title is None and self.find_text is None and self.append_text is None:
            raise ValueError("Supply a title or a text replacement")
        if (self.find_text is None) != (self.replacement is None):
            raise ValueError("Supply both find_text and replacement")
        if self.find_text is not None and self.append_text is not None:
            raise ValueError("Choose replacement or append, not both")
        return self


class DeleteDocument(StrictModel):
    document_id: str = Field(min_length=1, max_length=200)
    expected_revision: str = Field(min_length=1, max_length=200, pattern=r"^[A-Za-z0-9_-]+$")


class ReadDocument(StrictModel):
    document_id: str = Field(min_length=1, max_length=200)


class SearchDocuments(StrictModel):
    query: str = Field(min_length=1, max_length=500, pattern=r"\S")


class SearchWeb(StrictModel):
    query: str = Field(min_length=1, max_length=500, pattern=r"\S")


class ShareDocument(StrictModel):
    document_id: str = Field(min_length=1, max_length=200)
    expected_revision: str = Field(min_length=1, max_length=200, pattern=r"^[A-Za-z0-9_-]+$")
    email: str = Field(min_length=3, max_length=254, pattern=r"^[^\s@]+@[^\s@]+\.[^\s@]+$")
    role: Literal["editor", "commenter", "viewer"] | None

    @field_validator("email")
    @classmethod
    def normalize_email(cls, value: str) -> str:
        return value.strip().lower()
