from ..core.errors import ServiceError
from .context import ToolContext
from .schemas import SearchWeb


async def search(context: ToolContext, args: SearchWeb) -> dict:
    if context.web_search is None:
        raise ServiceError("web_search_not_configured")
    hits = await context.web_search.search(args.query)
    return {
        "results": [hit.model_dump() for hit in hits],
        "sources": [hit.model_dump(exclude={"snippet"}) for hit in hits],
    }
