from dataclasses import dataclass

from ..actions.store import ActionStore
from ..core.documents import Session
from ..core.ports import DocumentGateway
from ..core.web import WebSearch


@dataclass(frozen=True)
class ToolContext:
    backend: DocumentGateway
    session: Session
    actions: ActionStore
    web_search: WebSearch | None = None
