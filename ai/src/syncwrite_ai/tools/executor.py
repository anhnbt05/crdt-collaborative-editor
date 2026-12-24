from pydantic import ValidationError

from ..actions.store import ActionStore
from ..core.documents import Session
from ..core.errors import ServiceError
from ..core.ports import DocumentGateway
from ..core.web import WebSearch
from .context import ToolContext
from .registry import TOOL_BY_NAME


class ToolExecutor:
    def __init__(
        self,
        backend: DocumentGateway,
        session: Session,
        actions: ActionStore,
        web_search: WebSearch | None = None,
    ):
        self.context = ToolContext(backend, session, actions, web_search)
        self._calls: dict[str, int] = {}

    @property
    def backend(self) -> DocumentGateway:
        return self.context.backend

    async def run(self, name: str, arguments: dict) -> dict:
        spec = TOOL_BY_NAME.get(name)
        if spec is None:
            raise ServiceError("unknown_tool")
        if spec.max_calls is not None and self._calls.get(name, 0) >= spec.max_calls:
            raise ServiceError("tool_usage_limit")
        try:
            self._calls[name] = self._calls.get(name, 0) + 1
            return await spec.execute(self.context, arguments)
        except ValidationError as error:
            raise ServiceError("invalid_tool_arguments") from error
