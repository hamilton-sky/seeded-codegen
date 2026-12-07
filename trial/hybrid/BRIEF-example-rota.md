# Volunteer rota: requests

I coordinate volunteers for a city food bank: sorting donations, the Saturday distribution, driving the van. About 200
volunteers and 40 shifts a week, organised by group chat today. I want an app where volunteers pick their own shifts.

A volunteer has a full name (2 to 100 characters), a phone number, an email if they like, and the user name they sign
in with (one volunteer per user name). Each volunteer shows how many shifts they are signed up for. Coordinators add
anyone; anyone else signed in may add only themselves, under their own user name. Only coordinators change or remove
a volunteer, and removing one removes their sign-ups too.

A shift has a title (3 to 80 characters), when it starts and when it ends (after it starts, and no longer than 12
hours; times always say their time zone, and the app answers them in UTC), and how many people it takes, 1 to 50. A
new shift can't start in the past. Each shift shows how many people are signed up and how many spots are left. Only
coordinators add, change, cancel or remove shifts. Once someone has signed up, a shift's times can't change, and it
can't take fewer people than have signed up. A shift with sign-ups can't be removed; cancel it instead, which cancels
every sign-up on it. A cancelled shift is kept as it is.

Volunteers sign themselves up for a shift; a coordinator can sign up any volunteer. Nobody signs up for a full shift
or a cancelled one, nobody is on the same shift twice, and nobody works two shifts that overlap (one may start the
minute the other ends). A sign-up can be cancelled by its volunteer or a coordinator, and cancelled sign-ups don't
count for anything: the spot is free again, and the volunteer can sign up again. We keep who made each sign-up.

People sign in with their user name; coordinators have the coordinator role. Anyone may look at volunteers, shifts and
sign-ups.

The home page should be a dashboard: how many shifts still need people, and the next shifts. I want to find shifts by
status, by a range of start times and by spots left, in time order; and sign-ups by shift, volunteer and status.

## The look

Build the screens with panel-frame-ui on the default theme, with subtle motion.

## The judge uses

- Resources: volunteers at `/volunteers` (`fullName`, `phone`, `email` optional, `userName`, `shiftCount`, the shifts
  they are confirmed on); shifts at `/shifts` (`title`, `startsAt`, `endsAt`, `cap`, `filled`, `spotsLeft`, `status`);
  sign-ups at `/signups` (`shiftId`, `volunteerId`, `status`, `signedUpBy`). Each has `id`, set by the server.
- `startsAt` and `endsAt` are date-times with a zone, like `2031-05-03T09:00:00Z`; the server answers them in UTC,
  ending in `Z`. `filled`, `spotsLeft`, `shiftCount` and `signedUpBy` are set by the server.
- A shift's `status` is one of `open`, `cancelled`; a sign-up's is one of `confirmed`, `cancelled`. The server sets
  both, and a `status` sent when a row is made or changed is ignored.
- Moves are `POST /<path>/<id>/<move>`, with no body, answering the row: `POST /shifts/<id>/cancel` and
  `POST /signups/<id>/cancel`.
- Volunteers and shifts have `GET`, `POST`, `GET /<path>/<id>`, `PATCH` and `DELETE`; sign-ups `GET`, `POST` and
  `GET /signups/<id>`. `GET /shifts/<id>/signups` and `GET /volunteers/<id>/signups` list a row's sign-ups (404 for an
  unknown one).
- Filters are query parameters: `/shifts?status=`, `startsAt.gte`, `startsAt.lt` and `spotsLeft.gte`, sorted by
  `startsAt`; `/signups?shiftId=`, `volunteerId`, `status`. Lists are plain JSON arrays.
- Who is calling comes in two request headers: `x-user-id` (the user name) and `x-user-role` (`coordinator`, if they
  are one).
- Answers: 201 for a new row, 200 for reads, changes and moves, 204 with no body for a delete. 400 for bad input (a
  missing or wrong field, a number or length out of range, a time with no zone, a shift in the past or longer than 12
  hours, an unknown shift or volunteer), 401 when the caller must say who they are and did not, 403 when they did but
  may not, 404 for an unknown id, 409 for a sign-up, move or change the rules refuse (and for a user name already
  taken, or a shift that has sign-ups). Every error is JSON with its message under `error`.

