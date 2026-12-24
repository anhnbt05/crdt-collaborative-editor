"""Stable error codes; callers must not expose upstream error bodies."""


class ServiceError(Exception):
    def __init__(self, code: str, status: int = 400, *, retry_after: float | None = None):
        super().__init__(code)
        self.code = code
        self.status = status
        self.retry_after = retry_after

    def public_data(self) -> dict[str, str | float]:
        data: dict[str, str | float] = {"error": self.code}
        if self.retry_after is not None:
            data["retry_after_seconds"] = self.retry_after
        return data
