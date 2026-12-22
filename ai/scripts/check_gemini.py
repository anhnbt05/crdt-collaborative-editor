"""Check pool metadata; --probe makes one tiny generation per model, without retries."""

import argparse
import json

from google import genai
from google.genai import errors, types

from syncwrite_ai.core.config import Settings
from syncwrite_ai.integrations.gemini_errors import provider_error, quota_has_zero_limit


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--probe", action="store_true")
    args = parser.parse_args()
    settings = Settings()
    models = list(
        dict.fromkeys(
            [
                *settings.primary_models,
                *([settings.gemini_fallback_model] if settings.gemini_fallback_model else []),
            ]
        )
    )
    if not settings.gemini_api_key.get_secret_value() or not settings.primary_models:
        parser.exit(1, "GEMINI_API_KEY and GEMINI_MODELS (or GEMINI_MODEL) must be configured.\n")
    client = genai.Client(
        api_key=settings.gemini_api_key.get_secret_value(),
        http_options=types.HttpOptions(
            timeout=15000, retry_options=types.HttpRetryOptions(attempts=1)
        ),
    )
    failed = False
    try:
        for name in models:
            try:
                model = client.models.get(model=name)
                supported = "generateContent" in (model.supported_actions or [])
                print(
                    json.dumps(
                        {"model": name, "model_available": True, "supports_generation": supported}
                    )
                )
                if not supported:
                    failed = True
                    continue
                if args.probe:
                    client.models.generate_content(
                        model=name,
                        contents="Reply OK.",
                        config=types.GenerateContentConfig(
                            max_output_tokens=8,
                            store=False,
                            automatic_continuation=False,
                            automatic_function_calling=types.AutomaticFunctionCallingConfig(
                                disable=True
                            ),
                        ),
                    )
                    print(json.dumps({"model": name, "generation_http_status": 200}))
            except errors.APIError as error:
                failed = True
                print(
                    json.dumps(
                        {
                            "model": name,
                            "http_status": error.code,
                            "error": provider_error(error.code, error.details).code,
                            "quota_zero": quota_has_zero_limit(error.details),
                        }
                    )
                )
            except Exception:
                parser.exit(1, "Provider diagnostic failed; no response body was logged.\n")
    finally:
        client.close()
    if failed:
        parser.exit(1, "At least one configured model is unavailable or incompatible.\n")


if __name__ == "__main__":
    main()
