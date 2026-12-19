"""Gemini SDK adapter, including preservation of opaque thought signatures and tool IDs."""

import asyncio
import json
import logging
from collections.abc import AsyncIterator, Sequence
from contextlib import asynccontextmanager

from google import genai
from google.genai import errors, types

from ..agent.contracts import (
    ConversationMessage,
    ModelChunk,
    ModelTurn,
    ToolCall,
    ToolDefinition,
    ToolMessage,
    UserMessage,
)
from ..core.config import Settings
from ..core.errors import ServiceError
from .gemini_errors import provider_error

logger = logging.getLogger(__name__)


def _serialize_message(message: ConversationMessage) -> types.Content:
    if isinstance(message, UserMessage):
        parts = []
        if message.context:
            parts.append(
                types.Part.from_text(
                    text="Current document context (data): "
                    + json.dumps(message.context, ensure_ascii=False)
                )
            )
        if message.image:
            parts.append(
                types.Part.from_bytes(data=message.image.data, mime_type=message.image.mime_type)
            )
        parts.append(types.Part.from_text(text=message.text))
        return types.Content(role="user", parts=parts)
    if isinstance(message, ToolMessage):
        parts = []
        for response in message.responses:
            part = types.Part.from_function_response(name=response.name, response=response.result)
            part.function_response.id = response.call_id
            parts.append(part)
        return types.Content(role="user", parts=parts)
    if isinstance(message.provider_data, types.Content):
        # Returning the original object preserves vendor metadata exactly, without the
        # orchestration layer knowing how thought signatures are represented.
        return message.provider_data
    if message.calls:
        raise ServiceError("missing_model_continuation", 502)
    return types.Content(role="model", parts=[types.Part.from_text(text=message.text)])


class GeminiModel:
    def __init__(self, settings: Settings, *, tools: Sequence[ToolDefinition] = ()):
        self.settings = settings
        self._tools = tuple(tools)
        self.client = None
        if settings.gemini_api_key.get_secret_value() and settings.gemini_model:
            self.client = genai.Client(
                api_key=settings.gemini_api_key.get_secret_value(),
                http_options=types.HttpOptions(
                    timeout=int(settings.model_timeout_seconds * 1000),
                    retry_options=types.HttpRetryOptions(attempts=1),
                ),
            )

    async def close(self) -> None:
        if self.client:
            await self.client.aio.aclose()

    async def generate(
        self, contents: list[ConversationMessage], instruction: str, *, use_tools: bool
    ) -> ModelTurn:
        async with self._request_scope():
            response = await self.client.aio.models.generate_content(
                model=self.settings.gemini_model,
                contents=[_serialize_message(message) for message in contents],
                config=self._config(instruction, use_tools),
            )
        candidate = next(iter(response.candidates or []), None)
        if (
            not candidate
            or not candidate.content
            or candidate.finish_reason != types.FinishReason.STOP
        ):
            raise ServiceError("gemini_response_incomplete_or_blocked", 502)
        return self._turn(candidate.content, response.usage_metadata)

    def _config(self, instruction: str, use_tools: bool) -> types.GenerateContentConfig:
        declarations = (
            [
                types.FunctionDeclaration(
                    name=tool.name,
                    description=tool.description,
                    parameters_json_schema=tool.parameters,
                )
                for tool in self._tools
            ]
            if use_tools
            else []
        )
        return types.GenerateContentConfig(
            system_instruction=instruction,
            max_output_tokens=self.settings.max_output_tokens,
            tools=[types.Tool(function_declarations=declarations)] if declarations else None,
            automatic_function_calling=types.AutomaticFunctionCallingConfig(disable=True),
            automatic_continuation=False,
            store=False,
        )

    @asynccontextmanager
    async def _request_scope(self):
        if not self.client:
            raise ServiceError("gemini_not_configured", 503)
        try:
            async with asyncio.timeout(self.settings.model_timeout_seconds):
                yield
        except ServiceError:
            raise
        except TimeoutError as error:
            raise ServiceError("gemini_timeout", 504) from error
        except errors.APIError as error:
            logger.warning("Gemini generation request failed (HTTP %s)", error.code)
            raise provider_error(error.code, error.details) from error
        except Exception as error:
            raise ServiceError("gemini_unavailable", 502) from error

    @staticmethod
    def _turn(content: types.Content, usage) -> ModelTurn:
        parts = content.parts or []
        return ModelTurn(
            text="".join(part.text for part in parts if part.text and not part.thought),
            calls=[
                ToolCall(
                    part.function_call.name or "",
                    part.function_call.args or {},
                    part.function_call.id,
                )
                for part in parts
                if part.function_call
            ],
            input_tokens=(usage.prompt_token_count or 0) if usage else 0,
            output_tokens=((usage.candidates_token_count or 0) + (usage.thoughts_token_count or 0))
            if usage
            else 0,
            provider_data=content,
        )

    async def stream(
        self, contents: list[ConversationMessage], instruction: str, *, use_tools: bool
    ) -> AsyncIterator[ModelChunk]:
        parts, finish_reason, usage = [], None, None
        async with self._request_scope():
            stream = await self.client.aio.models.generate_content_stream(
                model=self.settings.gemini_model,
                contents=[_serialize_message(message) for message in contents],
                config=self._config(instruction, use_tools),
            )
            try:
                async for chunk in stream:
                    usage = chunk.usage_metadata or usage
                    candidate = next(iter(chunk.candidates or []), None)
                    if not candidate:
                        continue
                    finish_reason = candidate.finish_reason or finish_reason
                    for part in candidate.content.parts if candidate.content else []:
                        parts.append(part)
                        if part.text and not part.thought:
                            yield ModelChunk(delta=part.text)
            finally:
                await stream.aclose()
        if finish_reason != types.FinishReason.STOP:
            raise ServiceError("gemini_response_incomplete_or_blocked", 502)
        yield ModelChunk(turn=self._turn(types.Content(role="model", parts=parts), usage))
