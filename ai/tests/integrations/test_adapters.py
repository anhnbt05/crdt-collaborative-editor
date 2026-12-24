"""External adapter contracts, exercised without sending real network requests."""

import json
from types import SimpleNamespace
from unittest.mock import AsyncMock

import httpx
import pytest
from google import genai
from google.genai import errors, types
from pydantic import ValidationError

from syncwrite_ai.agent.contracts import ToolMessage, ToolResponse, UserMessage
from syncwrite_ai.core.config import Settings
from syncwrite_ai.core.errors import ServiceError
from syncwrite_ai.integrations.backend import BackendClient
from syncwrite_ai.integrations.gemini import GeminiModel
from syncwrite_ai.tools.registry import TOOLS


def fake_sdk(monkeypatch, response=None, error=None):
    generate = AsyncMock(return_value=response, side_effect=error)
    client = SimpleNamespace(
        aio=SimpleNamespace(
            models=SimpleNamespace(generate_content=generate),
            aclose=AsyncMock(),
        )
    )
    factory = {}

    def create_client(**kwargs):
        factory.update(kwargs)
        return client

    monkeypatch.setattr("syncwrite_ai.integrations.gemini.genai.Client", create_client)
    return generate, factory


def configured():
    return Settings(_env_file=None, gemini_api_key="test-only-not-real", gemini_model="test-model")


async def test_real_sdk_serializes_tool_contract_through_mock_http():
    requests = []

    def respond(request):
        requests.append(request)
        return httpx.Response(
            200,
            json={
                "candidates": [
                    {
                        "content": {"role": "model", "parts": [{"text": "Xin chào"}]},
                        "finishReason": "STOP",
                    }
                ],
                "usageMetadata": {"promptTokenCount": 10, "candidatesTokenCount": 3},
            },
        )

    async with httpx.AsyncClient(transport=httpx.MockTransport(respond)) as http:
        model = GeminiModel(configured(), tools=[tool.definition() for tool in TOOLS])
        model.client = genai.Client(
            api_key="test-only-not-real",
            http_options=types.HttpOptions(
                httpx_async_client=http,
                retry_options=types.HttpRetryOptions(attempts=1),
            ),
        )
        try:
            response = await model.generate([UserMessage("Chào")], "Instructions", use_tools=True)
            assert response.text == "Xin chào"
            assert len(requests) == 1
            payload = json.loads(requests[0].content)
            assert len(payload["tools"][0]["functionDeclarations"]) == len(TOOLS)
            assert "propose_update_document" in json.dumps(payload)
        finally:
            await model.close()


async def test_real_sdk_round_trip_preserves_thought_signature_and_call_id():
    requests = []
    signature = "c2lnbmF0dXJl"

    def respond(request):
        requests.append(request)
        parts = (
            [
                {
                    "functionCall": {"name": "list_documents", "args": {}, "id": "call-1"},
                    "thoughtSignature": signature,
                }
            ]
            if len(requests) == 1
            else [{"text": "Here are your documents."}]
        )
        return httpx.Response(
            200,
            json={
                "candidates": [
                    {
                        "content": {"role": "model", "parts": parts},
                        "finishReason": "STOP",
                    }
                ]
            },
        )

    async with httpx.AsyncClient(transport=httpx.MockTransport(respond)) as http:
        model = GeminiModel(configured(), tools=[tool.definition() for tool in TOOLS])
        model.client = genai.Client(
            api_key="test-only-not-real",
            http_options=types.HttpOptions(
                httpx_async_client=http,
                retry_options=types.HttpRetryOptions(attempts=1),
            ),
        )
        try:
            question = UserMessage("List my documents.", context={"document_id": "doc-1"})
            first = await model.generate([question], "Instructions", use_tools=True)
            followup = ToolMessage([ToolResponse("list_documents", {"documents": []}, "call-1")])
            await model.generate([question, first, followup], "Instructions", use_tools=True)
            payload = json.loads(requests[1].content)
            assert payload["contents"][0]["parts"][-1]["text"] == question.text
            assert payload["contents"][1]["parts"][0]["thoughtSignature"] == signature
            assert payload["contents"][2]["parts"][0]["functionResponse"]["id"] == "call-1"
        finally:
            await model.close()


