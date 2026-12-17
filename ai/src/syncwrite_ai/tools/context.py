from dataclasses import dataclass

from ..actions.store import ActionStore
from ..core.documents import Session
from ..core.ports import DocumentGateway


@dataclass(frozen=True)
class ToolContext:
    backend: DocumentGateway
    session: Session
    actions: ActionStore
