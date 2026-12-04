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
