"""Entry point: python -m server.main"""

from __future__ import annotations

import os

import uvicorn

from server.app import create_app
from server.db import engine_from_env


def main() -> None:
    port = int(os.environ.get("PORT") or "3000")
    app = create_app(engine_from_env())
    uvicorn.run(app, host="0.0.0.0", port=port, log_level="info")


if __name__ == "__main__":
    main()
