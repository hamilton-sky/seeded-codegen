import os

import uvicorn

from server.app import create_app


def main() -> None:
    port = int(os.environ.get("PORT", "3000"))
    sqlite_path = os.environ.get("SQLITE_PATH")
    # Without SQLITE_PATH the data lives in memory and is lost when the server stops.
    url = f"sqlite:///{sqlite_path}" if sqlite_path else "sqlite://"
    app = create_app(url)
    uvicorn.run(app, host="0.0.0.0", port=port)


if __name__ == "__main__":
    main()
