# Targets

The generator is judged against many different sample projects, not one. Each sample project is a
**target**: a subfolder here.

## What a target is

A target is a sample project with:

- `requests.md`: what the person asks for, in plain words, as a user would say it. No spec and no code.
- Once it is wired, a `target.json` that names the target's spec and its acceptance file.
- Once it is wired, `workflows/`: stepper workflows (`<t>_<what>.json`) that judge the generated app in a
  browser, through the generated `<t>_` actions, and over HTTP, through the stepper `http` domain's `http_`
  actions. They mix both: something done in the UI is checked against the API, and something created over
  HTTP is looked for in the UI.
- Optionally, a `spec.json`: the spec the UI trial builds the target from, when the request asks for more
  than `target.json`'s spec holds. `npm run accept:ui` prefers it; `npm run accept:backend` keeps
  `target.json`'s.
- Optionally, `custom/`: hand-written files for what a spec cannot express, laid out as in the generated app
  (for example `custom/src/server/item.custom.ts`, the hooks and custom actions of `Item`).
- Beside each `custom/`, `custom-python/`: the same rules for the Python backend, with the same statuses and
  messages, laid out as in the Python app (for example `custom-python/server/item_custom.py`). `booking`, `orders`
  and `inventory` have both; no target has one without the other.

The acceptance file and the workflows are written from the request, never from the spec, so they check what
was asked for.

## target.json

```json
{"spec": "examples/http/todos.spec.json", "acceptance": "trial/acceptance/01-todos.test.mjs"}
```

- `spec`: the `ApiSpec` file the generator builds the target from.
- `acceptance`: the `node:test` file that checks the running app over HTTP.
- `backend` (optional): `"typescript"` or `"python"`, the backend the runners build the target with. Without it
  the target is TypeScript, as every shipped target is. Any other value is that target's error line, counted as
  failed, and the other targets still run. A runner's `--backend` wins over it for every target.

Both paths are relative to the repo root. They point at the existing files; nothing is copied here, so there
is one copy of each.

`target.json` has these keys and no others. A target whose UI trial needs a different spec does not add a key:
it holds that spec as `targets/<t>/spec.json`, which `npm run accept:ui` uses instead of `spec` (`inventory`
does, for archiving). `npm run accept:backend` always uses `spec`.

## The targets

| Target | What it is | Wired now |
| --- | --- | --- |
| `todo` | A todo list: titles, done or not | Yes: trial task 1 |
| `books` | A book catalog: unique ISBN, filter by author | Yes: trial task 2 |
| `contacts` | An address book: email check, sorted and paged list | Yes: trial task 3 |
| `inventory` | Warehouse stock: unique SKU, stock that can't go below zero | Yes: trial task 4 |
| `blog` | Authors and posts: nested lists, restricted delete | Yes: trial task 5 |
| `booking` | Room bookings: dates, overlapping bookings refused | Yes: phase 4 run 2 |
| `orders` | Products, orders and their lines: placing takes stock and totals the order | Yes: phase 4 run 2 |
| `projects` | Projects and their tasks: allowed status moves, a project closes once every task is done | Yes: phase 4 run 2 |
| `realworld` | The public RealWorld (Conduit) API, judged by its official API test suite | No: a later phase |
| `sky-brain-ids` | sky-brain's Identities feature, compared with the hand-written version | No: a later phase |

The first five wired targets are the trial's five tasks (`trial/tasks/`), with their specs in `examples/http/`,
their acceptance files in `trial/acceptance/` and their stepper workflows in `targets/<t>/workflows/`. `booking`
was wired for phase 4's run 2: its reference spec is `targets/booking/spec.json` (with `format: "date"` fields and a
`cancel` transition), its overlap and end-after-start rules are a hook in `targets/booking/custom/`, and its acceptance
file is `trial/acceptance/06-booking.test.mjs`. `orders` was wired the same way: its reference spec is
`targets/orders/spec.json` (order lines as their own resource, a state machine with `place` and `cancel`, a server-set
total, line and item counts, and lines editable only while the order is a draft), its stock and total effects are in
`targets/orders/custom/`, and its acceptance file is `trial/acceptance/07-orders.test.mjs`. `projects` was wired the same
way: its reference spec is `targets/projects/spec.json` (state machines for projects and tasks, a close guard on unfinished
tasks, no new task on a closed project, task counts). It needs no custom code. Its acceptance file is
`trial/acceptance/08-projects.test.mjs`. See `docs/business-rules.md` for these spec features. `realworld` and `sky-brain-ids` have only a `requests.md` for now;
their specs and stepper workflows come in later phases.

## How to run them

`npm run accept:backend` generates every wired target with the backend generator and runs its acceptance
file against the app. `node trial/accept-backend.mjs <target> ...` runs only the named targets. When the spec it
builds (`target.json`'s `spec`) declares hooks or custom actions, it first copies `targets/<t>/custom/` into the app
folder, so the generator keeps those files and the router calls them (`booking`, `orders`). Otherwise
`custom/` is not copied: `inventory`'s `target.json` spec declares none, and its `item.custom.ts` imports a
`hooks.ts` that is then not generated.

`npm run accept:ui` generates every wired target with its UI (`--ui <t>`), installs the generated stepper
site into the stepper checkout (the `http` domain ships with the stepper, in `stepper/domains/http/`), and runs
each workflow in `targets/<t>/workflows/`
against a fresh app with healing off (added in ticket 06 of `plans/ui-generator/`). It builds from
`targets/<t>/spec.json` when that file exists, else from `target.json`'s `spec`, and copies `targets/<t>/custom/`
(when it exists) into the app folder before generating, so the generator keeps those files and the router calls
them. A target with neither is generated exactly as before.

### On the Python backend

Each runner takes `--backend python` (`npm run accept:backend:python`, `npm run accept:ui:python`,
`npm run accept:regen:python`). It builds with `--backend python` and copies `targets/<t>/custom-python/` where it
would copy `custom/`, under the same rules. The apps go to `out/accept-backend-python/<t>/app/` and
`out/accept-ui-python/<t>/app/`, the screenshots to `out/screenshots-python/<t>/`, and the lines printed are the
TypeScript runs' lines. The same acceptance files and the same workflows judge both backends: all 8 targets give
`66 passed, 0 failed` and all 9 workflows pass. The runs need Python 3.13 (`CODEGEN_PYTHON`, default `python3.13`)
and PyPI. See [docs/guide.md §9](../docs/guide.md#9-python-backend-fastapi).
