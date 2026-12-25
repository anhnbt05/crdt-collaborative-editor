"""Lexical RAG: the backend picks candidate documents, then passages come from Live state.

Reading each candidate through the user's session rechecks permissions and avoids quoting
outdated index content. This is keyword retrieval, not vector/semantic search.
"""

import math
import re
import unicodedata
from collections import Counter

from ..core.errors import ServiceError
from ..core.ports import DocumentGateway
from ..core.search import SearchResult


def terms(text: str) -> list[str]:
    return re.findall(r"[^\W_]+", unicodedata.normalize("NFC", text).casefold(), flags=re.UNICODE)


async def search_documents(backend: DocumentGateway, query: str) -> dict:
    candidates = await backend.search_documents(query)
    if isinstance(candidates, SearchResult):
        return candidates.model_dump()
    chunks: list[dict] = []
    for document_id in candidates.document_ids:
        try:
            document = await backend.get_document(document_id)
        except ServiceError as error:
            if error.status in {403, 404}:
                continue
            raise
        text = document.text
        for start in range(0, len(text), 800):
            snippet = text[start : start + 1000]
            chunks.append(
                {
                    "document_id": document.id,
                    "title": document.title,
                    "revision": document.revision,
                    "start": start,
                    "text": snippet,
                }
            )
    query_terms = set(terms(query))
    counts = [Counter(terms(chunk["title"] + " " + chunk["text"])) for chunk in chunks]
    frequencies = {term: sum(term in count for count in counts) for term in query_terms}
    scored = []
    for chunk, count in zip(chunks, counts, strict=True):
        score = sum(
            (1 + math.log(count[term])) * math.log(1 + len(chunks) / (1 + frequencies[term]))
            for term in query_terms
            if count[term]
        ) / math.sqrt(max(1, sum(count.values())))
        if score > 0:
            scored.append((score, chunk))
    scored.sort(key=lambda pair: pair[0], reverse=True)
    return {
        "sources": [chunk for _, chunk in scored[:5]],
        "coverage": "partial_some_documents_not_searched"
        if candidates.incomplete
        else "all_accessible_documents",
        "more_matching_documents": candidates.has_more,
        "retrieval": "lexical",
    }
