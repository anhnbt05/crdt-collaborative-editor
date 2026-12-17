from pydantic import ValidationError

from ..actions.store import ActionStore
from ..core.documents import Session
from ..core.errors import ServiceError
from ..core.ports import DocumentGateway
from .context import ToolContext
from .registry import TOOL_BY_NAME


class ToolExecutor:
    def __init__(self, backend: DocumentGateway, session: Session, actions: ActionStore):
        self.context = ToolContext(backend, session, actions)

    @property
    def backend(self) -> DocumentGateway:
        return self.context.backend

    async def run(self, name: str, arguments: dict) -> dict:
        spec = TOOL_BY_NAME.get(name)
        if spec is None:
            raise ServiceError("unknown_tool")
        try:
            return await spec.execute(self.context, arguments)
        except ValidationError as error:
            raise ServiceError("invalid_tool_arguments") from error
