from __future__ import annotations

import os

import uvicorn

from server.app import create_app
from server.db import make_engine, migrate


def database_url() -> str:
    path = os.environ.get("SQLITE_PATH", "").strip()
    return f"sqlite:///{path}" if path else "sqlite://"


def main() -> None:
    port = int(os.environ.get("PORT", "3000"))
    engine = make_engine(database_url())
    migrate(engine)
    app = create_app(engine)
    uvicorn.run(app, host="0.0.0.0", port=port, log_level="info")


if __name__ == "__main__":
    main()
