import hashlib
import secrets
from uuid import UUID, uuid4

from pydantic import ValidationError

from ..core.errors import ServiceError
from ..core.web import WebSource
from .cache import Cache
from .models import Conversation, ConversationLease, HistoryMessage


def digest(value: str) -> str:
    return hashlib.sha256(value.encode()).hexdigest()


def parse_conversation(raw: str) -> Conversation:
    try:
        return Conversation.model_validate_json(raw)
    except ValidationError:
        raise ServiceError("history_store_invalid_data", 503) from None


class ConversationRepository:
    def __init__(self, cache: Cache, *, ttl: int, max_messages: int, lease_seconds: int):
        self.cache, self.ttl = cache, ttl
        self.max_messages, self.lease_seconds = max_messages, lease_seconds

    def key(self, owner: str, conversation_id: str) -> str:
        try:
            conversation_id = str(UUID(conversation_id))
        except ValueError as error:
            raise ServiceError("conversation_not_found", 404) from error
        # Redis hash tags place the conversation and its lock in the same hash slot.
        return f"syncwrite:chat:{{{digest(owner)}:{conversation_id}}}"

    async def create(self, owner: str) -> Conversation:
        conversation = Conversation(id=str(uuid4()))
        await self.cache.create(
            self.key(owner, conversation.id), conversation.model_dump_json(), self.ttl
        )
        return conversation

    async def get(self, owner: str, conversation_id: str) -> Conversation:
        raw = await self.cache.get(self.key(owner, conversation_id))
        if not raw:
            raise ServiceError("conversation_not_found", 404)
        return parse_conversation(raw)

    async def acquire(self, owner: str, conversation_id: str) -> ConversationLease:
        key = self.key(owner, conversation_id)
        token, lock = secrets.token_urlsafe(24), key + ":lock"
        if not await self.cache.create(lock, token, self.lease_seconds):
            raise ServiceError("conversation_busy", 409)
        try:
            raw = await self.cache.get(key)
            if not raw:
                raise ServiceError("conversation_not_found", 404)
            return ConversationLease(key, raw, lock, token, parse_conversation(raw))
        except BaseException:
            await self.cache.compare_delete(lock, token)
            raise

    async def commit(
        self,
        lease: ConversationLease,
        user: str,
        assistant: str,
        document_ids: list[str],
        *,
        context_limited: bool = False,
        web_sources: list[WebSource] | None = None,
    ) -> Conversation:
        messages = [
            *lease.conversation.messages,
            HistoryMessage(role="user", content=user, document_ids=document_ids),
            HistoryMessage(
                role="assistant",
                content=assistant,
                document_ids=document_ids,
                web_sources=web_sources or [],
            ),
        ]
        original_count = len(messages)
        messages = messages[-(self.max_messages // 2 * 2) :]
        while sum(len(message.content) for message in messages) > 65536 and len(messages) > 2:
            messages = messages[2:]
        updated = Conversation(
            id=lease.conversation.id,
            messages=messages,
            version=lease.conversation.version + 1,
            context_limited=(
                lease.conversation.context_limited
                or context_limited
                or len(messages) < original_count
            ),
        )
        if not await self.cache.save_locked(
            lease.key,
            lease.raw,
            updated.model_dump_json(),
            lock=lease.lock,
            token=lease.token,
            ttl=self.ttl,
        ):
            raise ServiceError("conversation_changed_or_expired", 409)
        return updated

    async def release(self, lease: ConversationLease) -> None:
        await self.cache.compare_delete(lease.lock, lease.token)

    async def delete(self, owner: str, conversation_id: str) -> None:
        lease = await self.acquire(owner, conversation_id)
        try:
            if not await self.cache.save_locked(
                lease.key, lease.raw, "", lock=lease.lock, token=lease.token, ttl=1
            ):
                raise ServiceError("conversation_changed_or_expired", 409)
            await self.cache.compare_delete(lease.key, "")
        finally:
            await self.release(lease)

    async def create_local_session(self) -> str:
        token = secrets.token_urlsafe(32)
        await self.cache.create("syncwrite:session:" + digest(token), "local", self.ttl)
        return token

    async def local_owner(self, token: str) -> str:
        if (
            len(token) > 128
            or await self.cache.get("syncwrite:session:" + digest(token)) != "local"
        ):
            raise ServiceError("local_session_expired", 401)
        return "local:" + digest(token)
