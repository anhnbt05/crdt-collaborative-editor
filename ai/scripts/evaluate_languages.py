"""Opt-in model evaluation using synthetic examples only; never called by tests or the API."""

import argparse
import asyncio
import json
from pathlib import Path

from syncwrite_ai.agent.contracts import ModelTurn, UserMessage
from syncwrite_ai.core.config import Settings
from syncwrite_ai.core.errors import ServiceError
from syncwrite_ai.integrations.gemini import GeminiModel
from syncwrite_ai.prompts.agent import SYSTEM_V2
from syncwrite_ai.prompts.drafting import DRAFT_V2

CASES = Path(__file__).resolve().parents[1] / "evals" / "language-cases.json"


async def evaluate(cases: list[dict]) -> None:
    model = GeminiModel(Settings())
    try:
        for case in cases:
            if case["task"] == "draft":
                payload = json.dumps(
                    {"instruction": case["instruction"], "text": case["text"]}, ensure_ascii=False
                )
                contents, prompt = [UserMessage(payload)], DRAFT_V2
            else:
                contents = [
                    UserMessage(message["content"])
                    if message["role"] == "user"
                    else ModelTurn(text=message["content"])
                    for message in case["messages"]
                ]
                prompt = SYSTEM_V2
            turn = await model.generate(contents, prompt, use_tools=False)
            print(
                json.dumps(
                    {
                        "case": case["id"],
                        "expected": case["expected"],
                        "actual": turn.text,
                        "input_tokens": turn.input_tokens,
                        "output_tokens": turn.output_tokens,
                    },
                    ensure_ascii=False,
                )
            )
    finally:
        await model.close()


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--case", help="Run one case ID instead of the whole set")
    parser.add_argument(
        "--run-live", action="store_true", help="Allow calls consuming Gemini quota"
    )
    args = parser.parse_args()
    cases = json.loads(CASES.read_text(encoding="utf-8"))
    if args.case:
        cases = [case for case in cases if case["id"] == args.case]
        if not cases:
            parser.error("Unknown case ID")
    if not args.run_live:
        print(f"Dry run: {len(cases)} cases; no network calls. Add --run-live to use Gemini quota.")
        for case in cases:
            print(f"{case['id']}: {case['expected']}")
        return
    try:
        asyncio.run(evaluate(cases))
    except ServiceError as error:
        parser.exit(1, f"Evaluation stopped: {error.code}\n")


if __name__ == "__main__":
    main()
