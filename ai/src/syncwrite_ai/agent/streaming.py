from collections.abc import AsyncIterator
from contextlib import aclosing
from dataclasses import dataclass

from ..core.config import Settings
from ..core.errors import ServiceError
from ..prompts.agent import SYSTEM_V2
from ..prompts.finalization import FINALIZE_V1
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
from .tool_loop import ToolLoopGuard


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
        context = {"web_search_available": bool(executor and executor.context.web_search)}
        if request.document_id:
            document = await executor.backend.get_document(request.document_id)
            context["document_id"] = request.document_id
            context["current_document"] = document.model_dump(exclude={"text"})
        contents.append(UserMessage(request.messages[-1].content, context=context, image=image))
        result = ChatResult()
        guard = ToolLoopGuard()
        stop_reason = None
        for step in range(self.settings.max_model_calls):
            turn = None
            has_turn_text = False
            finalizing = result.model_calls > 0 and (
                step == self.settings.max_model_calls - 1
                or result.tool_calls >= self.settings.max_tool_calls
                or stop_reason is not None
            )
            instruction = SYSTEM_V2 if executor else LOCAL_V1
            if finalizing:
                instruction += FINALIZE_V1
            use_tools = executor is not None and not finalizing
            async with aclosing(
                self.model.stream(contents, instruction, use_tools=use_tools)
            ) as chunks:
                async for chunk in chunks:
                    if chunk.delta:
                        if result.text and not has_turn_text:
                            result.text += "\n\n"
                            yield AgentEvent("delta", {"text": "\n\n"})
                        has_turn_text = True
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
                    if not finalizing:
                        raise ServiceError("gemini_returned_no_text", 502)
                    result.status = "limit_reached"
                    result.message_code = stop_reason or "model_call_limit"
                yield AgentEvent("result", result.model_dump())
                return
            if executor is None:
                raise ServiceError("document_tools_require_backend_auth", 403)
            if not use_tools:
                result.status = "limit_reached"
                result.message_code = stop_reason or "model_call_limit"
                break
            contents.append(turn)
            if len(turn.calls) + result.tool_calls > self.settings.max_tool_calls:
                stop_reason = "tool_call_limit"
            elif guard.repeated(turn.calls):
                stop_reason = "tool_loop_detected"
            if stop_reason:
                result.status, result.message_code = "limit_reached", stop_reason
                contents.append(
                    ToolMessage(
                        [
                            ToolResponse(call.name, {"ok": False, "error": stop_reason}, call.id)
                            for call in turn.calls
                        ]
                    )
                )
                if request.response_mode == "direct":
                    break
                continue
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
                    if error.code == "document_changed":
                        for name in ("read_document", "read_document_sharing"):
                            guard.allow_retry(
                                name, {"document_id": call.arguments.get("document_id")}
                            )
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
            result.status = "limit_reached"
            result.message_code = stop_reason or "model_call_limit"
        yield AgentEvent("result", result.model_dump())
