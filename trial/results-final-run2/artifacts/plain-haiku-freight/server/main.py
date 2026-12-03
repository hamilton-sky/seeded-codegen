"""Entry point: reads PORT and SQLITE_PATH, migrates the database, and serves the app with uvicorn."""

import os

import uvicorn

from server.app import create_app
from server.db import MEMORY_URL, make_engine, migrate


def main() -> None:
    port = int(os.environ.get("PORT", "3000"))
    sqlite_path = os.environ.get("SQLITE_PATH")
    url = f"sqlite:///{sqlite_path}" if sqlite_path else MEMORY_URL
    engine = make_engine(url)
    migrate(engine)
    app = create_app(engine)
    uvicorn.run(app, host="0.0.0.0", port=port, log_level="warning")


if __name__ == "__main__":
    main()
