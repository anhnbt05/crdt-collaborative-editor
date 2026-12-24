"""Conversation context, access revalidation and transactional streaming turns."""

import asyncio
from collections.abc import AsyncIterator
from contextlib import aclosing, suppress
from dataclasses import dataclass

from ..actions.store import ActionStore
from ..agent.contracts import ImageAttachment
from ..agent.schemas import ChatRequest
from ..agent.streaming import AgentEvent, StreamingAgent
from ..core.budget import RequestBudget
from ..core.config import Settings
from ..core.documents import Session
from ..core.errors import ServiceError
from ..core.ports import DocumentGateway
from ..core.web import WebSearch, WebSource
from ..tools.executor import ToolExecutor
from .context import ContextWindow
from .models import Conversation, ConversationLease, ConversationView
from .repository import ConversationRepository


@dataclass(frozen=True)
class PreparedTurn:
    session: Session
    lease: ConversationLease
    request: ChatRequest
    executor: ToolExecutor | None
    image: ImageAttachment | None
    context_limited: bool


def references_from_result(result: dict) -> set[str]:
    references = {source["document_id"] for source in result["sources"] if "document_id" in source}
    for outcome in result["tool_results"]:
        data = outcome.get("data", {})
        if "id" in data:
            references.add(data["id"])
        references.update(document["id"] for document in data.get("documents", []))
    for action in result["pending_actions"]:
        if "document_id" in action["payload"]:
            references.add(action["payload"]["document_id"])
    return references


class ConversationService:
    def __init__(
        self,
        repository: ConversationRepository,
        agent: StreamingAgent,
        actions: ActionStore,
        budget: RequestBudget,
        settings: Settings,
        *,
        web_search: WebSearch | None = None,
    ):
        self.repository, self.agent, self.actions = repository, agent, actions
        self.budget, self.settings = budget, settings
        self.web_search = web_search
        self.context = ContextWindow()

    def view(self, conversation: Conversation) -> ConversationView:
        return ConversationView(
            id=conversation.id,
            messages=conversation.messages,
            version=conversation.version,
            context_limited=self.context.select(conversation).limited,
        )

    async def create(self, owner: str) -> ConversationView:
        return self.view(await self.repository.create(owner))

    async def check_access(self, conversation: Conversation, backend: DocumentGateway | None):
        references = {
            doc_id for message in conversation.messages for doc_id in message.document_ids
        }
        if references and backend is None:
            raise ServiceError("document_tools_require_backend_auth", 403)
        for document_id in references:
            await backend.get_document(document_id)

    async def get(
        self, owner: str, conversation_id: str, backend: DocumentGateway | None
    ) -> ConversationView:
        conversation = await self.repository.get(owner, conversation_id)
        await self.check_access(conversation, backend)
        return self.view(conversation)

    async def prepare(
        self,
        session: Session,
        conversation_id: str,
        backend: DocumentGateway | None,
        *,
        content: str,
        document_id: str | None = None,
        image: ImageAttachment | None = None,
    ) -> PreparedTurn:
        if document_id and backend is None:
            raise ServiceError("document_tools_require_backend_auth", 403)
        lease = await self.repository.acquire(session.user_id, conversation_id)
        try:
            await self.check_access(lease.conversation, backend)
            selected = self.context.select(lease.conversation, content)
            request = ChatRequest(
                messages=selected.messages,
                document_id=document_id,
            )
            executor = (
                ToolExecutor(backend, session, self.actions, self.web_search) if backend else None
            )
            return PreparedTurn(session, lease, request, executor, image, selected.limited)
        except BaseException:
            await self.repository.release(lease)
            raise

    async def run(self, prepared: PreparedTurn) -> AsyncIterator[AgentEvent]:
        lease = prepared.lease
        try:
            async with asyncio.timeout(self.settings.turn_timeout_seconds):
                async with self.budget.reserve(prepared.session.user_id):
                    yield AgentEvent(
                        "start",
                        {
                            "conversation_id": lease.conversation.id,
                            "context_limited": prepared.context_limited,
                        },
                    )
                    async with aclosing(
                        self.agent.run(prepared.request, prepared.executor, image=prepared.image)
                    ) as events:
                        async for item in events:
                            if item.kind != "result":
                                yield item
                                continue
                            refs = {
                                doc_id
                                for message in lease.conversation.messages
                                for doc_id in message.document_ids
                            }
                            refs.update(references_from_result(item.data))
                            if prepared.request.document_id:
                                refs.add(prepared.request.document_id)
                            if len(refs) > 128:
                                raise ServiceError("conversation_reference_limit", 409)
                            updated = await self.repository.commit(
                                lease,
                                prepared.request.messages[-1].content,
                                item.data["text"] or f"[{item.data['message_code']}]",
                                sorted(refs),
                                context_limited=prepared.context_limited,
                                web_sources=[
                                    WebSource.model_validate(source)
                                    for source in item.data["sources"]
                                    if source.get("kind") == "web"
                                ],
                            )
                            yield AgentEvent(
                                "done",
                                {
                                    **item.data,
                                    "context_limited": self.view(updated).context_limited,
                                },
                            )
        except TimeoutError:
            yield AgentEvent("error", {"error": "turn_timeout"})
        except ServiceError as error:
            yield AgentEvent("error", error.public_data())
        except Exception:
            yield AgentEvent("error", {"error": "stream_failed"})
        finally:
            with suppress(ServiceError):
                await asyncio.shield(self.repository.release(lease))
