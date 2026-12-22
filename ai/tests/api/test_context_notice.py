import json

import httpx
from conftest import FakeModel

from syncwrite_ai.bootstrap import create_app
from syncwrite_ai.core.config import Settings


async def test_context_warning_survives_reload_and_new_conversation_resets_it():
    model = FakeModel()
    app = create_app(Settings(_env_file=None, access_mode="local"), model=model)
    async with app.router.lifespan_context(app):
        async with httpx.AsyncClient(
            base_url="http://127.0.0.1:8001",
            transport=httpx.ASGITransport(app=app),
            headers={"X-SyncWrite-AI": "1"},
        ) as client:
            await client.post("/v1/session")
            created = (await client.post("/v1/conversations")).json()
            assert created["context_limited"] is False
            path = "/v1/conversations/" + created["id"]
            for index in range(9):
                response = await client.post(path + "/messages", json={"content": f"q{index}"})
                frames = [
                    json.loads(frame.split("data: ", 1)[1])
                    for frame in response.text.strip().split("\n\n")
                ]
                assert frames[0]["context_limited"] is (index >= 8)
                assert frames[-1]["context_limited"] is (index >= 7)
            restored = (await client.get(path)).json()
            assert restored["context_limited"]
            assert len(restored["messages"]) == 18
            assert len(model.calls[-1][0]) == 15
            await client.delete(path)
            assert (await client.get(path)).status_code == 404
            replacement = (await client.post("/v1/conversations")).json()
            assert replacement["id"] != created["id"]
            assert replacement["messages"] == []
            assert replacement["context_limited"] is False
