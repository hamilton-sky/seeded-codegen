"""Entry point: reads PORT and SQLITE_PATH, applies migrations, and starts uvicorn."""

import os

import uvicorn

from server.app import create_app


def main() -> None:
    port = int(os.environ.get("PORT", "3000"))
    sqlite_path = os.environ.get("SQLITE_PATH") or None
    app = create_app(sqlite_path)
    uvicorn.run(app, host="0.0.0.0", port=port)


if __name__ == "__main__":
    main()
