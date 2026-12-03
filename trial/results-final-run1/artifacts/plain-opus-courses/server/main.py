"""Entry point: reads PORT, opens the database, applies the migrations, starts uvicorn."""

from __future__ import annotations

import os

import uvicorn

from server.app import create_app
from server.database import make_engine, migrate


def main() -> None:
    port = int(os.environ.get("PORT") or "3000")
    engine = make_engine(os.environ.get("SQLITE_PATH") or None)
    migrate(engine)
    app = create_app(engine)
    uvicorn.run(app, host=os.environ.get("HOST", "0.0.0.0"), port=port)


if __name__ == "__main__":
    main()
