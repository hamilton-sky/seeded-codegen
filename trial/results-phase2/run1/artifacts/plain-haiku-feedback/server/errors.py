from __future__ import annotations


class ApiError(Exception):
    """A refusal the API answers with `status` and `{"error": message}`."""

    def __init__(self, status: int, message: str) -> None:
        super().__init__(message)
        self.status = status
        self.message = message
