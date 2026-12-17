import json

from ..core.errors import ServiceError
from ..core.ports import DocumentGateway
from ..prompts.drafting import DRAFT_V2
from .contracts import LanguageModel, UserMessage
from .schemas import DraftRequest, DraftResult, TokenUsage


class DraftService:
    """Generate a text proposal in one model call, without exposing tools or applying writes."""

    def __init__(self, model: LanguageModel):
        self.model = model

    async def draft(self, request: DraftRequest, backend: DocumentGateway | None) -> DraftResult:
        text = request.text
        revision = None
        if request.document_id:
            if backend is None:
                raise ServiceError("document_tools_require_backend_auth", 403)
            document = await backend.get_document(request.document_id)
            if len(document.text) > 16000 and not text:
                raise ServiceError("select_a_shorter_passage", 413)
            if text and text not in document.text:
                raise ServiceError("selected_text_not_in_document", 409)
            text = text or document.text
            revision = document.revision
        payload = json.dumps({"instruction": request.instruction, "text": text}, ensure_ascii=False)
        turn = await self.model.generate([UserMessage(payload)], DRAFT_V2, use_tools=False)
        if turn.calls or not turn.text.strip():
            raise ServiceError("gemini_returned_no_draft", 502)
        return DraftResult(
            text=turn.text,
            document_id=request.document_id,
            base_revision=revision,
            usage=TokenUsage(input_tokens=turn.input_tokens, output_tokens=turn.output_tokens),
        )
