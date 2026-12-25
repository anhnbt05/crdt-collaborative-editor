"""HTTP boundary: forward user credentials, use fixed routes, never an admin credential."""

import json
from urllib.parse import quote

import httpx
from pydantic import ValidationError

from ..core.documents import Document, DocumentList, SearchCandidates, Session, SharingSnapshot
from ..core.errors import ServiceError
from ..core.search import SearchResult


class BackendClient:
    async def get_sharing(self, document_id: str) -> SharingSnapshot:
        try:
            result = SharingSnapshot.model_validate(
                await self.request("GET", self.document_path(document_id) + "/sharing")
            )
            if result.id != document_id:
                raise ServiceError("backend_document_id_mismatch", 502)
            return result
        except ValidationError as error:
            raise ServiceError("invalid_backend_document", 502) from error

    async def share_document(
        self, document_id: str, payload: dict, *, revision: str, action_id: str
    ) -> dict:
        return await self.request(
            "PATCH",
            self.document_path(document_id) + "/sharing",
            json=payload,
            headers={"Idempotency-Key": action_id, "If-Match": f'"{revision}"'},
        )

    def __init__(self, client: httpx.AsyncClient, bearer_token: str):
        self.client = client
        self._headers = {"Authorization": f"Bearer {bearer_token}"}

    async def request(self, method: str, path: str, **kwargs):
        headers = {**self._headers, **kwargs.pop("headers", {})}
        try:
            # No redirects: a backend redirect must not leak a user's credential elsewhere.
            async with self.client.stream(method, path, headers=headers, **kwargs) as response:
                if response.status_code in {401, 403, 404, 409, 410, 429}:
                    raise ServiceError(
                        {
                            401: "authentication_required",
                            403: "document_access_denied",
                            404: "document_not_found",
                            409: "document_changed",
                            410: "document_not_found",
                            429: "backend_rate_limited",
                        }[response.status_code],
                        response.status_code,
                    )
                if not 200 <= response.status_code < 300:
                    raise ServiceError("backend_unavailable", 502)
                content = bytearray()
                async for chunk in response.aiter_bytes():
                    content.extend(chunk)
                    if len(content) > 2_000_000:
                        raise ServiceError("backend_response_too_large", 502)
                if not content:
                    return {}
                return json.loads(content)
        except httpx.TimeoutException as error:
            raise ServiceError("backend_timeout", 504) from error
        except (httpx.HTTPError, ValueError) as error:
            raise ServiceError("backend_unavailable", 502) from error

    async def session(self) -> Session:
        try:
            return Session.model_validate(await self.request("GET", "/api/ai/session"))
        except ServiceError as error:
            if error.status == 404:
                raise ServiceError("backend_auth_contract_not_implemented", 503) from error
            raise
        except ValidationError as error:
            raise ServiceError("invalid_backend_session", 502) from error

    async def list_documents(self) -> DocumentList:
        try:
            data = await self.request("GET", "/api/ai/documents", params={"limit": 20})
            return DocumentList.model_validate(data)
        except ValidationError as error:
            raise ServiceError("invalid_backend_documents", 502) from error

    async def search_documents(self, query: str) -> SearchCandidates | SearchResult:
        try:
            data = await self.request(
                "POST",
                "/api/ai/search",
                json={"query": query},
                headers={"X-SyncWrite-Search": "passages-v1"},
            )
            # Existing backends keep returning candidate IDs; newer ones can return
            # validated passages without changing the public tool or endpoint.
            if isinstance(data, dict) and "document_ids" in data:
                return SearchCandidates.model_validate(data)
            return SearchResult.model_validate(data)
        except ServiceError as error:
            # The two services deploy independently; an older backend has no search route.
            if error.status == 404:
                raise ServiceError("document_search_unavailable", 404) from error
            raise
        except ValidationError as error:
            raise ServiceError("invalid_backend_search", 502) from error

    @staticmethod
    def document_path(document_id: str) -> str:
        # Avoid path traversal and URL interpretation through model-controlled IDs.
        if document_id in {".", ".."} or any(char in document_id for char in "/\\?#%"):
            raise ServiceError("invalid_document_id")
        return f"/api/ai/documents/{quote(document_id, safe='')}"

    async def get_document(self, document_id: str) -> Document:
        try:
            result = Document.model_validate(
                await self.request("GET", self.document_path(document_id))
            )
            if result.id != document_id:
                raise ServiceError("backend_document_id_mismatch", 502)
            return result
        except ValidationError as error:
            raise ServiceError("invalid_backend_document", 502) from error

    async def create_document(self, payload: dict, *, action_id: str) -> dict:
        return await self.request(
            "POST", "/api/ai/documents", json=payload, headers={"Idempotency-Key": action_id}
        )

    async def update_document(
        self, document_id: str, payload: dict, *, revision: str, action_id: str
    ) -> dict:
        return await self.request(
            "PATCH",
            self.document_path(document_id),
            json=payload,
            headers={"Idempotency-Key": action_id, "If-Match": f'"{revision}"'},
        )

    async def delete_document(self, document_id: str, *, revision: str, action_id: str) -> dict:
        return await self.request(
            "DELETE",
            self.document_path(document_id),
            headers={"Idempotency-Key": action_id, "If-Match": f'"{revision}"'},
        )
