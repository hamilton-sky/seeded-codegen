import os

import uvicorn

from server.app import create_app
from server.db import make_engine, migrate


def main() -> None:
    sqlite_path = os.environ.get("SQLITE_PATH")
    engine = make_engine(f"sqlite:///{sqlite_path}" if sqlite_path else "sqlite://")
    migrate(engine)
    app = create_app(engine)
    uvicorn.run(app, host="0.0.0.0", port=int(os.environ.get("PORT", "3000")), log_level="warning")


if __name__ == "__main__":
    main()
