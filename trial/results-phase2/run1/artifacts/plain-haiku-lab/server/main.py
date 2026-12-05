import os

import uvicorn

from server.app import create_app


def main() -> None:
    port = int(os.environ.get("PORT", "3000"))
    app = create_app(os.environ.get("SQLITE_PATH") or None)
    uvicorn.run(app, host="0.0.0.0", port=port)


if __name__ == "__main__":
    main()
