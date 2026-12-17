from dataclasses import dataclass
from typing import Literal

from pydantic import Field

from ..core.validation import StrictModel


class HistoryMessage(StrictModel):
    role: Literal["user", "assistant"]
    content: str
    document_ids: list[str] = Field(default_factory=list)


class Conversation(StrictModel):
    id: str
    messages: list[HistoryMessage] = Field(default_factory=list)
    version: int = 0


@dataclass(frozen=True)
class ConversationLease:
    key: str
    raw: str
    lock: str
    token: str
    conversation: Conversation


class SendMessage(StrictModel):
    content: str = Field(min_length=1, max_length=8000)
    document_id: str | None = Field(default=None, min_length=1, max_length=200)
