import os

import uvicorn

from .app import create_app
from .db import make_engine, migrate


def main() -> None:
    port = int(os.environ.get("PORT", "3000"))
    engine = make_engine(os.environ.get("SQLITE_PATH") or None)
    migrate(engine)
    app = create_app(engine)
    uvicorn.run(app, host="0.0.0.0", port=port)


if __name__ == "__main__":
    main()
