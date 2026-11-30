# Targets

The generator is judged against many different sample projects, not one. Each sample project is a
**target**: a subfolder here.

## What a target is

A target is a sample project with:

- `requests.md`: what the person asks for, in plain words, as a user would say it. No spec and no code.
- Once it is wired, a `target.json` that names the target's spec and its acceptance file.

The acceptance file is written from the request, never from the spec, so it checks what was asked for.

## target.json

```json
{"spec": "examples/http/todos.spec.json", "acceptance": "trial/acceptance/01-todos.test.mjs"}
```

- `spec`: the `ApiSpec` file the generator builds the target from.
- `acceptance`: the `node:test` file that checks the running app over HTTP.

Both paths are relative to the repo root. They point at the existing files; nothing is copied here, so there
is one copy of each.

## The targets

| Target | What it is | Wired now |
| --- | --- | --- |
| `todo` | A todo list: titles, done or not | Yes: trial task 1 |
| `books` | A book catalog: unique ISBN, filter by author | Yes: trial task 2 |
| `contacts` | An address book: email check, sorted and paged list | Yes: trial task 3 |
| `inventory` | Warehouse stock: unique SKU, stock that can't go below zero | Yes: trial task 4 |
| `blog` | Authors and posts: nested lists, restricted delete | Yes: trial task 5 |
| `booking` | Room bookings: dates, overlapping bookings refused | No: a later phase |
| `realworld` | The public RealWorld (Conduit) API, judged by its official API test suite | No: a later phase |
| `sky-brain-ids` | sky-brain's Identities feature, compared with the hand-written version | No: a later phase |

The five wired targets are the trial's five tasks (`trial/tasks/`), with their specs in `examples/http/` and
their acceptance files in `trial/acceptance/`. `booking`, `realworld` and `sky-brain-ids` have only a
`requests.md` for now; their specs and stepper workflows come in later phases.

## How to run them

`npm run accept:backend` generates every wired target with the backend generator and runs its acceptance
file against the app. `node trial/accept-backend.mjs <target> ...` runs only the named targets.

Neither exists yet: ticket 07 of the backend-generator plan adds them.
