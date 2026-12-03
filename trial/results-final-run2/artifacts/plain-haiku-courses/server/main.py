"""Entry point: reads PORT and SQLITE_PATH, migrates the database, and serves the API and the built UI."""

import os
from pathlib import Path

import uvicorn

from server.app import create_app
from server.db import make_engine, migrate

ROOT = Path(__file__).resolve().parent.parent
WEB_DIR = ROOT / "dist" / "web"


def main() -> None:
    port = int(os.environ.get("PORT", "3000"))
    sqlite_path = os.environ.get("SQLITE_PATH", "")
    engine = make_engine(f"sqlite:///{sqlite_path}" if sqlite_path else "sqlite://")
    migrate(engine)
    uvicorn.run(create_app(engine, WEB_DIR), host="0.0.0.0", port=port)


if __name__ == "__main__":
    main()
