"""JSON compatibility wrapper around the same orchestration used by streamed chat."""

from contextlib import aclosing

from ..core.errors import ServiceError
from ..tools.executor import ToolExecutor
from .schemas import ChatRequest, ChatResult
from .streaming import StreamingAgent


class DocumentAgent:
    def __init__(self, streaming: StreamingAgent):
        self.streaming = streaming

    async def chat(self, request: ChatRequest, executor: ToolExecutor | None) -> ChatResult:
        async with aclosing(self.streaming.run(request, executor)) as events:
            async for event in events:
                if event.kind == "result":
                    return ChatResult.model_validate(event.data)
        raise ServiceError("gemini_stream_incomplete", 502)
