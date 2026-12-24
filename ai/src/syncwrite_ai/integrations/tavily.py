"""One bounded, basic search request; never fetch result URLs or enable paid features."""

import json

import httpx
from pydantic import SecretStr, ValidationError

from ..core.errors import ServiceError
from ..core.web import WebSearchHit


class TavilySearch:
    def __init__(self, client: httpx.AsyncClient, api_key: SecretStr):
        self.client, self.api_key = client, api_key

    async def search(self, query: str) -> list[WebSearchHit]:
        try:
            async with self.client.stream(
                "POST",
                "https://api.tavily.com/search",
                headers={"Authorization": f"Bearer {self.api_key.get_secret_value()}"},
                json={
                    "query": query,
                    "search_depth": "basic",
                    "auto_parameters": False,
                    "max_results": 5,
                    "include_answer": False,
                    "include_raw_content": False,
                    "include_images": False,
                    "topic": "general",
                },
                follow_redirects=False,
                timeout=8,
            ) as response:
                if response.status_code in {432, 433}:
                    raise ServiceError("web_search_quota_exhausted")
                if response.status_code == 429:
                    raise ServiceError("web_search_rate_limited")
                if response.status_code != 200:
                    raise ServiceError("web_search_unavailable")
                body = bytearray()
                async for chunk in response.aiter_bytes():
                    body.extend(chunk)
                    if len(body) > 262144:
                        raise ServiceError("web_search_unavailable")
                return self._results(json.loads(body))
        except (httpx.HTTPError, ValueError, TypeError) as error:
            raise ServiceError("web_search_unavailable") from error

    @staticmethod
    def _results(payload: dict) -> list[WebSearchHit]:
        entries = payload.get("results") if isinstance(payload, dict) else None
        if not isinstance(entries, list):
            raise ServiceError("web_search_unavailable")
        hits, seen = [], set()
        for entry in entries[:5]:
            if not isinstance(entry, dict):
                continue
            try:
                hit = WebSearchHit(
                    title=entry.get("title", "")[:200],
                    url=entry.get("url", ""),
                    snippet=entry.get("content", "")[:600],
                )
            except (ValidationError, TypeError):
                continue
            if hit.url not in seen:
                hits.append(hit)
                seen.add(hit.url)
        return hits
