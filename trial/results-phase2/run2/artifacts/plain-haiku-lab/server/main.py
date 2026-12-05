"""Start the server: read PORT and SQLITE_PATH, migrate the database, serve on PORT."""

import os

import uvicorn

from server.app import create_app
from server.db import Database


def main() -> None:
    port = int(os.environ.get("PORT", "3000"))
    db = Database(os.environ.get("SQLITE_PATH", ""))
    db.migrate()
    uvicorn.run(create_app(db), host="0.0.0.0", port=port)


if __name__ == "__main__":
    main()
