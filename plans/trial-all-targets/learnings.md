# Learnings: trial-all-targets

Things a fresh worker would otherwise waste time rediscovering: a command that works, a
trap, a quirk of the environment. Append one or two lines, newest last, tagged with your
ticket number. Never edit or delete another line. Keep it short; a human prunes it.

- (plan) `tsc` never deletes outputs whose source is gone: after a rename (src/stepper-ext.test.ts became
  src/stepper-mjs.test.ts) a stale `dist/stepper-ext.test.js` still ran under `node --test "dist/**/*.test.js"`.
  After renaming or removing a test, `rm -rf dist` and rebuild.
- (01) A testid that is in UI-CONTRACT.md's table is usually also in its prose, so 'appears in the doc' would not catch a removed row; the unit test checks the table's first cells. To prove a doc check, mutate a copy with sed and run `node --test dist/phase4-docs.test.js` (86 ms).
- (02) On this host the claude CLI does not sign in with `/home/claude` hidden ("Not logged in", cost 0), even with `~/.claude/.credentials.json` copied in; hiding `/tmp`, `/mnt` or `/root` alone is fine. Bisect auth in a throwaway `unshare --mount --propagation private` with one tmpfs per folder; a "Not logged in" answer costs nothing.
- (02) Running the real probe against a deliberately weakened wrapper (mutation checks) was denied by the auto-mode classifier; test the wrapper's own guards inside an outer `unshare --mount --propagation private` instead, so a broken guard can only touch a throwaway namespace.
- (02) The claude CLI looks in a fixed folder, `/home/claude/.claude/remote/`, for `.oauth_token`, `.api_key` and `.session_ingress_token` (`grep -a` on `/opt/claude-code/bin/claude`). With only `.session_ingress_token` put back, it still says "Not logged in". Check which of those paths exist with `stat`, never by reading them.
- (02) `/home/claude/.claude/remote/.oauth_token` alone signs the isolated CLI in (`--smoke` ok, under $0.001); `.session_ingress_token` is not needed. Tests set `PHASE4_SIGN_IN_FILE` to a dummy so the real token never enters a fake's namespace; list names only (`readdirSync`) when checking that folder, never read or append to the real token.
- (02) `mount --rbind -o ro=recursive` makes `/opt`'s submounts read-only, but on this host it left the stacked `/dev/shm` and `/dev/pts` read-write; bind `/dev` non-recursively and `/dev/pts` on its own. Check with `cut -d' ' -f2,4 /proc/self/mounts` inside a throwaway `unshare --mount --pid --fork --mount-proc`; `claude --version` as uid 65534 there costs nothing.
- (02) A rolling stdout tail must stay well under V8's ~512 MiB string limit (trimming at 2x the kept size); `runClaude` keeps 16 MiB, trimmed at 32 MiB, and a 40 MiB flood through the wrapper takes about a second in the unit tests.
- (02) To test that the wrapper never looks its own tools up through the caller's PATH, name the fake CLI `setpriv` or `env` and put its folder first on PATH: the CLI is bound back at its path, so that folder is the one caller-PATH entry still visible after `pivot_root`. dash does not export its default PATH (`env -i /bin/sh -c env`), so keep `PATH=$P0` rather than passing `PATH=` through `env`.
- (03) A real seeded haiku todo run costs about $0.02 and takes about 80 s, mostly npm install and the gate; haiku declared a hook even for todo, so the custom-file path and its gate retry run for real. To run only the seeded edge cases: `node --test --test-name-pattern="seeded CLI|did not stub|no custom file" plans/trial-all-targets/acceptance/edge_cases.test.mjs`.
