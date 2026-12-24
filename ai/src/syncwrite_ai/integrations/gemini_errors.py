"""Classify provider failures without exposing response bodies, account IDs or credentials."""

import re
from math import isfinite

from ..core.errors import ServiceError


def retry_delay(details: object) -> float:
    """Read Google's structured RetryInfo; never echo its surrounding payload."""
    root = details.get("error", details) if isinstance(details, dict) else details
    entries = root.get("details", []) if isinstance(root, dict) else root
    if not isinstance(entries, list):
        return 0
    delay = 0.0
    for entry in entries:
        if not isinstance(entry, dict) or not str(entry.get("@type", "")).endswith("RetryInfo"):
            continue
        value = entry.get("retryDelay", "")
        try:
            seconds = float(value.removesuffix("s")) if isinstance(value, str) else 0
        except ValueError:
            continue
        if isfinite(seconds) and seconds > delay:
            delay = seconds
    return delay


def quota_has_zero_limit(details: object) -> bool:
    message = ""
    if isinstance(details, dict):
        root = details.get("error", details)
        entries = root.get("details", []) if isinstance(root, dict) else []
        message = root.get("message", "") if isinstance(root, dict) else ""
    else:
        entries = details if isinstance(details, list) else []
    if not isinstance(entries, list):
        return False
    quota_failure = False
    for entry in entries:
        if not isinstance(entry, dict) or not str(entry.get("@type", "")).endswith("QuotaFailure"):
            continue
        violations = entry.get("violations", [])
        if not isinstance(violations, list):
            continue
        quota_failure = quota_failure or any(isinstance(item, dict) for item in violations)
        for violation in violations:
            if isinstance(violation, dict) and violation.get("quotaValue") in ("0", 0):
                return True
    # GenerateContent can omit quotaValue from QuotaFailure while reporting the
    # effective limit only in its message. Read it only alongside structured quota
    # evidence; never forward that message (which can contain account metadata).
    return bool(
        quota_failure
        and isinstance(message, str)
        and re.search(r"\blimit\s*:\s*0(?![\d.])", message, re.IGNORECASE)
    )


def provider_error(code: int, details: object) -> ServiceError:
    if code == 429:
        return ServiceError(
            "gemini_quota_unavailable" if quota_has_zero_limit(details) else "gemini_rate_limited",
            429,
            retry_after=retry_delay(details) or None,
        )
    return ServiceError(
        {
            400: "gemini_invalid_request",
            401: "gemini_invalid_api_key",
            403: "gemini_access_denied",
            404: "gemini_model_not_found",
            500: "gemini_server_error",
            502: "gemini_server_error",
            503: "gemini_overloaded",
            504: "gemini_timeout",
        }.get(code, "gemini_failed"),
        502,
        retry_after=retry_delay(details) or None,
    )
