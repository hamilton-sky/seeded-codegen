# Learnings: python-backend

Things a fresh worker would otherwise waste time rediscovering: a command that works, a
trap, a quirk of the environment. Append one or two lines, newest last, tagged with your
ticket number. Never edit or delete another line. Keep it short; a human prunes it.
- (01) Ruff 0.17.6's *default* rule set is wide (isort, PYI041, PLR0124, BLE001, B, …): run `.venv/bin/python -m ruff check --no-cache .` on a rendered app early. A quick loop needs no gate: render with `renderPythonBackend` into a scratch folder, symlink a ready venv as `.venv`, and run ruff, mypy and pytest there.
- (01) Do not `pkill -f server.main` while an accept runner is going: every generated Python app runs as `.venv/bin/python -m server.main`.
- (01) The runtime's own tests: `cd python-runtime && <app>/.venv/bin/python -m pytest -p no:cacheprovider tests`. Starlette's TestClient decodes `%25` twice in `scope["path"]` (`a%252Fb` -> `a/b`); `raw_path` is right, so route on that.
- (02) Parity check of a scratch spec without the gate: `node -e` with `buildApiModel` + `renderTests` + `renderPytest` from `dist/`, comparing sorted titles to sorted docstrings. A copied app folder (venv included) still runs its pytest, which makes it a cheap place to mutate a router and see the right test fail.
- (03) A module ending in `_custom` is now refused by `checkPythonNames`: regen and the layout check treat any `*_custom.py` as the person's file. And `input_<module>` must not bind `n` when every sample is a constant (ruff F841): the orders target's `OrderLine` is the case.
- (03) `node trial/accept-backend.mjs --backend python <targets>` takes ~20 s per target once pip's cache is warm; story_4's acceptance file alone takes ~4 min. `targets/inventory/target.json` uses the hook-free example spec, so `custom-python/server/item_custom.py` is only exercised by building `targets/inventory/spec.json` yourself.
- (business rules) A cheap HTTP parity check: build the same spec with both backends into scratch folders, `npm start` each on its own PORT, send one scripted request list to both and diff status + body with ids and createdAt normalised; it found nothing the generated tests had missed, but it is the only check of JSON key order and messages across the two apps.
