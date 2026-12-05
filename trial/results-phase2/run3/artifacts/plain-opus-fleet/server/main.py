"""Start the server: open SQLite, migrate, run uvicorn on PORT."""

from __future__ import annotations

import os

import uvicorn

from .app import create_app
from .db import make_engine, migrate


def main() -> None:
    engine = make_engine(os.environ.get("SQLITE_PATH") or None)
    migrate(engine)
    app = create_app(engine)
    port = int(os.environ.get("PORT") or "3000")
    uvicorn.run(app, host="0.0.0.0", port=port, log_level="warning")


if __name__ == "__main__":
    main()
