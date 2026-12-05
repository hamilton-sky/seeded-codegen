from __future__ import annotations

import os

import uvicorn

from .app import create_app
from .db import make_engine, migrate


def main() -> None:
    port = int(os.environ.get("PORT", "3000"))
    path = os.environ.get("SQLITE_PATH", "")
    engine = make_engine(f"sqlite:///{path}" if path else "sqlite://")
    migrate(engine)
    uvicorn.run(create_app(engine), host="0.0.0.0", port=port)


if __name__ == "__main__":
    main()
