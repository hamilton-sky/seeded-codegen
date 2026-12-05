"""Entry point: reads PORT, opens the database, applies the migrations, starts uvicorn."""

import os

import uvicorn

from server.app import create_app
from server.db import make_engine, migrate


def main() -> None:
    port = int(os.environ.get("PORT", "3000"))
    engine = make_engine(os.environ.get("SQLITE_PATH", ""))
    migrate(engine)
    uvicorn.run(create_app(engine), host="0.0.0.0", port=port, log_level="warning")


if __name__ == "__main__":
    main()
