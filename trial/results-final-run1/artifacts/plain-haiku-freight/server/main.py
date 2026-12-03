"""Entry point: reads PORT and SQLITE_PATH, opens the database, applies migrations, starts uvicorn."""

from __future__ import annotations

import os

import uvicorn

from server.app import create_app


def database_url_from_env() -> str:
    path = os.environ.get("SQLITE_PATH", "").strip()
    if not path or path == ":memory:":
        return ":memory:"
    return f"sqlite:///{path}"


def main() -> None:
    port = int(os.environ.get("PORT", "3000"))
    app = create_app(database_url_from_env())
    uvicorn.run(app, host="0.0.0.0", port=port, log_level="warning")


if __name__ == "__main__":
    main()
