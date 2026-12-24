from dataclasses import dataclass
from typing import Literal

from pydantic import Field

from ..core.validation import StrictModel
from ..core.web import WebSource


class HistoryMessage(StrictModel):
    role: Literal["user", "assistant"]
    content: str
    document_ids: list[str] = Field(default_factory=list)
    web_sources: list[WebSource] = Field(default_factory=list, max_length=5)


class Conversation(StrictModel):
    id: str
    messages: list[HistoryMessage] = Field(default_factory=list)
    version: int = 0
    context_limited: bool = False


class ConversationView(StrictModel):
    id: str
    messages: list[HistoryMessage]
    version: int
    context_limited: bool


@dataclass(frozen=True)
class ConversationLease:
    key: str
    raw: str
    lock: str
    token: str
    conversation: Conversation
