from collections.abc import Awaitable, Callable
from dataclasses import dataclass
from typing import Generic, TypeVar

from ..agent.contracts import ToolDefinition
from ..core.validation import StrictModel
from . import documents
from .context import ToolContext
from .schemas import (
    CreateDocument,
    DeleteDocument,
    NoArguments,
    ReadDocument,
    SearchDocuments,
    UpdateDocument,
)

Arguments = TypeVar("Arguments", bound=StrictModel)


@dataclass(frozen=True)
class ToolSpec(Generic[Arguments]):
    name: str
    description: str
    arguments: type[Arguments]
    handler: Callable[[ToolContext, Arguments], Awaitable[dict]]

    def definition(self) -> ToolDefinition:
        return ToolDefinition(self.name, self.description, self.arguments.model_json_schema())

    async def execute(self, context: ToolContext, raw_arguments: dict) -> dict:
        arguments = self.arguments.model_validate(raw_arguments)
        return await self.handler(context, arguments)


TOOLS = (
    ToolSpec(
        "list_documents", "List accessible documents.", NoArguments, documents.list_accessible
    ),
    ToolSpec(
        "read_document", "Read a document's text, title and revision.", ReadDocument, documents.read
    ),
    ToolSpec(
        "search_documents",
        "Find relevant passages in accessible documents.",
        SearchDocuments,
        documents.search,
    ),
    ToolSpec(
        "propose_create_document",
        "Propose a new document; human approval required.",
        CreateDocument,
        documents.propose_create,
    ),
    ToolSpec(
        "propose_update_document",
        "Propose a title change or exact text replacement. "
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
