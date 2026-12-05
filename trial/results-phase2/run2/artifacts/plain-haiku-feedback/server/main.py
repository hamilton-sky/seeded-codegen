import os

import uvicorn

from server.app import create_app
from server.db import make_engine, make_sessionmaker, migrate


def main() -> None:
    port = int(os.environ.get("PORT", "3000"))
    location = os.environ.get("SQLITE_PATH", ":memory:")
    engine = make_engine(location)
    migrate(engine)
    app = create_app(make_sessionmaker(engine))
    uvicorn.run(app, host="0.0.0.0", port=port, log_level="warning")


if __name__ == "__main__":
    main()
