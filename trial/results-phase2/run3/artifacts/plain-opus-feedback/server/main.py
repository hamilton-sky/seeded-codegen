"""Start the server: read PORT, open and migrate the database, run uvicorn."""

from __future__ import annotations

import os

import uvicorn

from server.app import create_app


def main() -> None:
    port = int(os.environ.get("PORT") or "3000")
    app = create_app()
    uvicorn.run(app, host="0.0.0.0", port=port, log_level="info")


if __name__ == "__main__":
    main()
