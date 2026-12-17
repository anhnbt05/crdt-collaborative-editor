"""Opt-in two-request live smoke test. Uses synthetic text; never reads editor documents."""

import argparse
import asyncio
import json

import httpx

from syncwrite_ai.bootstrap import create_app
from syncwrite_ai.core.config import Settings


async def run() -> None:
    settings = Settings()
    if settings.access_mode != "local":
        raise SystemExit("Set ACCESS_MODE=local to run the isolated local preview test.")
    app = create_app(settings)
    async with app.router.lifespan_context(app):
        async with httpx.AsyncClient(
            base_url="http://127.0.0.1:8001",
            timeout=120,
            transport=httpx.ASGITransport(app=app),
            headers={"X-SyncWrite-AI": "1"},
        ) as client:
            response = await client.post("/v1/session")
            response.raise_for_status()
            conversation_id = (await client.post("/v1/conversations")).json()["id"]
            path = f"/v1/conversations/{conversation_id}"
            try:
                for index, prompt in enumerate(
                    [
                        "Remember this test word: ORCHID. Reply with exactly READY.",
                        "What was the test word I gave you? Reply with only that word.",
                    ]
                ):
                    response = await client.post(path + "/messages", json={"content": prompt})
                    response.raise_for_status()
                    frames = [
                        (
                            frame.splitlines()[0].removeprefix("event: "),
                            json.loads(frame.split("data: ", 1)[1]),
                        )
                        for frame in response.text.strip().split("\n\n")
                    ]
                    error = next((data["error"] for kind, data in frames if kind == "error"), None)
                    if error:
                        raise SystemExit(f"Live smoke stopped: {error}; no automatic retries.")
                    result = next(data for kind, data in frames if kind == "done")
                    deltas = [data["text"] for kind, data in frames if kind == "delta"]
                    if index == 1 and "ORCHID" not in result["text"].upper():
                        raise SystemExit("The model did not recall the synthetic test word.")
                    print(
                        json.dumps(
                            {
                                "turn": index + 1,
                                "stream_chunks": len(deltas),
                                "model_calls": result["model_calls"],
                                "usage": result["usage"],
                                "recall_verified": index == 1,
                            }
                        )
                    )
                print("Saved messages:", len((await client.get(path)).json()["messages"]))
            finally:
                await client.delete(path)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--run-live", action="store_true")
    if parser.parse_args().run_live:
        asyncio.run(run())
    else:
        print("Dry run only. Add --run-live to use Gemini quota for two short model calls.")