async def test_sdk_manual_tools_disables_hidden_retries_and_continuation(monkeypatch):
    response = types.GenerateContentResponse(
        candidates=[
            types.Candidate(
                content=types.Content(
                    role="model",
                    parts=[types.Part.from_text(text="Đề xuất")],
                ),
                finish_reason=types.FinishReason.STOP,
            )
        ],
        usage_metadata={
            "prompt_token_count": 12,
            "candidates_token_count": 5,
            "thoughts_token_count": 3,
        },
    )
    generate, factory = fake_sdk(monkeypatch, response=response)
    model = GeminiModel(configured(), tools=[tool.definition() for tool in TOOLS])
    result = await model.generate([UserMessage("Viết giúp mình")], "Instructions", use_tools=True)
    config = generate.call_args.kwargs["config"]
    assert config.automatic_function_calling.disable is True
    assert config.automatic_continuation is False
    assert config.store is False
    assert factory["http_options"].retry_options.attempts == 1
    declarations = config.tools[0].function_declarations
    assert len(declarations) == len(TOOLS)
    assert {"read_document_sharing", "propose_document_sharing"} <= {
        declaration.name for declaration in declarations
    }
    assert "confirm_action" not in {declaration.name for declaration in declarations}
    assert result.text == "Đề xuất"
    assert result.input_tokens == 12
    assert result.output_tokens == 8
    await model.close()


async def test_sdk_errors_are_sanitized_and_unconfigured_calls_do_not_hit_network(monkeypatch):
    with pytest.raises(ServiceError, match="gemini_not_configured"):
        await GeminiModel(Settings(_env_file=None)).generate([], "", use_tools=False)
    generate, _ = fake_sdk(monkeypatch, error=RuntimeError("private token and document context"))
    with pytest.raises(ServiceError, match="gemini_unavailable"):
        await GeminiModel(configured()).generate([], "", use_tools=False)
    assert generate.call_count == 1


@pytest.mark.parametrize(
    "failure,status",
    [
        (TimeoutError("private context"), 504),
        (errors.APIError(429, {"error": {"code": 429, "message": "private context"}}), 429),
    ],
)
async def test_sdk_timeout_and_quota_errors(monkeypatch, failure, status):
    fake_sdk(monkeypatch, error=failure)
    with pytest.raises(ServiceError) as caught:
        await GeminiModel(configured()).generate([], "", use_tools=False)
    assert caught.value.status == status
    assert "private" not in caught.value.code


async def test_sdk_does_not_accept_truncated_text(monkeypatch):
    fake_sdk(
        monkeypatch,
        response=types.GenerateContentResponse(
            candidates=[
                types.Candidate(
                    content=types.Content(
                        role="model", parts=[types.Part.from_text(text="Partial")]
                    ),
                    finish_reason=types.FinishReason.MAX_TOKENS,
                )
            ]
        ),
    )
    with pytest.raises(ServiceError, match="incomplete_or_blocked"):
        await GeminiModel(configured()).generate([], "", use_tools=False)


async def test_backend_redirects_and_error_payloads_not_forwarded():
    async with httpx.AsyncClient(
        base_url="http://backend.test",
        transport=httpx.MockTransport(
            lambda _: httpx.Response(302, headers={"Location": "https://other.test"})
        ),
    ) as client:
        with pytest.raises(ServiceError, match="backend_unavailable"):
            await BackendClient(client, "private-token").session()


@pytest.mark.parametrize(
    "url",
    [
        "http://remote.test",
        "https://user:password@backend.test",
        "https://backend.test/path",
        "https://backend.test?secret=value",
    ],
)
def test_backend_origin_configuration_is_restricted(url):
    with pytest.raises(ValidationError):
        Settings(_env_file=None, backend_url=url)
