"""Select bounded model context and report when earlier details may be missing."""

from dataclasses import dataclass

from ..agent.schemas import Message
from .models import Conversation


@dataclass(frozen=True)
class SelectedContext:
    messages: list[Message]
    limited: bool


class ContextWindow:
    max_messages = 14
    max_message_characters = 8000
    max_characters = 24000

    def select(self, conversation: Conversation, content: str = "") -> SelectedContext:
        history = [item for item in conversation.messages if item.content]
        recent = history[-self.max_messages :]
        limited = conversation.context_limited or len(recent) < len(history)
        messages = []
        for item in recent:
            text = item.content[-self.max_message_characters :]
            limited = limited or len(text) < len(item.content)
            messages.append(Message(role=item.role, content=text))
        while messages and sum(len(item.content) for item in messages) + len(content) > (
            self.max_characters
        ):
            messages = messages[2:]
            limited = True
        if content:
            messages.append(Message(role="user", content=content))
        return SelectedContext(messages, limited)
