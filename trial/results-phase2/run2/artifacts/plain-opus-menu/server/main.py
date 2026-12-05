"""Entry point: read PORT, open the database, apply the migrations, serve."""

from __future__ import annotations

import os

import uvicorn

from .app import create_app
from .db import make_engine


def main() -> None:
    port = int(os.environ.get("PORT", "3000"))
    engine = make_engine(os.environ.get("SQLITE_PATH") or None)
    app = create_app(engine)
    uvicorn.run(app, host="0.0.0.0", port=port, log_level="warning")


if __name__ == "__main__":
    main()
