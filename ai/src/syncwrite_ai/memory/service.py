"""Conversation context, access revalidation and transactional streaming turns."""

import asyncio
from collections.abc import AsyncIterator
from contextlib import aclosing, suppress
from dataclasses import dataclass

from ..actions.store import ActionStore
from ..agent.contracts import ImageAttachment
from ..agent.schemas import ChatRequest, Message
from ..agent.streaming import AgentEvent, StreamingAgent
from ..core.budget import RequestBudget
from ..core.config import Settings
from ..core.documents import Session
from ..core.errors import ServiceError
from ..core.ports import DocumentGateway
from ..tools.executor import ToolExecutor
from .models import Conversation, ConversationLease
from .repository import ConversationRepository


@dataclass(frozen=True)
class PreparedTurn:
    session: Session
    lease: ConversationLease
    request: ChatRequest
    executor: ToolExecutor | None
    image: ImageAttachment | None


def context_messages(conversation: Conversation, content: str) -> list[Message]:
    old = [
        Message(role=item.role, content=item.content[-8000:])
        for item in conversation.messages[-14:]
        if item.content
    ]
    while old and sum(len(item.content) for item in old) + len(content) > 24000:
        old = old[2:]
    return [*old, Message(role="user", content=content)]


def references_from_result(result: dict) -> set[str]:
    references = {source["document_id"] for source in result["sources"]}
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
    ):
        self.repository, self.agent, self.actions = repository, agent, actions
        self.budget, self.settings = budget, settings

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
    ) -> Conversation:
        conversation = await self.repository.get(owner, conversation_id)
        await self.check_access(conversation, backend)
        return conversation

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
            request = ChatRequest(
                messages=context_messages(lease.conversation, content),
                document_id=document_id,
            )
            executor = ToolExecutor(backend, session, self.actions) if backend else None
            return PreparedTurn(session, lease, request, executor, image)
        except BaseException:
            await self.repository.release(lease)
            raise

    async def run(self, prepared: PreparedTurn) -> AsyncIterator[AgentEvent]:
        lease = prepared.lease
        try:
            async with self.budget.reserve(prepared.session.user_id):
                async with asyncio.timeout(self.settings.turn_timeout_seconds):
                    yield AgentEvent("start", {"conversation_id": lease.conversation.id})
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
                            await self.repository.commit(
                                lease,
                                prepared.request.messages[-1].content,
                                item.data["text"] or f"[{item.data['message_code']}]",
                                sorted(refs),
                            )
                            yield AgentEvent("done", item.data)
        except TimeoutError:
            yield AgentEvent("error", {"error": "turn_timeout"})
        except ServiceError as error:
            yield AgentEvent("error", {"error": error.code})
        except Exception:
            yield AgentEvent("error", {"error": "stream_failed"})
        finally:
            with suppress(ServiceError):
                await asyncio.shield(self.repository.release(lease))