---

The two documents below say how this app must be built and how it is checked. Follow both.

# House stack

Build the app this way. It is the stack every app in this trial uses, and the app is judged against it.
The requests tell you what the app must do. This brief tells you what it is built with and how it is laid
out. `UI-CONTRACT.md` tells you what the UI's pages must carry.

## How the app is judged

The judge works in your app folder. It changes nothing in it.

1. `npm install`, only when `node_modules/` is missing.
2. `npm run build`, once. This must build the UI.
3. `npm start`, with `PORT` set. It must serve the built UI that `npm run build` just produced.
   No other build step runs, so a UI that is built only by some other command, or only in the
   browser, or only in development mode, is a UI the judge never sees.
4. HTTP tests against the API, browser tests against the UI (see `UI-CONTRACT.md`), and screenshots of
   every page in a light and a dark theme.
5. `npm run typecheck` and `npm test`, which must pass with no edits.
6. A check that the app uses the packages below.

## Runtime

- Node 22. The server runs TypeScript directly: `node src/server/main.ts`. There is no compile step for
  the server, so write only TypeScript that Node can strip (no `enum`, no `namespace`, no constructor
  parameter properties) and import local files with their `.ts` extension.
- One server process. It listens on `PORT` (3000 when unset) and answers:
  - the API at the root, one collection per resource at `/<path>` (for example `GET /<path>`,
    `POST /<path>`, `GET /<path>/<id>`);
  - the UI under `/ui/` (the built files, and `index.html` for every client route such as `/ui/<path>/new`);
  - `/`, which redirects to `/ui/`.

## Backend

- **Express** 5, one router per resource, mounted at `/<path>`.
- **zod** 4 checks every request body. An invalid body is a `400` with `{"error": "<message>"}`. Every other
  error is JSON of the same shape too: `404` for an unknown id or route, `409` for a conflict.
  Put the zod schemas in `src/shared/` so the UI checks its forms with the same schemas.
- **drizzle-orm** on an embedded **PGlite** database (`@electric-sql/pglite`). There is no database
  server. When the server starts it opens PGlite (in memory, or in the folder `PGLITE_DATA_DIR` names) and
  applies the migrations in `drizzle/` with `migrate` from `drizzle-orm/pglite/migrator`.
- **drizzle-kit** writes those migrations from the drizzle schema: `npm run db:generate`. Run it whenever
  the schema changes, and keep the generated `drizzle/` folder in the app: `npm start` applies it and never
  generates it.
- Ids are text (a random UUID from `node:crypto`), so an unknown id such as `nope` is a `404`, not a
  database error.

## UI

- **React 19** built with **Vite**. Vite's `root` is `src/web`, its `base` is `/ui/`, and it builds to
  `dist/web/`.
- The server serves `dist/web/` under `/ui/`, as every app built on this stack does: `express.static` on
  `dist/web/`, and `index.html` for any other path under `/ui/` that has no file extension.
- **panel-frame-ui** for every component: layout, tables, forms, buttons, dialogs, alerts and the theme.
  It is not on the npm registry. Install it from the tarball the run has already put in your app folder,
  `vendor/panel-frame-ui-0.2.5-9a38c04.tgz`, exactly as the `package.json` below does. Import its styles
  once: `import "panel-frame-ui/styles.css";`.
- **Lucide** (`lucide-react`, ISC) for icons, through panel-frame-ui's `Icon` and the `icon` prop of its
  `Button` and `EmptyState`. Import each glyph you use (`import { Calendar } from "lucide-react"`).
- **TanStack Query** (`@tanstack/react-query`) for server state: every read from and change to the API goes
  through one `QueryClient`, so pages share a cache, refetch what a change made stale and can update
  optimistically.
- **Zustand** (`zustand`) for UI state the server never sees, such as ticked rows, filter drafts and a form
  left half done: a small store per page, not one global store.

## package.json

Start from this file. Keep every dependency at exactly this version and every script exactly as written.
You may add packages, but do not swap these out.

