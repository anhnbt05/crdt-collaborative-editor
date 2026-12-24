"""Provider-neutral model messages. Vendor continuation data stays opaque to the agent."""

from collections.abc import AsyncIterator
from dataclasses import dataclass, field
from typing import Protocol


@dataclass(frozen=True)
class ImageAttachment:
    mime_type: str
    data: bytes = field(repr=False)


@dataclass(frozen=True)
class UserMessage:
    text: str
    context: dict = field(default_factory=dict)
    image: ImageAttachment | None = None


@dataclass(frozen=True)
class ToolCall:
    name: str
    arguments: dict
    id: str | None = None


@dataclass(frozen=True)
class ToolResponse:
    name: str
    result: dict
    call_id: str | None = None


@dataclass(frozen=True)
class ToolMessage:
    responses: list[ToolResponse]


@dataclass
class ModelTurn:
    text: str = ""
    calls: list[ToolCall] = field(default_factory=list)
    input_tokens: int = 0
    output_tokens: int = 0
    # The adapter owns this object; the agent only carries it to the next turn.
    provider_data: object | None = field(default=None, repr=False)


ConversationMessage = UserMessage | ModelTurn | ToolMessage


@dataclass(frozen=True)
class ModelChunk:
    delta: str = ""
    turn: ModelTurn | None = None


@dataclass(frozen=True)
class ToolDefinition:
    name: str
    description: str
    parameters: dict
    read_only: bool = False


class LanguageModel(Protocol):
    async def generate(
        self, contents: list[ConversationMessage], instruction: str, *, use_tools: bool
    ) -> ModelTurn: ...

    def stream(
        self, contents: list[ConversationMessage], instruction: str, *, use_tools: bool
    ) -> AsyncIterator[ModelChunk]: ...

    async def close(self) -> None: ...
