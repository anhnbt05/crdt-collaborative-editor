import json
from base64 import b64encode

import httpx
from conftest import FakeModel, text_turn

from syncwrite_ai.bootstrap import create_app
from syncwrite_ai.core.config import Settings

HEADERS = {"X-SyncWrite-AI": "1", "Origin": "http://127.0.0.1:5173"}


async def test_session_reports_startup_model_without_exposing_credentials(monkeypatch):
    settings = Settings(
        _env_file=None,
        access_mode="local",
        gemini_model="active-model",
        gemini_api_key="private-test-key",
    )
    app = create_app(settings, model=FakeModel())
    monkeypatch.setenv("GEMINI_MODEL", "next-startup-model")
    async with app.router.lifespan_context(app):
        async with httpx.AsyncClient(
            base_url="http://127.0.0.1:8001",
            transport=httpx.ASGITransport(app=app),
            headers=HEADERS,
        ) as client:
            response = await client.post("/v1/session")
            assert response.json()["model_name"] == "active-model"
            assert "private-test-key" not in response.text


def events(text):
    return [
        (frame.splitlines()[0].removeprefix("event: "), json.loads(frame.split("data: ", 1)[1]))
        for frame in text.strip().split("\n\n")
    ]


async def test_local_streaming_remembers_history_and_never_enables_tools():
    model = FakeModel(text_turn("Your name is Ada."), text_turn("Ada"))
    app = create_app(Settings(_env_file=None, access_mode="local"), model=model)
    async with app.router.lifespan_context(app):
        async with httpx.AsyncClient(
            base_url="http://127.0.0.1:8001",
            transport=httpx.ASGITransport(app=app),
            headers=HEADERS,
        ) as client:
            session = await client.post("/v1/session")
            assert session.status_code == 200
            assert session.json()["document_tools"] is False
            assert "HttpOnly" in session.headers["set-cookie"]
            conversation_id = (await client.post("/v1/conversations")).json()["id"]
            path = f"/v1/conversations/{conversation_id}"
            first = await client.post(path + "/messages", json={"content": "My name is Ada."})
            frames = events(first.text)
            assert [kind for kind, _ in frames] == ["start", "delta", "delta", "done"]
            assert (
                "".join(data["text"] for kind, data in frames if kind == "delta")
                == "Your name is Ada."
            )
            assert frames[-1][1]["model_calls"] == 1
            assert (await client.get(path)).json()["messages"][0]["content"] == "My name is Ada."
            await client.post(path + "/messages", json={"content": "What is my name?"})
            assert model.calls[1][0][0].text == "My name is Ada."
            assert len((await client.get(path)).json()["messages"]) == 4
            assert all(not call[2] for call in model.calls)
            denied = await client.post(
                path + "/messages", json={"content": "Read", "document_id": "doc-1"}
            )
            assert denied.status_code == 403
            assert (
                await client.post("/v1/draft", json={"instruction": "Rewrite", "text": "Text"})
            ).status_code == 200
            assert (
                await client.post("/v1/draft", json={"instruction": "Read", "document_id": "doc-1"})
            ).status_code == 403
            async with httpx.AsyncClient(
                base_url="http://127.0.0.1:8001",
                transport=httpx.ASGITransport(app=app),
                headers=HEADERS,
            ) as other:
                await other.post("/v1/session")
                assert (await other.get(path)).status_code == 404


async def test_image_only_reaches_current_turn_and_invalid_images_are_rejected():
    model = FakeModel(text_turn("A table"), text_turn("OK"))
    app = create_app(Settings(_env_file=None, access_mode="local"), model=model)
    async with app.router.lifespan_context(app):
        async with httpx.AsyncClient(
            base_url="http://127.0.0.1:8001",
            transport=httpx.ASGITransport(app=app),
            headers=HEADERS,
        ) as client:
            await client.post("/v1/session")
            path = "/v1/conversations/" + (await client.post("/v1/conversations")).json()["id"]
            data = b"\x89PNG\r\n\x1a\n" + bytes(70000)
            payload = b64encode(data).decode()
            for image in ["https://example.org", "data:image/jpeg;base64," + payload, "bad,%%%"]:
                invalid = await client.post(
                    path + "/messages", json={"content": "hello", "image": image}
                )
                assert invalid.status_code == 422
                assert invalid.json() == {"error": "invalid_image"}
            assert not model.calls
            response = await client.post(
                path + "/messages",
                json={"content": "Make a table", "image": "data:image/png;base64," + payload},
            )
            assert events(response.text)[-1][0] == "done"
            image = model.calls[0][0][-1].image
            assert image.data == data and image.mime_type == "image/png"
            assert payload not in (await client.get(path)).text
            await client.post(path + "/messages", json={"content": "Thanks"})
            assert model.calls[1][0][0].image is None


async def test_local_mode_rejects_cross_origin_requests_without_model_calls():
    model = FakeModel()
    app = create_app(Settings(_env_file=None, access_mode="local"), model=model)
    async with app.router.lifespan_context(app):
        async with httpx.AsyncClient(
            base_url="http://127.0.0.1:8001", transport=httpx.ASGITransport(app=app)
        ) as client:
            assert (await client.post("/v1/session")).status_code == 403
            assert (
                await client.post("/v1/session", headers={**HEADERS, "Origin": "https://evil.test"})
            ).status_code == 403
    assert model.calls == []


async def test_failed_stream_does_not_save_a_partial_answer():
    from syncwrite_ai.agent.contracts import ModelChunk
    from syncwrite_ai.core.errors import ServiceError

    class FailedModel(FakeModel):
        async def stream(self, *_args, **_kwargs):
            yield ModelChunk(delta="Partial")
            raise ServiceError("gemini_failed", 502)

    app = create_app(Settings(_env_file=None, access_mode="local"), model=FailedModel())
    async with app.router.lifespan_context(app):
        async with httpx.AsyncClient(
            base_url="http://127.0.0.1:8001",
            transport=httpx.ASGITransport(app=app),
            headers=HEADERS,
        ) as client:
            await client.post("/v1/session")
            conversation_id = (await client.post("/v1/conversations")).json()["id"]
            path = f"/v1/conversations/{conversation_id}"
            response = await client.post(path + "/messages", json={"content": "Hi"})
            assert events(response.text)[-1] == ("error", {"error": "gemini_failed"})
            assert (await client.get(path)).json()["messages"] == []
            # The failed generation released its lease.
            assert (await client.delete(path)).status_code == 200
