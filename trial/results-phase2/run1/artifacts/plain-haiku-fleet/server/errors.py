class ApiError(Exception):
    """A refusal that the API answers as JSON {"error": message} with this status."""

    def __init__(self, status: int, message: str) -> None:
        super().__init__(message)
        self.status = status
        self.message = message