```json
{
  "name": "app",
  "private": true,
  "type": "module",
  "scripts": {
    "start": "node src/server/main.ts",
    "test": "node --test \"test/**/*.test.ts\"",
    "typecheck": "tsc -p tsconfig.json && tsc -p tsconfig.web.json",
    "db:generate": "drizzle-kit generate",
    "build": "vite build"
  },
  "dependencies": {
    "@electric-sql/pglite": "0.6.1",
    "@tanstack/react-query": "5.108.4",
    "drizzle-orm": "0.45.4",
    "express": "5.3.0",
    "lucide-react": "1.87.0",
    "panel-frame-ui": "file:vendor/panel-frame-ui-0.2.5-9a38c04.tgz",
    "react": "19.3.1",
    "react-dom": "19.3.1",
    "zod": "4.6.7",
    "zustand": "5.1.0"
  },
  "devDependencies": {
    "@types/express": "5.0.6",
    "@types/node": "24.19.4",
    "@types/react": "19.3.3",
    "@types/react-dom": "19.3.0",
    "@vitejs/plugin-react": "6.3.0",
    "drizzle-kit": "0.31.11",
    "typescript": "5.9.3",
    "vite": "8.4.0"
  }
}
```

What each script is for:

| Script | Command | What it does |
|---|---|---|
| `start` | `node src/server/main.ts` | Opens the database, applies `drizzle/`, listens on `PORT`. |
| `test` | `node --test "test/**/*.test.ts"` | The app's own tests, run by Node's test runner. |
| `typecheck` | `tsc -p tsconfig.json && tsc -p tsconfig.web.json` | The server and tests, then the UI. |
| `db:generate` | `drizzle-kit generate` | Writes a migration into `drizzle/` from the schema. |
| `build` | `vite build` | Builds the UI into `dist/web/`. |

## Layout

```
package.json
tsconfig.json          server, shared code and tests; excludes src/web
tsconfig.web.json      the UI: src/web, with "jsx": "react-jsx"
vite.config.ts         root src/web, base /ui/, build.outDir ../../dist/web
drizzle.config.ts      dialect postgresql, schema ./src/db/schema.ts, out ./drizzle
drizzle/               the migrations drizzle-kit wrote
src/db/                the PGlite client, the drizzle schema (one file per resource)
src/shared/            the zod schemas (one file per resource), used by server and UI
src/server/main.ts     reads PORT, opens the database, starts the app
src/server/app.ts      the Express app: / redirect, one router per resource, /ui, JSON 404 and errors
src/server/            one router file per resource, and the code that serves dist/web/ under /ui/
src/web/               index.html, main.tsx and the pages
test/                  *.test.ts, run with node --test
vendor/                panel-frame-ui-0.2.5-9a38c04.tgz (already there)
```

Both tsconfig files use `"strict": true` and `"noEmit": true`. `tsconfig.json` needs
`"allowImportingTsExtensions": true` and `"module": "nodenext"`, because the server imports `.ts` files and
Node runs them as they are.

## Before you finish

Run these in the app folder, in this order, and make each one pass:

```
npm install
npm run build
npm run typecheck
npm test
PORT=3000 npm start
```

With the server running, `/` must redirect to `/ui/`, and `npm start` serves the built UI from
`dist/web/` there. Stop the server when you are done: the judge starts its own.

---

# UI contract

The app's UI is tested by browser page objects that were written before your app existed. They do not read
your code. They open URLs, find elements by `data-testid`, labels and button text, and read what the page
shows. Give every page exactly what this document lists and they can drive your app. Miss one `data-testid`,
and every test that needs it fails.

## The placeholders

Every name below is written with placeholders. Fill them in from the requests:

| Placeholder | What it is | Example |
|---|---|---|
| `<path>` | A resource's collection path, without the slash: the API serves it at `/<path>`. | `players` |
| `<field>` | A field's JSON name, exactly as the API spells it, same case. | `fullName` |
| `<id>` | A row's id, as the API returns it in `id`. | `3f2a…` |
| `<action>` | The last segment of an action route, `POST /<path>/<id>/<action>`. | `promote` |

So for a resource at `/players` with a field `fullName`, `<path>-field-<field>` is `players-field-fullName`.

