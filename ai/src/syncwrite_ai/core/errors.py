"""Stable error codes; callers must not expose upstream error bodies."""


class ServiceError(Exception):
    def __init__(self, code: str, status: int = 400):
        super().__init__(code)
        self.code = code
        self.status = status
