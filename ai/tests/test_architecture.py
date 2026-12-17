"""Guard the dependency boundaries requested for this Python service."""

import ast
from importlib.util import resolve_name
from pathlib import Path

ROOT = Path(__file__).parents[1] / "src" / "syncwrite_ai"


def imports(path: Path) -> list[str]:
    package = ".".join(("syncwrite_ai", *path.relative_to(ROOT).parts[:-1]))
    dependencies = []
    for node in ast.walk(ast.parse(path.read_text(encoding="utf-8"))):
        if isinstance(node, ast.Import):
            dependencies.extend(alias.name for alias in node.names)
        elif isinstance(node, ast.ImportFrom):
            module = node.module or ""
            dependencies.append(
                resolve_name("." * node.level + module, package) if node.level else module
            )
    return dependencies


def test_business_logic_does_not_import_http_or_vendor_adapters():
    failures = []
    for area in ("agent", "tools", "rag", "actions", "core", "prompts", "memory"):
        for path in (ROOT / area).rglob("*.py"):
            for module in imports(path):
                if module.split(".")[0] in {"google", "fastapi", "httpx", "starlette"} or (
                    module.startswith(
                        ("syncwrite_ai.api", "syncwrite_ai.integrations", "syncwrite_ai.bootstrap")
                    )
                ):
                    failures.append(f"{path.relative_to(ROOT)} imports {module}")
    assert not failures, "\n".join(failures)


def test_only_bootstrap_selects_concrete_adapters():
    for path in (ROOT / "api").rglob("*.py"):
        assert not any(
            module.startswith(("syncwrite_ai.integrations", "syncwrite_ai.bootstrap"))
            for module in imports(path)
        ), str(path)


def test_package_root_contains_only_entry_point_and_composition():
    assert {path.name for path in ROOT.glob("*.py")} == {"__init__.py", "main.py", "bootstrap.py"}
