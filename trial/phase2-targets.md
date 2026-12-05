# Phase 2 trial: the twelve held-out apps

The bigger trial of `docs/roadmap-research/product-owner.md` §7: twelve apps, very unlike the thirteen earlier
targets, each written to the rule in `plans/final-trial-requests.md` (the contract as a short "The judge uses" list,
the logic in the owner's words). They are apps 1 to 12 of the PO's list; 13 to 15 (property lettings, content
calendar, donation CRM) stay in reserve.

Each has `targets/<t>/requests.md`, `targets/<t>/target.pending.json`, one stepper workflow in
`targets/<t>/workflows/`, and an acceptance file `trial/acceptance/NN-<t>.test.mjs`, all written from the request
only, by someone who did not read the generator. None has a reference spec or custom code yet; the `spec` key names
where the reference spec will go (`targets/<t>/spec.json`).

They are not wired. A target is wired as soon as `targets/<t>/target.json` exists: `trial/targets-for.mjs` then puts it
on CI's accept legs, and the tests that render each wired target's reference spec fail while `spec.json` is missing.
So the file is held as `target.pending.json`. To wire one, once Phase 2 lands and its reference spec is written:

```bash
git mv targets/<t>/target.pending.json targets/<t>/target.json
```

`src/phase4-requests.test.ts` passed for all twelve with the files renamed for the run (27 of 27).

## The apps

| # | Target | Backend | Kit, theme, motion | The ask, in one line |
|---|---|---|---|---|
| 13 | `clinic` | TypeScript | MUI, ocean, subtle | Reception books 15 to 60 minute slots; no practitioner or patient is double-booked; times in Lisbon, answered in UTC |
| 14 | `expenses` | TypeScript | shadcn, default, subtle | Staff file expenses with a receipt; a manager who isn't the claimant approves within the cost centre's budget; finance pays and downloads a CSV |
| 15 | `contracts` | TypeScript | panel-frame-ui, paper, none | Supplier contracts with value, signed PDF, our reference and a last notice day; terminate only before it |
| 16 | `workorders` | TypeScript | shadcn, dark-compact, full | Anyone reports a broken thing with a photo; a technician takes it; urgent is due in 4 hours; comments; a board |
| 17 | `conference` | TypeScript | MUI, default, full | Sessions with one to four speakers, tracks and a room; no room or speaker in two places at once |
| 18 | `menu` | Python | shadcn, paper, subtle | Dishes made of ingredients; cost and margin follow ingredient prices; nothing under 65% goes on the menu |
| 19 | `rota` | TypeScript | panel-frame-ui, default, subtle | Volunteers sign themselves up for capped shifts; nobody works two overlapping shifts; a dashboard home |
| 20 | `lab` | Python | panel-frame-ui, dark-compact, none | Samples numbered S-2026-00042, kept below 8 degrees, with an append-only handling log and an archive |
| 21 | `grants` | TypeScript | MUI, paper, subtle | Three outside reviewers score each application, never their own organisation; funded on an average of 7; a dashboard home |
| 22 | `fleet` | Python | MUI, dark-compact, subtle | Odometer and fuel readings that only go up and fit the tank; last year's CSV imported all or nothing |
| 23 | `assets` | TypeScript | panel-frame-ui, terminal, full | Laptops given out, repaired and retired, at most two each; licences that never go over their seats |
| 24 | `feedback` | Python | shadcn, ocean, subtle | 0-10 feedback tagged with areas and topics, searched, with each topic's average; a dashboard home |

Kits: MUI 4, shadcn 4, panel-frame-ui 4. Themes: paper 3, dark-compact 3, ocean 2, default 3, terminal 1. Sign-in
(`x-user-id`, `x-user-role`) only on TypeScript apps, as the Python backend refuses `auth`.

## Feature coverage

`x` means the request asks for it and the acceptance file or workflow checks it.

| Feature | clinic | expenses | contracts | workorders | conference | menu | rota | lab | grants | fleet | assets | feedback | Apps |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| Sign-in and roles | x | x | | x | | | x | | x | | x | | 6 |
| Owner-only or self-only rows | | x | | x | | | x | | x | | | | 4 |
| Separation of duty | | x | | | | | | | x | | | | 2 |
| State machine with guards | x | x | x | x | x | x | x | x | x | | x | x | 11 |
| `datetime` with zones, answered in UTC | x | | | x | x | | x | x | | x | | x | 7 |
| `date` | | x | x | | | | | | | | x | | 3 |
| `money` (cents enforced) | | x | x | | | x | | | x | x | | | 5 |
| `percent` | | | | | | x | | | | | | | 1 |
| Long text / Markdown | x | x | x | x | x | | | x | x | | | x | 8 |
| `url` | | | x | | x | | | | x | | x | | 4 |
| `phone` | x | | x | | | | x | | | | | | 3 |
| `tags` (fixed list, has-all filter) | | | | | x | | | | | | | x | 2 |
| Many-to-many (link endpoints, other side's list, count limits) | | | | | x | | | | | | | x | 2 |
| `file` / `image` upload | | x | x | x | | | | | | | | | 3 |
| Human record numbers (sequence) | | | x | x | | | | x | | | | | 3 |
| Pattern on a code | | x | | | | | | | | x | x | | 3 |
| Bounds incl. exclusive min/max | x | x | x | x | x | x | x | x | x | x | x | x | 12 |
| Cross-field rule (end after start, conditional required) | | | x | | x | | x | | | x | x | | 5 |
| No overlap | x | | | | x | | x | | | | | | 3 |
| Composite or case-insensitive unique | | | | | | x | x | | x | | x | x | 5 |
| Parent-aware limit (cap, budget, tank, seats) | | x | | | | | x | | x | x | x | | 5 |
| Cross-row order rule | | | | | | | | x | | x | | | 2 |
| Computed fields and aggregates | x | x | x | x | x | x | x | x | x | x | x | x | 12 |
| Archive (hidden unless asked, frozen) | | | | | | | | x | | | | | 1 |
| Append-only history | | | | | | | | x | | | | | 1 |
| Assignee and `me` filter | | | | x | | | | | | | | | 1 |
| Comments | | | | x | | | | | | | | | 1 |
| Search `q` (words, any order, any case) | | | x | x | x | x | | x | x | | x | x | 8 |
| Range filters (`.gte`, `.lt`, ...) | x | x | x | x | x | x | x | x | x | x | x | x | 12 |
| CSV export | | x | | | | | | | | | | | 1 |
| CSV import, all or nothing | | | | | | | | | | x | | | 1 |
| Error names its field (`fields`) | | | x | | | | | | | | | | 1 |
| Pages (`items`, `total`, `limit`, `offset`) | x | x | x | x | x | | | x | x | x | x | x | 10 |
| Status board asked for | | x | | x | | | | | | | | | 2 |
| Dashboard home asked for | | | | | | | x | | x | | | x | 3 |

## Counts

| Target | Acceptance file | Tests | Workflow |
|---|---|---|---|
| `clinic` | `13-clinic.test.mjs` | 20 | `clinic_day.json` |
| `expenses` | `14-expenses.test.mjs` | 16 | `expenses_reimburse.json` |
| `contracts` | `15-contracts.test.mjs` | 15 | `contracts_notice.json` |
| `workorders` | `16-workorders.test.mjs` | 17 | `workorders_fix.json` |
| `conference` | `17-conference.test.mjs` | 15 | `conference_programme.json` |
| `menu` | `18-menu.test.mjs` | 16 | `menu_costing.json` |
| `rota` | `19-rota.test.mjs` | 12 | `rota_saturday.json` |
| `lab` | `20-lab.test.mjs` | 14 | `lab_chain.json` |
| `grants` | `21-grants.test.mjs` | 15 | `grants_round.json` |
| `fleet` | `22-fleet.test.mjs` | 13 | `fleet_log.json` |
| `assets` | `23-assets.test.mjs` | 14 | `assets_handover.json` |
| `feedback` | `24-feedback.test.mjs` | 12 | `feedback_triage.json` |

## How the checks reach what is not JSON

`trial/acceptance/harness.mjs` now also returns `base`, the app's origin. Three kinds of check use it with `fetch`:
uploads (`POST /files`, multipart, field `file`: expenses, contracts, workorders), the CSV download
(`GET /expenses.csv`) and the CSV import (`POST /readings/import`, `text/csv`). `src/phase4-requests.test.ts` only reads
`app.call(...)`, so the names those checks use are not held by it; each request names them anyway.

## Review notes

Each request was read sentence by sentence against its acceptance file and workflow: every test traces to a sentence
of the request (or its contract list), and every rule sentence has a test, except where a rule cannot be reached over
HTTP:

- clinic: marking a no-show after the start time has passed (nothing can be booked in the past, so only the refusal
  before the start is checked); showing times in Lisbon time (a UI matter).
- contracts: terminating on exactly the last notice day (it depends on the server's "today"; days around it are checked).
- every board and dashboard ask: layout only, judged by screenshots and the design score, not by these files.

Where a rule could be read two ways, the check accepts both: a reporter cancelling a work order someone has taken
may be 403 or 409; an upload of the wrong file type may be refused at upload (400) or when attached (400).

## Status after the generator fixes (p4/genfix)

All twelve reference specs build on their own backend, and the eight TypeScript ones on `--backend python` too, with the
whole gate green (strict tsc or ruff and strict mypy, the web build, the generated tests). They stay
`target.pending.json`: wired, `accept:backend` passes 54 of 179 acceptance tests and `accept:ui` passes 0 of 12 workflows,
and the failures that were read (all 125 by kind, the first failing step of every workflow by hand) are the rules the
reference specs leave to hooks and custom actions. A hook's stub does nothing or answers 501, and no
`targets/<t>/custom/` or `custom-python/` exists for these twelve yet. Wire a target with the `git mv` above once its
custom files are written and its acceptance file and workflow pass.

Two things in the requests are also not in the house contract, so no custom file reaches them: contracts asks for a 400 to
name every bad field under `fields` (the app answers `{error, field}`), and conference asks for `PUT` and `DELETE
/sessions/<id>/speakers/<speakerId>` (a link field is set whole, or by a custom action at `POST /sessions/<id>/<action>`).
