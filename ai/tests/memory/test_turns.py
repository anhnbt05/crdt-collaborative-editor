import httpx
import pytest
from conftest import FakeModel, text_turn

from syncwrite_ai.bootstrap import create_app
from syncwrite_ai.core.config import Settings
from syncwrite_ai.core.documents import Session
from syncwrite_ai.core.errors import ServiceError
from syncwrite_ai.integrations.backend import BackendClient
from syncwrite_ai.memory.models import SendMessage


async def test_closing_a_partial_stream_releases_the_lease_without_saving():
    class TrackedModel(FakeModel):
        stream_closed = False

        async def stream(self, *args, **kwargs):
            try:
                async for chunk in super().stream(*args, **kwargs):
                    yield chunk
            finally:
                self.stream_closed = True

    model = TrackedModel(text_turn("Hello"))
    app = create_app(Settings(_env_file=None, access_mode="local"), model=model)
    async with app.router.lifespan_context(app):
        services = app.state.services
        conversation = await services.history.create("local:test")
        prepared = await services.conversations.prepare(
            Session(user_id="local:test"), conversation.id, SendMessage(content="Hi"), None
        )
        stream = services.conversations.run(prepared)
        assert (await anext(stream)).kind == "start"
        assert (await anext(stream)).kind == "delta"
        await stream.aclose()
        assert model.stream_closed
        assert (await services.history.get("local:test", conversation.id)).messages == []
        lease = await services.history.acquire("local:test", conversation.id)
        await services.history.release(lease)


async def test_cached_document_answers_recheck_permissions_on_history_read(backend):
    async with httpx.AsyncClient(
        base_url="http://backend.test", transport=httpx.MockTransport(backend.handle)
    ) as http:
        app = create_app(Settings(_env_file=None), model=FakeModel(), backend_http=http)
        async with app.router.lifespan_context(app):
            services = app.state.services
            conversation = await services.history.create("alice")
            lease = await services.history.acquire("alice", conversation.id)
            await services.history.commit(
                lease, "Read my document", "A document-based answer", ["doc-1"]
            )
            await services.history.release(lease)
            backend.roles.pop(("alice", "doc-1"))
            with pytest.raises(ServiceError, match="document_access_denied"):
                await services.conversations.get(
                    "alice", conversation.id, BackendClient(http, "alice")
                )
