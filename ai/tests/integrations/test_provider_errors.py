import pytest

from syncwrite_ai.integrations.gemini_errors import (
    provider_error,
    quota_has_zero_limit,
    retry_delay,
)


@pytest.mark.parametrize(
    "value,expected", [("120s", 120), ("1.5s", 1.5), ("bad", 0), ("NaNs", 0), ("infs", 0)]
)
def test_structured_retry_delay(value, expected):
    assert (
        retry_delay(
            {
                "error": {
                    "details": [
                        {"@type": "type.googleapis.com/google.rpc.RetryInfo", "retryDelay": value}
                    ]
                }
            }
        )
        == expected
    )
    assert retry_delay(None) == 0


@pytest.mark.parametrize(
    "code,expected",
    [
        (400, "gemini_invalid_request"),
        (401, "gemini_invalid_api_key"),
        (403, "gemini_access_denied"),
        (404, "gemini_model_not_found"),
        (429, "gemini_rate_limited"),
        (503, "gemini_overloaded"),
    ],
)
def test_model_and_quota_errors_have_distinct_sanitized_codes(code, expected):
    result = provider_error(code, {"error": {"message": "private upstream response"}})
    assert result.code == expected
    assert "private" not in str(result)
    assert result.status == (429 if code == 429 else 502)


@pytest.mark.parametrize("value", [0, "0"])
def test_zero_limit_is_not_reported_as_a_temporary_rate_limit(value):
    details = {
        "error": {
            "details": [
                {
                    "@type": "type.googleapis.com/google.rpc.QuotaFailure",
                    "violations": [{"quotaValue": value}],
                }
            ]
        }
    }
    assert provider_error(429, details).code == "gemini_quota_unavailable"


@pytest.mark.parametrize(
    "details",
    [None, {}, {"error": None}, {"details": [{"@type": "QuotaFailure", "violations": None}]}],
)
def test_missing_quota_details_do_not_invent_a_zero_limit(details):
    assert quota_has_zero_limit(details) is False


@pytest.mark.parametrize("limit,expected", [("0", True), ("10", False), ("0.5", False)])
def test_generate_content_message_limit_requires_structured_quota_evidence(limit, expected):
    details = {
        "error": {
            "message": (
                f"Quota exceeded for metric: generate_content_free_tier_requests, limit: {limit}"
            ),
            "details": [
                {
                    "@type": "type.googleapis.com/google.rpc.QuotaFailure",
                    "violations": [{"quotaId": "GenerateRequests-FreeTier"}],
                }
            ],
        }
    }
    assert quota_has_zero_limit(details) is expected
    assert quota_has_zero_limit({"error": {"message": details["error"]["message"]}}) is False