## Where the UI is

The UI is served under `/ui` on the app's port. The page objects are given the base URL `<server>/ui`
(for example `http://127.0.0.1:3000/ui`) and build every URL from it. Each route must work when it is
opened directly, on a fresh page load, not only by clicking through the app.

Each resource has four pages:

| Route | Page |
|---|---|
| `/ui/<path>` | The list. Page `n` of a paginated list is `/ui/<path>?page=<n>`. |
| `/ui/<path>/new` | The form for a new row. |
| `/ui/<path>/<id>` | One row's detail page. |
| `/ui/<path>/<id>/edit` | The form that edits that row. |

`/ui/` itself shows the first resource's list. Only the pages a resource's operations allow need to exist:
no detail page without "look one up", no edit page without "change", no Delete button without "delete".

## Every data-testid

These are the only `data-testid` values the page objects look for. Put each one on the element named here.

| data-testid | Page | Element |
|---|---|---|
| `<path>-new` | list | The **New** button. It opens `/ui/<path>/new`. |
| `<path>-export`, `<path>-import` | list | Only for a resource with `csv`: **Export CSV** downloads the list as shown; **Import CSV** opens a file picker and sends the file. The result of an import shows in `<path>-csv-notice`. |
| `<path>-table` | list, detail | The table of rows: a `<table>`, or an element holding one. |
| `<path>-row-<id>` | list, detail | Each data row: a `<tr>` in the table's `<tbody>`. |
| `<path>-empty` | list | The empty state, shown instead of the table when there are no rows. |
| `<path>-filter-<field>` | list | One filter control, per filterable field. |
| `<path>-filter-<field>-min` | list | The lower end of a range filter. |
| `<path>-filter-<field>-max` | list | The upper end of a range filter. |
| `<path>-search` | list | The search box, a `type="search"` input: the query `?q=`. |
| `<path>-sort` | list | The **Sort by** select: `<label> ascending` and `<label> descending` per sortable field. |
| `<path>-clear-filters` | list | The **Clear** button of the filter form: no filters, no search, the default order. |
| `<path>-pagination` | list | The element around the pagination controls. |
| `<path>-alert` | every page | The error message when a request fails or is refused. |
| `<path>-submit` | form | The submit button: **Create** on the new form, **Save** on the edit form. |
| `<path>-field-<field>` | form | The control of one field (and its `id`, see below). |
| `<path>-field-<field>-current` | form | For a file or image field, shown once a file is chosen and uploaded: the file the field holds (a thumbnail or a link). |
| `<path>-form-error` | form | The form's own error message, for a refusal that is not about one field. |
| `<path>-detail` | detail | The `<dl>` of the row's labels and values. |
| `<path>-edit` | detail | The **Edit** button. It opens `/ui/<path>/<id>/edit`. |
| `<path>-delete` | detail | The **Delete** button. It opens the confirm dialog. |
| `<path>-confirm-delete` | detail | The **Delete** button inside the confirm dialog. |
| `<path>-counter-<action>-input` | detail | The number input of a counter action. |
| `<path>-counter-<action>-button` | detail | The button that sends that counter action. |
| `<path>-action-<action>` | detail | The button of an action that takes no input. |
| `<path>-board` | list | Instead of the table, when the resource is shown as a board: the region that holds the columns. |
| `<path>-card-<id>` | list | One card on the board, a row of that state's column. |
| `<path>-move-<id>-<transition>` | list | The button on a card that makes that transition. |
| `<path>-tab-<tab>` | detail | One tab of a detail page with child tabs (`role="tab"`). `<tab>` is the child resource's path, or `details`. |
| `home-alert` | home | The error message when the overview cannot load. |
| `home-counts` | home | The overview's grid of count cards (present when the home page is a dashboard). |
| `home-count-<path>-value` | home | The number of rows of a resource. |
| `home-state-<path>-<state>` | home | The number of rows of a resource in one state. |
| `home-total-<path>-<aggregate>-value` | home | An aggregate's total over a resource's rows. |
| `home-latest-<path>` | home | The list of a resource's newest rows. |
| `nav-<path>` | every page | The link to a resource's list in the main navigation. |
| `nav-menu-button` | every page | The button that opens the main navigation on a narrow screen (under 768px), where the navigation is hidden behind it. Visible only there; an app that never hides its navigation needs none. |

