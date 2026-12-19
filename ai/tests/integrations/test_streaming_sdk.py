import json

import httpx
from google import genai
from google.genai import types

from syncwrite_ai.agent.contracts import ImageAttachment, UserMessage
from syncwrite_ai.core.config import Settings
from syncwrite_ai.integrations.gemini import GeminiModel


async def test_real_sdk_streams_deltas_and_uses_final_cumulative_usage():
    def response(request):
        parts = json.loads(request.content)["contents"][0]["parts"]
        image = parts[0]["inlineData"]
        assert image.get("mimeType", image.get("mime_type")) == "image/png"
        assert image["data"] == "YWJj"
        assert parts[1]["text"] == "Hi"
        chunks = [
            {
                "candidates": [
                    {"content": {"role": "model", "parts": [{"text": "Hidden", "thought": True}]}}
                ]
            },
            {"candidates": [{"content": {"role": "model", "parts": [{"text": "Xin "}]}}]},
            {
                "candidates": [
                    {
                        "content": {"role": "model", "parts": [{"text": "chào"}]},
                        "finishReason": "STOP",
                    }
                ],
                "usageMetadata": {
                    "promptTokenCount": 10,
                    "candidatesTokenCount": 3,
                    "thoughtsTokenCount": 2,
                },
            },
        ]
        return httpx.Response(
            200,
            headers={"Content-Type": "text/event-stream"},
            text="".join(f"data: {json.dumps(chunk)}\n\n" for chunk in chunks),
        )

    async with httpx.AsyncClient(transport=httpx.MockTransport(response)) as http:
        model = GeminiModel(Settings(_env_file=None))
        model.settings = Settings(_env_file=None, gemini_model="test-model")
        model.client = genai.Client(
            api_key="test-only",
            http_options=types.HttpOptions(
                httpx_async_client=http, retry_options=types.HttpRetryOptions(attempts=1)
            ),
        )
        try:
            chunks = [
                chunk
                async for chunk in model.stream(
                    [UserMessage("Hi", image=ImageAttachment("image/png", b"abc"))],
                    "English",
                    use_tools=False,
                )
            ]
            assert [chunk.delta for chunk in chunks if chunk.delta] == ["Xin ", "chào"]
            assert chunks[-1].turn.text == "Xin chào"
            assert chunks[-1].turn.input_tokens == 10
            assert chunks[-1].turn.output_tokens == 5
        finally:
            await model.close()
