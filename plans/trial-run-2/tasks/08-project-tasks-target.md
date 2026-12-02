# Wire the project tasks target

Type: task
Status: resolved
Blocked by: 06
Test first: no
Level: 2
Acceptance: npm run build --silent && node --test plans/trial-run-2/acceptance/story_8_project_tasks_target.test.mjs
Touches: targets/projects/, trial/acceptance/08-projects.test.mjs, targets/README.md

This ticket builds spec.md § Story 8, following the pattern ticket 06 set for booking (blocked by 06 for
it, and for `accept-backend.mjs` copying `custom/`). `Test first: no`, for the reason ticket 06 gives.

- `targets/projects/requests.md` (new): the rules of spec.md § Interfaces (projects) and the common rules,
  in the user's voice, with every name in the form the requests test needs.
- `trial/acceptance/08-projects.test.mjs` (new): from `requests.md` alone, starting with
  `startApp(APP_DIR, '/projects')`. One `test` per rule:
  - project and task validation (an unknown `projectId` is 400);
  - task defaults (`todo`; a status in the create body is ignored);
  - each allowed move;
  - refused moves: `todo`→`done`, and anything from `done`;
  - the same status is accepted;
  - an unknown status is 400;
  - close refused while a task is open, then allowed once all are `done`;
  - closing a closed project is 409;
  - adding a task to a closed project is 409;
  - reopen, and reopening an open project is 409;
  - the nested list, and 404s;
  - project delete refused while it has tasks;
  - deletes answer 204.
- `targets/projects/spec.json` (new): `Project` and `Task` at `/projects` and `/tasks`, with `projectId`
  restrict and `nestedList`. Hooks on `Task` (`beforeCreate`, `beforeUpdate`), and the actions `close`
  and `reopen` on `Project`. `Task.status` has `values: ["todo", "doing", "done"]` and the default `todo`
  (ticket 06), so a status that is not one of the three is a 400 from the spec, on create and on `PATCH`.
  `Project.status` stays a plain string with the default `open`; only the hooks and actions set it.