Two more names are read by plain selectors, not by `data-testid`:

- `.pf-pagination-status`: inside `<path>-pagination`, the element whose text names the current page.
- `[aria-busy="true"]`: anything still loading (see Loading below).

## Labels, headers and shown values

Labels come from the JSON field names, the same way everywhere: form labels, filter labels, table headers
and the labels on the detail page.

- A field's label is its name split into words and capitalised: dashes become spaces, a space goes before
  each capital letter that is not the first character, everything is lowercased, then the first letter is
  capitalised. `fullName` becomes `Full name`, `dueDate` becomes `Due date`, `sku` becomes `Sku`.
- A field that holds another resource's id (a reference) is labelled with that resource's singular name,
  capitalised the same way. A `teamId` that refers to a team is labelled `Team`.
- A row is named elsewhere (in a reference's cell, in a reference's dropdown, on the detail page) by its
  display value: its first required text field that is not a reference, in the order the requests give
  the fields. A resource with no such field is named by its id.

What a value looks like wherever it is shown, in a table cell or on the detail page:

- a boolean: `Yes` or `No`;
- a number: as the number is written, `2` and not `2.0`;
- a reference: the referred row's display value;
- an empty optional value: nothing;
- text: the text.

The page objects read an element's text with its whitespace collapsed and trimmed.

Buttons carry these texts: **New**, **Apply**, **Next**, **Create**, **Save**, **Edit**, **Delete**. A counter
button carries its action's label (`score` gives **Score**), and an action button its action's label.

## Layout variants

The same pages may be drawn another way. The page objects look for these only when the request asks for them:

- **Dashboard home.** `/ui/` shows `home-counts` with one count card per resource, instead of the first resource's list.
- **Board.** `/ui/<path>?view=board` shows `<path>-board`: a column per state, a card per row, and one move button per
  transition a card may make (a button, so the keyboard reaches it). `?view=table` is the table.
- **Sheet.** `/ui/<path>?open=<id>` shows the row's detail in a side sheet over the list. The detail testids are the same.
- **Child tabs.** A detail page whose nested lists are tabs. `?tab=<tab>` selects one. Every panel stays in the page.
- **Toasts.** A success message may be a toast (`data-testid="toast"`, `role="status"`). Errors stay in `<path>-alert`.

## The list page

- While its rows load, the page shows something with `aria-busy="true"`. Then it shows exactly one of: the
  table `<path>-table`, the empty state `<path>-empty`, or the alert `<path>-alert`.
- The table has a `<thead>` with one `<th>` per column, holding the field's label, and a `<tbody>` with one
  `<tr data-testid="<path>-row-<id>">` per row, its cells in the same order as the headers.
- Show a column for every field except long text (see the controls below), unless long text is all the
  resource has. Extra columns do no harm; a missing one fails.
- The first column links to the row's detail page.
- Filters, when the requests ask for them: one control per filterable field, `data-testid` and `id`
  `<path>-filter-<field>`, labelled with the field's label. A boolean filter is a native `<select>` with the
  options `Any`, `Yes` and `No`; any other filter is a text input. All filter controls sit in one `<form>`
  whose submit button (`type="submit"`) reads **Apply**. The list changes on Apply, not while typing.
  A filter matches the value exactly. A filter the requests describe differently is built to match: a range is
  two inputs, `<path>-filter-<field>-min` and `-max`, labelled "<label> from" and "<label> to"; a filter of
  several values is a native `<select multiple>`; a filter on part of a text is labelled "<label> contains". A search
  box (`<path>-search`, a `type="search"` input labelled **Search**) sits in the same form, which is then a
  `role="search"` landmark. A list that is empty because of its filters says so, in the `<path>-empty` state, and
  offers to clear them. A field that holds several rows of another resource (many-to-many) is a native
  `<select multiple>` in the form, its options the other resource's titles, and chips (their titles, in order) in a
  table and on the detail page.
