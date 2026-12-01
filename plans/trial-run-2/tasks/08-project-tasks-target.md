# Wire the project tasks target

Type: task
Status: open
Blocked by: 06, 10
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
  (ticket 10), so a status that is not one of the three is a 400 from the spec, on create and on `PATCH`.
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
- The `values` field option: ticket 10. A state-machine feature in the spec: out of scope; the custom file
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
