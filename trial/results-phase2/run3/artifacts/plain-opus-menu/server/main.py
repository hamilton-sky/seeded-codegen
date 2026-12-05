"""Entry point: open the database, migrate it, serve the app."""

from __future__ import annotations

import os

import uvicorn

from .app import create_app
from .db import make_engine, migrate


def main() -> None:
    port = int(os.environ.get("PORT") or "3000")
    engine = make_engine()
    migrate(engine)
    app = create_app(engine)
    uvicorn.run(app, host="0.0.0.0", port=port)


if __name__ == "__main__":
    main()
