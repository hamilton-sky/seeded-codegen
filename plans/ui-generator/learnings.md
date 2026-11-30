# Learnings: ui-generator

Things a fresh worker would otherwise waste time rediscovering: a command that works, a
trap, a quirk of the environment. Append one or two lines, newest last, tagged with your
ticket number. Never edit or delete another line. Keep it short; a human prunes it.
- (01) A `--ui todo` app generates and gates in about 20 s (`node dist/backend/build.js examples/http/todos.spec.json out/x --ui todo`). Traversal checks must send the path raw (`http.request` or `curl --path-as-is`): `fetch` normalises `%2e%2e` away.
- (01) `npm pack --ignore-scripts` of the e7c7820 archive is byte-for-byte reproducible, so `pack.mjs --check` compares sha256 directly.
- (01) The floor guard reads `catch {}` inside a template string as an empty catch: never paste upstream script text (e.g. panel-frame-ui theme bootstrap) into the generator; get it from the installed package at build time.
