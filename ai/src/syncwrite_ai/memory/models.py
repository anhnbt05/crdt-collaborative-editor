from base64 import b64decode
from dataclasses import dataclass
from typing import Literal

from pydantic import Field

from ..agent.contracts import ImageAttachment
from ..core.errors import ServiceError
from ..core.validation import StrictModel

MAX_IMAGE_BYTES = 5 * 1024 * 1024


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
    image: str | None = Field(default=None, repr=False)

    def attachment(self) -> ImageAttachment | None:
        if self.image is None:
            return None
        prefix, _, payload = self.image.partition(",")
        try:
            data = b64decode(payload, validate=True)
        except ValueError as error:
            raise ServiceError("invalid_image", 422) from error
        if len(data) > MAX_IMAGE_BYTES:
            raise ServiceError("body_too_large", 413)
        if data.startswith(b"\x89PNG\r\n\x1a\n"):
            mime = "image/png"
        elif data.startswith(b"\xff\xd8\xff"):
            mime = "image/jpeg"
        elif data.startswith(b"RIFF") and data[8:12] == b"WEBP":
            mime = "image/webp"
        else:
            raise ServiceError("invalid_image", 422)
        if prefix != f"data:{mime};base64":
            raise ServiceError("invalid_image", 422)
        return ImageAttachment(mime, data)
