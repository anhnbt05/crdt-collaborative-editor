"""Check model metadata; --probe additionally makes one tiny generation request, without retries."""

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
    if not settings.gemini_api_key.get_secret_value() or not settings.gemini_model:
        parser.exit(1, "GEMINI_API_KEY and GEMINI_MODEL must be configured.\n")
    client = genai.Client(
        api_key=settings.gemini_api_key.get_secret_value(),
        http_options=types.HttpOptions(
            timeout=15000, retry_options=types.HttpRetryOptions(attempts=1)
        ),
    )
    try:
        model = client.models.get(model=settings.gemini_model)
        print(
            json.dumps(
                {
                    "model_available": True,
                    "supports_generation": "generateContent" in (model.supported_actions or []),
                }
            )
        )
        if args.probe:
            client.models.generate_content(
                model=settings.gemini_model,
                contents="Reply OK.",
                config=types.GenerateContentConfig(
                    max_output_tokens=8,
                    store=False,
                    automatic_continuation=False,
                    automatic_function_calling=types.AutomaticFunctionCallingConfig(disable=True),
                ),
            )
            print(json.dumps({"generation_http_status": 200}))
    except errors.APIError as error:
        print(
            json.dumps(
                {
                    "http_status": error.code,
                    "error": provider_error(error.code, error.details).code,
                    "quota_zero": quota_has_zero_limit(error.details),
                }
            )
        )
    except Exception:
        parser.exit(1, "Provider diagnostic failed; no credentials or response body were logged.\n")
    finally:
        client.close()


if __name__ == "__main__":
    main()
