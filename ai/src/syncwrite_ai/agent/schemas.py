"""Validated inputs and outputs of chat/drafting, reusable outside HTTP."""

from typing import Literal

from pydantic import Field, model_validator

from ..core.validation import StrictModel


class Message(StrictModel):
    role: Literal["user", "assistant"]
    content: str = Field(min_length=1, max_length=8000)


class ChatRequest(StrictModel):
    messages: list[Message] = Field(min_length=1, max_length=15)
    document_id: str | None = Field(default=None, min_length=1, max_length=200)
    response_mode: Literal["synthesized", "direct"] = "synthesized"

    @model_validator(mode="after")
    def valid_history(self):
        if self.messages[-1].role != "user":
            raise ValueError("End with a user message")
        if sum(len(message.content) for message in self.messages) > 24000:
            raise ValueError("Conversation exceeds 24000 characters")
        return self


class DraftRequest(StrictModel):
    instruction: str = Field(min_length=1, max_length=4000)
    text: str = Field(default="", max_length=16000)
    document_id: str | None = Field(default=None, min_length=1, max_length=200)


class TokenUsage(StrictModel):
    input_tokens: int = 0
    output_tokens: int = 0


class ChatResult(StrictModel):
    status: Literal["completed", "awaiting_confirmation", "limit_reached"] = "completed"
    text: str = ""
    # Machine codes are localized by the UI, never mixed into model-authored text.
    message_code: (
        Literal[
            "confirmation_required",
            "tool_results_ready",
            "model_call_limit",
            "tool_call_limit",
            "tool_loop_detected",
        ]
        | None
    ) = None
    model_calls: int = 0
    tool_calls: int = 0
    usage: TokenUsage = Field(default_factory=TokenUsage)
    tool_results: list[dict] = Field(default_factory=list)
    pending_actions: list[dict] = Field(default_factory=list)
    sources: list[dict] = Field(default_factory=list)


class DraftResult(StrictModel):
    text: str
    applied: bool = False
    document_id: str | None = None
    base_revision: str | None = None
    model_calls: int = 1
    usage: TokenUsage
