from collections.abc import Awaitable, Callable
from dataclasses import dataclass
from typing import Generic, TypeVar

from ..agent.contracts import ToolDefinition
from ..core.validation import StrictModel
from . import documents, sharing, web
from .context import ToolContext
from .schemas import (
    CreateDocument,
    DeleteDocument,
    NoArguments,
    ReadDocument,
    SearchDocuments,
    SearchWeb,
    ShareDocument,
    UpdateDocument,
)

Arguments = TypeVar("Arguments", bound=StrictModel)


@dataclass(frozen=True)
class ToolSpec(Generic[Arguments]):
    name: str
    description: str
    arguments: type[Arguments]
    handler: Callable[[ToolContext, Arguments], Awaitable[dict]]
    read_only: bool = False
    max_calls: int | None = None

    def definition(self) -> ToolDefinition:
        return ToolDefinition(
            self.name,
            self.description,
            self.arguments.model_json_schema(),
            read_only=self.read_only,
        )

    async def execute(self, context: ToolContext, raw_arguments: dict) -> dict:
        arguments = self.arguments.model_validate(raw_arguments)
        return await self.handler(context, arguments)


TOOLS = (
    ToolSpec(
        "search_web",
        "Search public web facts only when the user explicitly asks for online research or "
        "verification. One search per user request. Use public terms from the user's request; "
        "never include private document text, credentials or account data. "
        "Not for retrieving copyrighted lyrics or full copyrighted works. "
        "Returns brief snippets and source URLs, not full pages.",
        SearchWeb,
        web.search,
        read_only=True,
        max_calls=1,
    ),
    ToolSpec(
        "read_document_sharing",
        "Read collaborators and sharing revision. Owner only.",
        ReadDocument,
        sharing.read,
        read_only=True,
    ),
    ToolSpec(
        "propose_document_sharing",
        "Propose an invitation, role change or revocation by email. "
        "Read sharing first; use its revision. Null role revokes access. "
        "Owner only; human approval required.",
        ShareDocument,
        sharing.propose,
    ),
    ToolSpec(
        "list_documents",
        "List accessible documents.",
        NoArguments,
        documents.list_accessible,
        read_only=True,
    ),
    ToolSpec(
        "read_document",
        "Read a document's text, title and revision.",
        ReadDocument,
        documents.read,
        read_only=True,
    ),
    ToolSpec(
        "search_documents",
        "Find relevant passages by keyword across all accessible documents. "
        "If coverage is partial, say so and suggest searching again.",
        SearchDocuments,
        documents.search,
        read_only=True,
    ),
    ToolSpec(
        "propose_create_document",
        "Propose a new document; human approval required.",
        CreateDocument,
        documents.propose_create,
    ),
    ToolSpec(
        "propose_update_document",
        "Propose a title change, exact text replacement within one paragraph, "
        "or append_text to add paragraphs. "
        "Read first; use its revision. Human approval required.",
        UpdateDocument,
        documents.propose_update,
    ),
    ToolSpec(
        "propose_delete_document",
        "Propose deletion. Read first; use its revision. Human approval required.",
        DeleteDocument,
        documents.propose_delete,
    ),
)
TOOL_BY_NAME = {tool.name: tool for tool in TOOLS}