- `targets/projects/custom/src/server/*.custom.ts`: the allowed moves (the three values are the spec's);
  the server-set fields; no
  task on a closed project; and `close`/`reopen` reading the project's tasks through `ctx.db`.
- `targets/projects/target.json` and `targets/projects/workflows/projects_workflow.json` (both new), built with the
  book's blocks and validated with `trial/stepper.mjs validate`:
  - in the UI: add a project and a task, and click Close;
  - over HTTP: move the task to `doing`. Status changes stay on HTTP, because a free-text status field
    may fairly be a select in a plain app, and the contract does not fix that;
  - over HTTP: the close answered 409 while the task was open;
  - finish the task over HTTP, then Close in the UI succeeds (the project shows `closed`);
  - over HTTP: a new task on it is 409.
- `targets/README.md`: add projects to the table as wired.

## Not in this ticket

- `accept-backend.mjs`: ticket 06 already made it copy `custom/`.
- The `values` field option: ticket 06. A state-machine feature in the spec: out of scope; the custom file
  holds the moves.

## Done when

- The unit tests pass, the requests test with projects wired included.
- `node trial/accept-backend.mjs projects` prints `projects: <N> passed, 0 failed`.
- `node trial/stepper.mjs validate --spec targets/projects/spec.json --name projects targets/projects/workflows/projects_workflow.json`
  prints `1 valid, 0 invalid`.
- `node trial/accept-ui.mjs projects` prints `projects: 1 workflows passed, 0 failed`.
- Every projects rule in spec.md § Interfaces has a test (the reviewer checks by reading).

```check
# The conductor runs this block before review.
$ npm run build --silent && node --test "dist/**/*.test.js"
prints # fail 0
$ npm run build --silent && node trial/accept-backend.mjs projects
prints passed, 0 failed
needs the network
$ npm run build --silent && node trial/stepper.mjs validate --spec targets/projects/spec.json --name projects targets/projects/workflows/projects_workflow.json
prints 1 valid, 0 invalid
needs the stepper checkout on main 491814f or later and /home/claude/.stepper-venv
$ npm run build --silent && node trial/accept-ui.mjs projects
prints 1 workflows passed, 0 failed
needs the network, the stepper checkout, /home/claude/.stepper-venv and the browser at /opt/pw-browsers/chromium
```

## Reference

- spec.md § Story 8, § Interfaces (common and projects)
- `targets/booking/` once ticket 06 has built it: the pattern

## Answer

Work started at 3992ac2549273086f77b440895ff3514e2fffa6e. `Test first: no`, so one commit (code, acceptance file,
ticket, map, learnings).

**Built**

- `targets/projects/requests.md` (new): spec.md § Interfaces (projects) and the common rules in the user's voice.
  Every name the checks use is in backticks, paths as `/projects`, `/tasks`, `GET /projects/<id>/tasks`,
  `PATCH /tasks/<id>`, `POST /projects/<id>/close`, `POST /projects/<id>/reopen`.
- `targets/projects/spec.json` (new): `Project` (`name`; `status` plain string default `open`; create/list/get/delete;
  `beforeCreate`; actions `close` and `reopen`) and `Task` (`title`; `status` with `values: ["todo", "doing",
  "done"]` and default `todo`; ref `projectId` → Project restrict + `nestedList`; create/list/get/update/delete;
  `beforeCreate`, `beforeUpdate`).
- `targets/projects/target.json` (new): `{"spec": "targets/projects/spec.json", "acceptance": "trial/acceptance/08-projects.test.mjs"}`.
- `targets/projects/custom/src/server/project.custom.ts` (new): `beforeCreate` forces `open`; `close` refuses a
  closed project (409), then reads through `ctx.db` for a task of the project whose status is not `done` (409 naming
  its status), else sets `closed`; `reopen` refuses a project that is not closed (409), else sets `open`.
- `targets/projects/custom/src/server/task.custom.ts` (new): `beforeCreate` reads the project through `ctx.db` (none:
  400, closed: 409) and forces `todo`; `beforeUpdate` allows a status change only along `todo`→`doing`,
  `doing`→`done`, `doing`→`todo` (the same status always passes), else 409 before anything is written, and a
  `projectId` change must name an open project (same 400/409).
- `targets/projects/workflows/projects_workflow.json` (new, 24 steps, UI:/API:): in the UI add a project (detail
  shows `open`) and a task (detail shows `todo`), then click Close, which is refused (`expect_error: true`); over
  HTTP move the task to `doing`, a close is 409 with an `error`, the project is still `open`; over HTTP finish the
  task; Close in the UI succeeds (detail shows `closed`); over HTTP the project is `closed`, a new task on it is 409
  with an `error`, and the project still lists one task.
- `trial/acceptance/08-projects.test.mjs` (new, 14 tests, from requests.md, `startApp(APP_DIR, '/projects')`).
- `targets/README.md`: `projects` in the table as wired ("Yes: phase 4 run 2"), the paragraph under the table names
  its spec, `custom/` and acceptance file, and "How to run them" lists it with booking and orders for the `custom/`
  copy (the paragraph's last two lines rewrapped to stay under 120 columns).

**Proof** (all run after the last code edit; the stepper checkout's status still only `?? stepper/sites/db/`)

- The unit tests, the requests test with projects wired included: `npm run build --silent && node --test
  dist/phase4-requests.test.js dist/phase4-docs.test.js` gave `# tests 18`, `# pass 18`, `# fail 0`, including
  `ok 17 - targets/projects/requests.md names every field, query parameter, path segment and status its checks use`.
  `dist/phase4-driver.test.js dist/phase4-judge.test.js dist/phase4-plain.test.js dist/phase4-seeded.test.js`:
  114/114. The whole Test command: left to the conductor's gate.
- `node trial/accept-backend.mjs projects`: `projects: 14 passed, 0 failed` then `14 passed, 0 failed`, exit 0.
  Against the app built from the spec with the generator's stubs (no `custom/`), the same file gives 6 pass, 8 fail:
  the 8 are the server-set statuses, refused moves, close, closed-close, closed-project task, reopen and
  delete-while-closed tests, so they do reach the custom rules.
- `node trial/stepper.mjs validate --spec targets/projects/spec.json --name projects targets/projects/workflows/projects_workflow.json`:
  `projects_workflow: valid`, `1 valid, 0 invalid`, exit 0.
- `node trial/accept-ui.mjs projects`: `projects_workflow: passed`, `projects: 1 workflows passed, 0 failed, 22
  screenshots`, exit 0.
- Extra: `node --test plans/trial-run-2/acceptance/story_8_project_tasks_target.test.mjs`: `# tests 15`, `# pass 15`,
  `# fail 0`.
- Every projects rule of spec.md § Interfaces has a test in `08-projects.test.mjs` (for the reviewer to check by
  reading):
  - project `name` required (400), starts `open` (a sent `status` ignored), add/list/look up: test 1;
  - task `projectId` existing (400, also missing) and `title` required (400), nothing stored: test 2;
  - task starts `todo`, a sent `status` ignored: test 3;
  - each allowed move `todo`→`doing`, `doing`→`todo`, `doing`→`done`: test 4;
  - refused moves `todo`→`done`, `done`→`todo`, `done`→`doing` are 409 and the task (title too) is unchanged: test 5;
  - the same status is accepted (`todo`, `doing`, `done`), and `PATCH` of a title alone: test 6;
  - an unknown `status` is 400 on `PATCH` and on create: test 7;
  - close 409 while any task is `todo` or `doing` (project stays `open`), then closes once all are `done`; a project
    with no task closes: test 8;
  - closing a closed project is 409: test 9;
  - adding a task to a closed project is 409 and stores nothing: test 10;
  - reopen; reopening an open project is 409; tasks can be added again: test 11;
  - `GET /tasks`, `GET /tasks/<id>`, `GET /projects/<id>/tasks` and the 404s (unknown project's tasks, task, close,
    reopen, deletes): test 12;
  - a project with tasks cannot be deleted (409), open or closed: test 13;
  - deletes answer 204 with no body (task, then the emptied project): test 14;
  - common rules: an `error` body on every 400/409 and on the nested-list 404.

**Decisions**

- `Project` gets a `beforeCreate` hook, which the ticket's spec bullet does not list (it names Task's hooks). Without
  it a create body `{"status": "closed"}` would store a closed project, and requests.md (spec.md: "The server sets
  the status") says the status is the server's. It is inside `targets/projects/`, and the bullet's "only the hooks and
  actions set it" reads as asking for it.
- `Task.status` uses `values` with default `todo`, as the ticket says. So a create body with an unknown status is 400
  (the spec checks the body before any hook), while a valid one is ignored; requests.md states both, and spec.md says
  "A `status` that is not one of the three is 400" without limiting it to `PATCH`.
- The UI workflow clicks Close twice: once refused while the task is `todo` (`expect_error: true`, which also checks
  the row is unchanged), and once after the task is done. The ticket's first bullet ("add a project and a task, and
  click Close") and its fourth ("Close in the UI succeeds") are both covered; the 409 is still checked over HTTP.
- `beforeUpdate` also guards a `projectId` change (the generated update schema accepts one): it must name an existing
  (400) and open (409) project, so a task cannot reach a closed project through `PATCH` either. requests.md says
  `PATCH` takes `title` and/or `status`, so no test or request line covers moving a task; nothing checks it.
- `close` checks the project's own status first, so closing a closed project is 409 for that reason even when every
  task is done.

**Shortcuts taken**

- None.

**For later tickets**

- 09: `projects` is wired (target.json + workflows/), so the driver, judge and report pick it up as a rule target with
  `projects_workflow`; that makes the three complex targets wired.
- A `values` field with a default renders as a select starting on `Choose…`; leaving it out of `<t>_create`'s
  `values` still creates the row (here the task's `beforeCreate` sets `todo` whatever is sent, so this run does not
  show what the form sends for an unchosen select).
