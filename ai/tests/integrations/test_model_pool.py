"""Routing tests with SDK stand-ins: no credentials, network or generation charges."""

import asyncio
from contextlib import aclosing
from types import SimpleNamespace
from unittest.mock import AsyncMock

import pytest
from google.genai import errors, types
from pydantic import ValidationError

from syncwrite_ai.agent.contracts import ToolMessage, ToolResponse, UserMessage
from syncwrite_ai.core.config import Settings
from syncwrite_ai.core.errors import ServiceError
from syncwrite_ai.integrations.gemini import GeminiModel
from syncwrite_ai.integrations.model_pool import ModelPool


def settings(**kwargs):
    return Settings(
        _env_file=None,
        gemini_api_key="test-only",
        gemini_models=["primary-a", "primary-b", "primary-c"],
        gemini_fallback_model="last",
        **kwargs,
    )


def response(parts=None):
    return types.GenerateContentResponse(
        candidates=[
            types.Candidate(
                content=types.Content(role="model", parts=parts or [types.Part(text="OK")]),
                finish_reason=types.FinishReason.STOP,
            )
        ]
    )


def failure(code):
    return errors.APIError(code, {"error": {"code": code, "message": "private details"}})


def adapter(monkeypatch, *, generate=None, stream=None):
    client = SimpleNamespace(
        aio=SimpleNamespace(
            models=SimpleNamespace(generate_content=generate, generate_content_stream=stream),
            aclose=AsyncMock(),
        )
    )
    monkeypatch.setattr("syncwrite_ai.integrations.gemini.genai.Client", lambda **_: client)
    return GeminiModel(settings())


async def test_concurrent_requests_distribute_evenly_without_using_last_resort(monkeypatch):
    generate = AsyncMock(return_value=response())
    model = adapter(monkeypatch, generate=generate)
    await asyncio.gather(*(model.generate([], "", use_tools=False) for _ in range(9)))
    assert [call.kwargs["model"] for call in generate.call_args_list] == [
        "primary-a",
        "primary-b",
        "primary-c",
    ] * 3


async def test_failover_tries_each_primary_once_then_last_resort(monkeypatch):
    generate = AsyncMock(side_effect=[failure(429), failure(503), failure(500), response()])
    model = adapter(monkeypatch, generate=generate)
    assert (await model.generate([], "", use_tools=False)).text == "OK"
    assert [call.kwargs["model"] for call in generate.call_args_list] == [
        "primary-a",
        "primary-b",
        "primary-c",
        "last",
    ]


async def test_requests_stay_balanced_among_healthy_primaries_during_cooldown(monkeypatch):
    generate = AsyncMock(return_value=response())
    model = adapter(monkeypatch, generate=generate)
    model.pool.failed("primary-a", ServiceError("gemini_rate_limited", 429))
    await asyncio.gather(*(model.generate([], "", use_tools=False) for _ in range(6)))
    selected = [call.kwargs["model"] for call in generate.call_args_list]
    assert selected.count("primary-b") == 3
    assert selected.count("primary-c") == 3


@pytest.mark.parametrize("code", [400, 401, 403])
async def test_request_and_credential_errors_do_not_fan_out(monkeypatch, code):
    generate = AsyncMock(side_effect=failure(code))
    model = adapter(monkeypatch, generate=generate)
    with pytest.raises(ServiceError):
        await model.generate([], "", use_tools=False)
    assert generate.await_count == 1


def test_cooldown_skips_failed_models_and_recovers_without_sleep(monkeypatch):
    now = [100.0]
    monkeypatch.setattr("syncwrite_ai.integrations.model_pool.time.monotonic", lambda: now[0])
    pool = ModelPool(settings())
    for name in ["primary-a", "primary-b", "primary-c", "last"]:
        assert pool.failed(name, ServiceError("gemini_rate_limited", 429))
    with pytest.raises(ServiceError, match="gemini_rate_limited"):
        pool.candidates()
    now[0] += 61
    assert set(pool.candidates()) == {"primary-a", "primary-b", "primary-c", "last"}


