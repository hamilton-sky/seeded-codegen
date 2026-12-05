"""
Starts the app: opens the database, then listens on PORT (3000 when unset). Copied as is into every generated Python
app (server/main.py); ``npm start`` runs it with the app's own .venv.
"""

import os
import re
import sys

import uvicorn

from server.app import create_app
from server.db import open_db
from server.http import StartupError


def port_from(raw: str) -> int | None:
    """PORT as the TypeScript app reads it: digits only, at most 65535; None when it is not that."""
    if re.fullmatch(r"[0-9]+", raw) is None or len(raw.lstrip("0")) > 5 or int(raw) > 65535:
        return None
    return int(raw)


def main() -> None:
    """Checks PORT, opens the database (``SQLITE_PATH``, or in memory), and serves the app until stopped."""
    raw = os.environ.get("PORT", "3000")
    port = port_from(raw)
    if port is None:
        print(f'PORT must be a whole number from 0 to 65535; got "{raw}"', file=sys.stderr)
        sys.exit(1)
    db = open_db(os.environ.get("SQLITE_PATH") or None)
    try:
        app = create_app(db)
    except StartupError as e:
        print(e, file=sys.stderr)
        sys.exit(1)
    print(f"listening on port {port}", flush=True)
    uvicorn.run(app, host="0.0.0.0", port=port, log_level="warning")


if __name__ == "__main__":
    main()
