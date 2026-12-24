import copy
import json
from contextlib import asynccontextmanager

import httpx
import pytest

from syncwrite_ai.agent.contracts import ModelChunk, ModelTurn, ToolCall
from syncwrite_ai.bootstrap import create_app
from syncwrite_ai.core.config import Settings


def text_turn(text="Xin chào"):
    return ModelTurn(text=text, input_tokens=10, output_tokens=5)


def tool_turn(name, args=None, *, call_id="call-1"):
    return ModelTurn(
        calls=[ToolCall(name, args or {}, call_id)],
        input_tokens=10,
        output_tokens=5,
        provider_data={"vendor_metadata": "preserve-this-signature"},
    )


class FakeModel:
    def __init__(self, *turns):
        self.turns = list(turns)
        self.calls = []

    async def generate(self, contents, instruction, *, use_tools):
        self.calls.append((copy.deepcopy(contents), instruction, use_tools))
        return self.turns.pop(0) if self.turns else text_turn()

    async def close(self):
        pass

    async def stream(self, contents, instruction, *, use_tools):
        turn = await self.generate(contents, instruction, use_tools=use_tools)
        if turn.text:
            midpoint = max(1, len(turn.text) // 2)
            yield ModelChunk(delta=turn.text[:midpoint])
            yield ModelChunk(delta=turn.text[midpoint:])
        yield ModelChunk(turn=turn)


class ContractBackend:
    """Test-only server implementing the authenticated backend contract.

    Deliberately isolated from the anonymous editor server and its real documents.
    """

    def __init__(self):
        self.documents = {
            "doc-1": {
                "id": "doc-1",
                "title": "CRDT",
                "text": "CRDT giúp cộng tác hội tụ.",
                "revision": "r1",
            },
            "doc-2": {
                "id": "doc-2",
                "title": "Private",
                "text": "PRIVATE DOCUMENT SECRET",
                "revision": "r1",
            },
        }
        self.roles = {
            ("alice", "doc-1"): "owner",
            ("bob", "doc-1"): "viewer",
            ("bob", "doc-2"): "owner",
        }
        self.requests = []
        self.writes = []
        self.auth_implemented = True
        self.search_result = {"document_ids": ["doc-1"], "has_more": False, "incomplete": False}
        self.sharing = {"id": "doc-1", "revision": "s1", "members": [], "link_role": None}

    def handle(self, request: httpx.Request):
        self.requests.append(request)
        token = request.headers.get("Authorization", "").removeprefix("Bearer ")
        if token not in {"alice", "bob", "mallory"}:
            return httpx.Response(401)
        path = request.url.path
        if path == "/api/ai/session":
            if not self.auth_implemented:
                return httpx.Response(404)
            return httpx.Response(200, json={"user_id": token, "can_create_documents": True})
        if path == "/api/ai/documents" and request.method == "GET":
            docs = [
                {
                    **{key: doc[key] for key in ("id", "title", "revision")},
                    "role": self.roles[(token, doc["id"])],
                }
                for doc in self.documents.values()
                if (token, doc["id"]) in self.roles
            ]
            return httpx.Response(200, json={"documents": docs, "has_more": False})
        if request.method == "POST" and path == "/api/ai/search":
            if self.search_result is None:
                return httpx.Response(404)
            assert not request.url.query
            assert json.loads(request.content)["query"]
            return httpx.Response(200, json=self.search_result)
        if request.method == "POST" and path == "/api/ai/documents":
            assert request.headers.get("Idempotency-Key")
            self.writes.append(request)
            return httpx.Response(201, json={"id": "new-document", "revision": "r1"})
        if path == "/api/ai/documents/doc-1/sharing":
            if self.roles.get((token, "doc-1")) != "owner":
                return httpx.Response(403)
            if request.method == "GET":
                return httpx.Response(200, json=self.sharing)
            if request.headers.get("If-Match") != f'"{self.sharing["revision"]}"':
                return httpx.Response(409)
            assert request.headers.get("Idempotency-Key")
            self.writes.append(request)
            self.sharing["revision"] = "s2"
            return httpx.Response(200, json={"id": "doc-1", "applied": True})
        doc_id = path.rsplit("/", 1)[-1]
        role = self.roles.get((token, doc_id))
        if doc_id not in self.documents:
            return httpx.Response(404)
        if not role:
            return httpx.Response(403)
        doc = self.documents[doc_id]
        if request.method == "GET":
            return httpx.Response(200, json={**doc, "role": role})
        if role in {"viewer", "commenter"} or (request.method == "DELETE" and role != "owner"):
            return httpx.Response(403)
        if request.headers.get("If-Match") != f'"{doc["revision"]}"':
            return httpx.Response(409)
        assert request.headers.get("Idempotency-Key")
        self.writes.append(request)
        if request.method == "DELETE":
            del self.documents[doc_id]
            return httpx.Response(200, json={"deleted": True})
        changes = json.loads(request.content)
        if "title" in changes:
            doc["title"] = changes["title"]
        if "find_text" in changes:
            doc["text"] = doc["text"].replace(changes["find_text"], changes["replacement"], 1)
        if "append_text" in changes:
            doc["text"] += "\n" + changes["append_text"]
        doc["revision"] = "r2"
        return httpx.Response(200, json={"id": doc_id, "revision": doc["revision"]})


@pytest.fixture
def backend():
    return ContractBackend()


@asynccontextmanager
async def running_app(backend, model, *, web_search=None, **settings):
    async with httpx.AsyncClient(
        base_url="http://backend.test", transport=httpx.MockTransport(backend.handle)
    ) as backend_http:
        app = create_app(
            Settings(_env_file=None, **settings),
            model=model,
            backend_http=backend_http,
            web_search=web_search,
        )
        async with app.router.lifespan_context(app):
            async with httpx.AsyncClient(
                base_url="http://agent.test", transport=httpx.ASGITransport(app=app)
            ) as client:
                yield client
