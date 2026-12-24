import pytest
from conftest import FakeModel

from syncwrite_ai.bootstrap import create_app
from syncwrite_ai.core.config import Settings


@pytest.mark.parametrize(
    "enabled,key,expected",
    [
        (False, "", False),
        (False, "test-key", False),
        (True, "", False),
        (True, "test-key", True),
    ],
)
async def test_web_tool_requires_explicit_enable_and_a_key(monkeypatch, enabled, key, expected):
    definitions = []

    def factory(_settings, *, tools):
        definitions.extend(tools)
        return FakeModel()

    monkeypatch.setattr("syncwrite_ai.bootstrap.GeminiModel", factory)
    app = create_app(Settings(_env_file=None, web_search_enabled=enabled, tavily_api_key=key))
    async with app.router.lifespan_context(app):
        assert (app.state.services.web_search is not None) is expected
    assert any(tool.name == "search_web" for tool in definitions) is expected
