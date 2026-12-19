from collections.abc import AsyncIterator
from contextlib import aclosing
from dataclasses import dataclass

from ..core.config import Settings
from ..core.errors import ServiceError
from ..prompts.agent import SYSTEM_V2
from ..prompts.local import LOCAL_V1
from ..tools.executor import ToolExecutor
from .contracts import (
    ConversationMessage,
    ImageAttachment,
    LanguageModel,
    ModelTurn,
    ToolMessage,
    ToolResponse,
    UserMessage,
)
from .schemas import ChatRequest, ChatResult


@dataclass(frozen=True)
class AgentEvent:
    kind: str
    data: dict


class StreamingAgent:
    def __init__(self, model: LanguageModel, settings: Settings):
        self.model, self.settings = model, settings

    async def run(
        self,
        request: ChatRequest,
        executor: ToolExecutor | None,
        *,
        image: ImageAttachment | None = None,
    ) -> AsyncIterator[AgentEvent]:
        if request.document_id and executor is None:
            raise ServiceError("document_tools_require_backend_auth", 403)
        contents: list[ConversationMessage] = [
            UserMessage(message.content)
            if message.role == "user"
            else ModelTurn(text=message.content)
            for message in request.messages[:-1]
        ]
        context = {}
        if request.document_id:
            await executor.backend.get_document(request.document_id)
            context["document_id"] = request.document_id
        contents.append(UserMessage(request.messages[-1].content, context=context, image=image))
        result = ChatResult()
        for _ in range(self.settings.max_model_calls):
            turn = None
            async with aclosing(
                self.model.stream(
                    contents, SYSTEM_V2 if executor else LOCAL_V1, use_tools=executor is not None
                )
            ) as chunks:
                async for chunk in chunks:
                    if chunk.delta:
                        result.text += chunk.delta
                        if len(result.text) > 32000:
                            raise ServiceError("response_too_large", 413)
                        yield AgentEvent("delta", {"text": chunk.delta})
                    if chunk.turn:
                        turn = chunk.turn
            if turn is None:
                raise ServiceError("gemini_stream_incomplete", 502)
            result.model_calls += 1
            result.usage.input_tokens += turn.input_tokens
            result.usage.output_tokens += turn.output_tokens
            if not turn.calls:
                if not result.text.strip():
                    raise ServiceError("gemini_returned_no_text", 502)
                yield AgentEvent("result", result.model_dump())
                return
            if executor is None:
                raise ServiceError("document_tools_require_backend_auth", 403)
            if len(turn.calls) + result.tool_calls > self.settings.max_tool_calls:
                result.status, result.message_code = "limit_reached", "tool_call_limit"
                break
            contents.append(turn)
            responses = []
            for call in turn.calls:
                result.tool_calls += 1
                yield AgentEvent("tool", {"name": call.name})
                try:
                    data = await executor.run(call.name, call.arguments)
                    outcome = {"ok": True, "data": data}
                    if "pending_action" in data:
                        result.pending_actions.append(data["pending_action"])
                    result.sources.extend(data.get("sources", []))
                except ServiceError as error:
                    if error.status == 401 or error.status >= 500:
                        raise
                    outcome = {"ok": False, "error": error.code}
                result.tool_results.append({"tool": call.name, **outcome})
                responses.append(ToolResponse(call.name, outcome, call.id))
            contents.append(ToolMessage(responses))
            if result.pending_actions:
                result.status, result.message_code = (
                    "awaiting_confirmation",
                    "confirmation_required",
                )
                break
            if request.response_mode == "direct":
                result.message_code = "tool_results_ready"
                break
        else:
            result.status, result.message_code = "limit_reached", "model_call_limit"
        yield AgentEvent("result", result.model_dump())
