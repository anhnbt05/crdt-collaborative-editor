"""Small-corpus lexical RAG: per-request retrieval through the user's backend session.

No global document index/cache means no stale ACL copies. This is keyword retrieval,
not vector/semantic search. Replace this boundary when the corpus outgrows it.
"""

import math
import re
from collections import Counter

from ..core.errors import ServiceError
from ..core.ports import DocumentGateway


def terms(text: str) -> list[str]:
    return re.findall(r"[^\W_]+", text.casefold(), flags=re.UNICODE)


async def search_documents(backend: DocumentGateway, query: str) -> dict:
    listing = await backend.list_documents()
    chunks: list[dict] = []
    for summary in listing.documents:
        try:
            # Read again under current permissions; a stale listing grants no access.
            document = await backend.get_document(summary.id)
        except ServiceError as error:
            if error.status in {403, 404}:
                continue
            raise
        text = document.text[:60000]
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
        "coverage": "first_20_accessible_documents_up_to_60000_characters_each",
        "has_more_documents": listing.has_more,
        "retrieval": "lexical",
    }