- Pagination, when the requests ask for it: under the table, an element `<path>-pagination` holding a
  **Previous** button, an element with the class `pf-pagination-status` whose text names the page
  (`Page 2`), and a **Next** button as the last `<button>` inside it. Moving to another page changes that
  text. panel-frame-ui's `Pagination` component renders exactly this.

## The form pages

- `/ui/<path>/new` shows one control per field and the submit button `<path>-submit`, **Create**.
- `/ui/<path>/<id>/edit` shows the same controls filled with the row's values, and `<path>-submit`, **Save**.
- Every control has `id="<path>-field-<field>"` and `data-testid="<path>-field-<field>"`, and a `<label>`
  holding the field's label.

The control each field gets:

| Field | Control |
|---|---|
| text | `<input type="text">` |
| an email address | `<input type="email">` |
| long text: a text field named `body`, `content`, `description`, `notes`, `summary` or `text` | `<textarea>` |
| a whole number or a number | `<input type="text">`, never `type="number"` |
| a boolean | `<input type="checkbox">` |
| one of a fixed list of values | a native `<select>`: an empty first option, then one option per value, its text and its value the value itself |
| a reference to a resource that has a list | a native `<select>`: an empty first option, then one option per row of that resource, its text the row's display value and its value the row's id. The options may load after the form opens. |
| a reference to a resource that has no list | `<input type="text">` that takes the id |

The page objects type a value, then read the control's `value` back and expect exactly what they typed. A
number field must therefore keep text like `1.5` or `12abc` as typed, and let the check report it.

A field that can never change (it is fixed once created) is shown on the edit page as plain text, not as a
control, with the same `id` and `data-testid`. The page objects never try to change it.

**Errors.** Submitting checks the values first; nothing is sent when they fail. A problem with one field
shows its message in an element with `id="<path>-field-<field>-error"`, and the field's control gets
`aria-invalid="true"`. A refusal from the server (`400`, `409`) and any problem that is not about one field
shows its message, the `error` of the JSON answer, in `<path>-form-error`. After an error the browser stays
on the form. panel-frame-ui's `TextField`, `TextArea`, `Checkbox` and `SelectField` render the field error
and `aria-invalid` when given an `id` and an `error`, and its `Form` shows the form error you pass it.

## Where the browser lands

| After | The browser is at |
|---|---|
| a create | `/ui/<path>/<id>`, the new row's detail page. Without a detail page: `/ui/<path>`. |
| an edit (Save) | `/ui/<path>/<id>`, the row's detail page, showing the new values. |
| a delete | `/ui/<path>`, the list, without the row. Without a list: `/ui/`. |
| a refused delete | still on `/ui/<path>/<id>`, the row still shown, the message in `<path>-alert`. |
| a counter or an action | still on `/ui/<path>/<id>`, showing the row the server returned. |
| a refused counter or action | still on `/ui/<path>/<id>`, the values unchanged, the message in `<path>-alert`. |

Moving between pages stays in the page: use the router's navigation, or a link the app intercepts and hands
to the router. Never a full page load such as `window.location.assign(...)` or `location.href = ...`. The
page objects keep polling the page across a move, and a full page load destroys the page they are polling.

## The detail page

- The row is a `<dl data-testid="<path>-detail">`: one `<dt>` per label, each followed directly by the
  `<dd>` with its value. The first pair is `Id` and the row's id, then one pair per field, labelled and
  shown as above. panel-frame-ui's `DescriptionList` renders this.
- An unknown id shows `<path>-alert` with the server's message and no `<path>-detail`.
- **Edit** and **Delete** sit on the page when the resource allows them.
- **Delete** opens a native `<dialog>` (open, visible) that holds the confirm button
  `<path>-confirm-delete`, also reading **Delete**. Only that button deletes. panel-frame-ui's
  `ConfirmDialog` renders the dialog; its confirm button takes no props, so set the `data-testid` on it after
  render.
- A counter action (one that changes a number by an amount the user types): a number input
  `<path>-counter-<action>-input`, labelled with the action's label and the input's label in lowercase
  (`score` with the input `points` gives `Score points`), and the button
  `<path>-counter-<action>-button`. The button sends `POST /<path>/<id>/<action>` with the typed amount
  under the input's JSON name, and the page then shows the row the server returned.
