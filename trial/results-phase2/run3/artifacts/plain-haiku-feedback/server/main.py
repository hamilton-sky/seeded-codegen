"""Entry point: reads PORT and SQLITE_PATH, migrates the database, starts uvicorn."""

import os

import uvicorn

from server.app import create_app
from server.db import make_engine, migrate


def main() -> None:
    port = int(os.environ.get("PORT", "3000"))
    sqlite_path = os.environ.get("SQLITE_PATH")
    url = f"sqlite:///{sqlite_path}" if sqlite_path else "sqlite://"
    engine = make_engine(url)
    migrate(engine)
    uvicorn.run(create_app(engine), host="0.0.0.0", port=port)


if __name__ == "__main__":
    main()
