class ApiError(Exception):
    """A refusal or a missing row, answered as JSON {"error": message} with the given status."""

    def __init__(self, status: int, message: str) -> None:
        super().__init__(message)
        self.status = status
        self.message = message