- An action that takes no input: the button `<path>-action-<action>`, reading the action's label. It sends
  `POST /<path>/<id>/<action>`, is disabled while the request runs, and is enabled again once the page
  shows the row the server returned.
- A child resource that the requests list on its parent's page: on the parent's detail page, a table of the
  child rows that refer to this row, following the list table's rules with the child's `<path>`
  (`<path>-table`, `<path>-row-<id>`), and without the column of the reference to this parent.

## Who is signed in

When the request says who is calling comes in request headers (`x-user-id`, and `x-user-role` when there are
roles), the UI keeps who it acts as in the browser: `localStorage["codegen-user-id"]` (the user name) and
`localStorage["codegen-user-role"]` (the role, if any). Every request the UI sends carries `x-user-id` from the
first, and `x-user-role` from the second when both are set. When `codegen-user-id` is not set, the UI sends
neither header: **it starts with nobody signed in**, never as a built-in default user, so a page opened in a fresh
browser acts as nobody and the server's refusal (401 or 403) shows in `<path>-alert`. The page objects sign in by
setting those two keys before the page loads. The UI may also offer its own control to set them.

## Real sign-in

Only when the request says people **sign in for real** (an account with an email and a password, or "Continue with
Google"), instead of the headers above. The session is a cookie the server sets; the UI never sends `x-user-id`.
`/ui/sign-in` is the sign-in page, and every other page's top bar shows who is signed in:

| data-testid | Page | Element |
|---|---|---|
| `sign-in-google` | sign-in | The **Continue with Google** button (only when Google sign-in is offered). |
| `sign-in-name` | sign-in | The name control of the create-an-account form (shown only while creating an account). |
| `sign-in-email` | sign-in | The email control. |
| `sign-in-password` | sign-in | The password control (`type="password"`). |
| `sign-in-submit` | sign-in | The form's submit button: **Sign in**, or **Create account** while creating one. |
| `sign-in-toggle` | sign-in | The button that switches between signing in and creating an account. |
| `sign-in-error` | sign-in | The form's error message (a wrong password, a taken email). |
| `sign-in-google-error` | sign-in | The error of the Google button when it cannot start. |
| `sign-in-already` | sign-in | A notice shown instead of the forms when someone is already signed in. |
| `sign-in-as-user` | sign-in | Test sign-in only: the user id control. |
| `sign-in-as-role` | sign-in | Test sign-in only: the role `<select>`, with a "No role" option first. |
| `sign-in-as-apply` | sign-in | Test sign-in only: the **Sign in as** button. |
| `sign-in-as-error` | sign-in | Test sign-in only: its error message. |
| `sign-in-link` | every page | The top bar's **Sign in** link, shown when nobody is signed in. |
| `session-user` | every page | The top bar's text for the signed-in person: their name, and their role in brackets when they have one. |
| `sign-out` | every page | The top bar's **Sign out** button, shown when someone is signed in. |
| `workspace-select` | every page | Teams only: the top bar's `<select>` of the person's teams; choosing one opens it and reloads. |
| `workspace-table` | team page | Teams only: the table of the person's teams (name, their role, which is open). |
| `workspace-name` | team page | Teams only: the new workspace's name control. |
| `workspace-create` | team page | Teams only: the **Create workspace** button. |
| `workspace-members` | team page | Teams only: the table of the open team's people. |
| `workspace-member-email` | team page | Teams only, for an admin: the email of the account to add. |
| `workspace-member-role` | team page | Teams only, for an admin: the role `<select>` of the person to add. |
| `workspace-add-member` | team page | Teams only, for an admin: the **Add a person** button. |
| `workspace-notice` | team page | Teams only: the success message after a person is added. |
| `workspace-error` | team page | Teams only: the error message of creating a team or adding a person. |
| `history-table` | detail | Audit only: the History panel's table of changes, newest first (when, who, what, changes). |
| `history-error` | detail | Audit only: the note shown instead of the table when the person may not read the log. |

## Loading

While a page waits for a request, show an element with `aria-busy="true"` (for example around loading
skeletons). Remove it once the page shows what it loaded. The page objects treat any `aria-busy="true"`
anywhere on the page as "still loading", so never leave one behind.

## Theme

The screenshots are taken in a light and a dark theme. Before the page loads, they set
`localStorage["panel-frame-theme"]` to `light` or `dark`, then wait until
`document.documentElement.dataset.theme` (the `data-theme` attribute on `<html>`) has that value. Wrap the
app in panel-frame-ui's `ThemeProvider` (it stores the theme under that key) and put
`getThemeBootstrapScript({ type: "localStorage", key: "panel-frame-theme" })` inline in `index.html`'s
`<head>`, so the stored theme applies before the first paint.

panel-frame-ui ships light token values only: its custom properties (`--pf-*`) are set on `:root` with
their light values, and nothing changes them for `data-theme="dark"`. The app supplies the dark values
itself, in a stylesheet it imports, under `:root[data-theme="dark"]`, overriding the same custom
properties: `--pf-background`, `--pf-surface`, `--pf-surface-raised`, `--pf-text`, `--pf-muted`,
`--pf-border`, `--pf-accent`, `--pf-accent-contrast`, `--pf-danger`, `--pf-danger-surface`, `--pf-success`,
`--pf-success-surface`, `--pf-warning`, `--pf-warning-surface` and `--pf-shadow`, with
`color-scheme: dark`. Without them the dark screenshots show light colours.

```css
:root[data-theme="dark"] {
  color-scheme: dark;
  --pf-background: #111715;
  --pf-text: #e4ebe8;
  /* ...and a dark value for every other custom property above */
}
```

## An example

A list page for a resource at `/players` with the fields `fullName` (required text) and `active` (boolean),
once its rows have loaded:

```html
<button data-testid="players-new">New</button>
<table data-testid="players-table">
  <thead><tr><th>Full name</th><th>Active</th></tr></thead>
  <tbody>
    <tr data-testid="players-row-3f2a9c">
      <td><a href="/ui/players/3f2a9c">Ada Park</a></td>
      <td>Yes</td>
    </tr>
  </tbody>
</table>
```

The same row's detail page, at `/ui/players/3f2a9c`:

```html
<dl data-testid="players-detail">
  <dt>Id</dt><dd>3f2a9c</dd>
  <dt>Full name</dt><dd>Ada Park</dd>
  <dt>Active</dt><dd>Yes</dd>
</dl>
<button data-testid="players-edit">Edit</button>
<button data-testid="players-delete">Delete</button>
```

---

The panel-frame-ui tarball is already in this folder at `vendor/panel-frame-ui-0.2.5-9a38c04.tgz`.

Build this in the current directory. Install any dependencies you need. When you are done, `npm start` must start the server. Do not ask questions; make reasonable choices and finish.


---

HELPER: a code generator is installed at /tmp/arm/tool. It builds the repetitive structure of a house-stack app (database tables, CRUD routes, lists with filters, search and paging, field limits, sign-in headers, the UI and its generated tests) from a JSON spec. Use it to start, then the code is yours.

(The book says you never write the app code: that is the old mode. In this mode you may edit anything after the build.)
1. Read its book: `node /tmp/arm/tool/dist/cli/index.js book start-here` (and `book <chapter>` for the ones it points to; `book --help` lists them). Write `spec.json` in the current directory for this app.
2. Validate and build, in the current directory: `node /tmp/arm/tool/dist/backend/build.js spec.json . --ui rota --scaffold` (the vendored tarball is handled for you; ignore the vendor/ step above). It prints one "- " line per spec problem; fix the spec and run again until it builds. It ends with an `ok (scaffold)` line and writes SCAFFOLD.md, a map of what it made.
3. From then on every file is yours. The generator covers fields, limits, references, lists and filters; the business rules (overlaps, budgets, who may do what, state changes, CSV, uploads) it may not, so add them as plain code in the routers or new files, anywhere you like. Do NOT run the generator again after you edit files.
4. Check your work like an engineer: start the app (`npm start`), send it requests with curl, run `npm test`, read the failures, fix them. Type and lint warnings do not matter; the app starting and behaving per the requests does.
Do not read files outside this folder and /tmp/arm/tool.
