"""The backend operations application code needs, independent of HTTP libraries."""

from typing import Protocol

from .documents import Document, DocumentList, Session


class DocumentGateway(Protocol):
    async def session(self) -> Session: ...

    async def list_documents(self) -> DocumentList: ...

    async def get_document(self, document_id: str) -> Document: ...

    async def create_document(self, payload: dict, *, action_id: str) -> dict: ...

    async def update_document(
        self, document_id: str, payload: dict, *, revision: str, action_id: str
    ) -> dict: ...

    async def delete_document(self, document_id: str, *, revision: str, action_id: str) -> dict: ...