async def test_continuation_pins_model_and_never_replays_tools_into_fallback(monkeypatch):
    part = types.Part(
        function_call=types.FunctionCall(name="read_document", args={}, id="call-1"),
        thought_signature=b"opaque",
    )
    generate = AsyncMock(side_effect=[response([part]), response(), failure(503)])
    model = adapter(monkeypatch, generate=generate)
    question = UserMessage("Read it")
    first = await model.generate([question], "", use_tools=True)
    await model.generate([], "another request", use_tools=False)
    with pytest.raises(ServiceError, match="gemini_overloaded"):
        await model.generate(
            [question, first, ToolMessage([ToolResponse("read_document", {}, "call-1")])],
            "",
            use_tools=True,
        )
    assert [call.kwargs["model"] for call in generate.call_args_list] == [
        "primary-a",
        "primary-b",
        "primary-a",
    ]
    assert generate.call_args.kwargs["contents"][1].parts[0].thought_signature == b"opaque"


@pytest.mark.parametrize("partial", [False, True])
async def test_stream_switches_only_before_any_visible_output(monkeypatch, partial):
    closed = []

    async def broken():
        try:
            if partial:
                yield response()
            raise failure(429)
        finally:
            closed.append(True)

    async def complete():
        yield response()

    completed = complete()
    stream = AsyncMock(side_effect=[broken(), completed])
    model = adapter(monkeypatch, stream=stream)
    seen = []
    try:
        async for chunk in model.stream([], "", use_tools=False):
            seen.append(chunk)
    except ServiceError as error:
        assert partial and error.code == "gemini_rate_limited"
    assert stream.await_count == (1 if partial else 2)
    assert [chunk.delta for chunk in seen if chunk.delta] == ["OK"]
    assert bool(seen[-1].turn) is not partial
    assert closed == [True]
    # Close the unconsumed mock iterator in the no-fallback case as well.
    await completed.aclose()


async def test_cancel_closes_upstream_without_starting_another_model(monkeypatch):
    closed = []

    async def upstream():
        try:
            yield response()
            yield response()
        finally:
            closed.append(True)

    stream = AsyncMock(return_value=upstream())
    model = adapter(monkeypatch, stream=stream)
    async with aclosing(model.stream([], "", use_tools=False)) as chunks:
        await anext(chunks)
    assert closed == [True]
    assert stream.await_count == 1


def test_pool_configuration_deduplicates_and_rejects_live_models():
    assert Settings(_env_file=None, gemini_models=[" a ", "a"]).primary_models == ["a"]
    for values in [[""], ["gemini-3.1-flash-live-preview"]]:
        with pytest.raises(ValidationError):
            Settings(_env_file=None, gemini_models=values)


async def test_retry_info_is_honored_and_exhaustion_is_bounded(monkeypatch):
    now = [100.0]
    monkeypatch.setattr("syncwrite_ai.integrations.model_pool.time.monotonic", lambda: now[0])
    error = errors.APIError(
        429,
        {
            "error": {
                "code": 429,
                "details": [
                    {"@type": "type.googleapis.com/google.rpc.RetryInfo", "retryDelay": "120s"}
                ],
            }
        },
    )
    generate = AsyncMock(side_effect=error)
    model = adapter(monkeypatch, generate=generate)
    with pytest.raises(ServiceError, match="gemini_rate_limited"):
        await model.generate([], "", use_tools=False)
    assert generate.await_count == 4
    now[0] += 61
    with pytest.raises(ServiceError, match="gemini_rate_limited"):
        await model.generate([], "", use_tools=False)
    assert generate.await_count == 4
    now[0] += 60
    assert len(model.pool.candidates()) == 4


async def test_timeout_and_missing_model_can_fail_over(monkeypatch):
    generate = AsyncMock(side_effect=[TimeoutError(), failure(404), response()])
    model = adapter(monkeypatch, generate=generate)
    assert (await model.generate([], "", use_tools=False)).text == "OK"
    assert generate.await_count == 3
