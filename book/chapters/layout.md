---
id: layout
order: 40
title: Layout & style
read_when: the request names a look or a screen size ("compact", "dark", "on a phone", "collapsible menu", "side navigation"), a different structure ("menu across the top", "a board of tickets", "an overview page", "tabs", "slide-in details"), or long names, ids or text must not break a page
keys: [ui, kit, theme, motion, layout, home, view, detail, childTabs, icon]
triggers: [icon, icons, dark, compact, dense, phone, mobile, menu, sidebar, side panel, navigation, collapse, theme, kit, long text, top bar, topbar, dashboard, overview, board, kanban, columns, tabs, sheet, side sheet, slide-in, breadcrumbs, toast]
related: [start-here, state-machines, relations, fields, mistakes]
tokens: 2700
---
# Layout & style

## What it is

The request says how the app should look: a dark compact app, a menu that folds away, something usable on a phone.
In the spec this is one optional block, `ui`, plus an optional `ui` on a resource. The same pages are drawn by a **kit**
(the component library), a **theme** (colors, corners, density, font), a **motion** level, a **layout** (where the
navigation sits) and a **home** (what `/ui/` shows). A resource can also be shown as a **board**, open its row in a
**sheet**, or show its nested lists as **tabs**. Every part has a default, so most specs leave `ui` out or set only
what the request names.

## When to use

| The request says | Spec |
| --- | --- |
| nothing about the look | leave `ui` out |
| "dark", "compact", "dense", "roomy", "serif", "terminal" | `ui.theme` (`default`, `dark-compact`, `ocean`, `paper`, `terminal`) |
| "Material", "MUI" / "shadcn" / nothing | `ui.kit`: `mui`, `shadcn`, `panel-frame-ui` (default) |
| "no animation", "calm" / "lively" | `ui.motion`: `none`, `subtle` (default), `full` |
| "side navigation", "menu on the left" | `ui.layout`: `sidebar` |
| "menu across the top", "top bar" | `ui.layout`: `topbar` |
| "an overview", "a dashboard", "counts at a glance" | `ui.home`: `dashboard` |
| "a board", "kanban", "a column per status" | `ui.view`: `board` on the resource that has the state machine |
| "details slide in beside the list" | `ui.detail`: `sheet` on that resource |
| "a team's tickets on its page, in tabs" | `ui.childTabs`: `true` on the parent |
| "icons in the menu", "a calendar icon for bookings" | `ui.icon` on the resource, `icon` on an action or transition (Lucide names) |

## Spec example

```spec
{ "ui": { "kit": "shadcn", "theme": "dark-compact", "motion": "subtle", "layout": "topbar", "home": "dashboard" },
  "resources": [
    { "name": "Team", "path": "teams", "fields": [ { "name": "name", "type": "string" } ], "refs": [], "operations": ["create","list","get","delete"], "filters": [], "counters": [],
      "ui": { "childTabs": true, "icon": "users" } },
    { "name": "Ticket", "path": "tickets",
      "fields": [ { "name": "title", "type": "string" }, { "name": "status", "type": "string", "values": ["new", "triaged", "done"], "default": "new" } ],
      "refs": [ { "resource": "Team", "field": "teamId", "onDelete": "restrict", "nestedList": true } ],
      "operations": ["create","list","get","update","delete"], "filters": [], "counters": [],
      "stateMachine": { "field": "status", "transitions": [ { "name": "triage", "from": ["new"], "to": "triaged", "label": "Triage", "icon": "list-checks" }, { "name": "finish", "from": ["triaged"], "to": "done", "label": "Finish" } ] },
      "ui": { "view": "board", "detail": "sheet", "icon": "ticket" } } ] }
```

## Keys

| Key | Values | Meaning |
| --- | --- | --- |
| `ui.kit` | `panel-frame-ui`, `shadcn`, `mui` | The component library the pages are drawn with. |
| `ui.theme` | `default`, `dark-compact`, `ocean`, `paper`, `terminal` | Colors for light and dark, three corner radii, a density and a font. |
| `ui.motion` | `none`, `subtle`, `full` | How much pages, dialogs and table rows animate. A person who asks their system for reduced motion always gets `none`. |
| `ui.layout` | `auto`, `sidebar`, `topbar` | Where the navigation sits. `auto` (default) is `topbar` for an app of at most four resources with a list and no sign-in, else `sidebar`. Resolved when the app is generated and written to `src/web/ui/theme.ts` as `LAYOUT`. |
| `ui.home` | `auto`, `list`, `dashboard` | What `/ui/` shows. `auto` (default) is `dashboard` when three or more resources have a list or any resource has a state machine, else the first list. Written as `HOME`. |
| `resources[].ui.view` | `table`, `board` | `board` shows the list as one column per state, a card per row. Needs a `stateMachine` and a `list`. A table is always one click away. |
| `resources[].ui.detail` | `page`, `sheet` | `sheet` opens a row beside the list; needs `get` and `list`. |
| `resources[].ui.childTabs` | `true`, `false` | The detail page shows the row's nested lists (refs with `nestedList`) as tabs. Needs `get` and a child with `nestedList`. |
| `resources[].ui.icon` | a Lucide icon name | The resource's icon: beside its navigation link (and alone in the folded rail) and above its empty list. |
| `actions[].icon`, `stateMachine.transitions[].icon` | a Lucide icon name | An icon before the button's text. |

## What it generates

Every kit gets the same behaviour, so a request never needs a kit to get it:

- **Top bar.** With `topbar` the brand, the links and the theme control sit in one bar, from 768px up; the links wrap
  to a second row rather than hide. Under 768px it is the same drawer as the side panel.
- **Overview.** `dashboard` adds an "Overview" link and `/ui/` shows a card per resource with its row count and, for a
  state machine, a count per state; the totals of number aggregates; and the newest rows of each resource. It reads
  the rows through the same API as the lists, so it is as fresh as they are.
- **Board.** One column per state in the machine's order, a card per row, and on each card a button per transition
  the card may make now ("Move to done"). Buttons, not dragging: the keyboard and a screen reader get the same
  moves, and a refused move shows its error. `?view=board` or `?view=table` is the choice, kept in the address.
- **Sheet.** `?open=<id>` opens the row in a side sheet (a modal dialog: Escape closes it, focus stays inside and
  returns to what opened it). Its edit and action buttons are in the sheet; the direct page `/ui/<path>/<id>` still works.
- **Tabs.** `Details` first, then one tab per nested list with its row count, `?tab=<child path>`. Arrow keys move
  between tabs. Every panel is in the page; only the selected one shows.
- **Breadcrumbs and toasts.** A detail and a form page start with a path back to the list. A success (created, saved,
  deleted, a move made) is a toast that closes itself after five seconds and pauses under the pointer and focus; an
  error stays on the page as an alert.

- **Icons.** Every kit draws [Lucide](https://lucide.dev) icons (ISC licence). The built-in buttons have their own
  (New `plus`, Edit `pencil`, Delete `trash-2`, Export `download`, Import `upload`, Board `kanban`, Table `table`,
  Overview `layout-dashboard`, Workspaces `building-2`); the spec adds one per resource, action and transition. Names
  are kebab-case as on lucide.dev/icons, checked against the release the app pins; a typo is refused with the nearest
  names. Icons are decoration (`aria-hidden`): a button's name and every `data-testid` stay what they were, and only
  the icons the app uses are bundled.

- **Navigation is a real landmark.** One `<nav aria-label="Main">` holds one link per resource that has a list page,
  with `aria-current="page"` on the current one. The links keep their `data-testid="nav-<path>"`.
- **The side panel folds to a rail.** A toggle (`data-testid="nav-collapse-toggle"`, with `aria-expanded`) collapses
  the 15rem panel to a 4rem rail of icons (initials for a resource without `ui.icon`). The labels stay in the page, visually hidden, so every link keeps its
  accessible name, and a tooltip shows the name on hover and focus. The choice is kept in `localStorage`
  (`codegen-nav-collapsed`).
- **On a phone (under 768px) the panel is a drawer.** A top bar shows a menu button (`data-testid="nav-menu-button"`,
  `aria-expanded`, `aria-controls`). It opens a modal drawer: Escape closes it, Tab stays inside, the page behind is
  inert, tapping a link closes it, and focus returns to the button. There is one phone breakpoint in every kit.
  The stepper's `<app>_open_list` opens the menu first when the button is visible.
- **Long text never breaks a page.** Names, ids, URLs, CJK and 200-character values wrap anywhere in headings, errors,
  dialogs and the detail page, and are clamped to two lines in table cells (the full text is in the cell's `title`).
  Numbers stay on one line in tabular figures. A wide table scrolls inside its own region (`role="region"`, named by
  its caption, focusable) with the first column pinned on a phone. Filters fill the width in columns of at least 12rem.
  A confirm dialog never outgrows the screen, and its buttons stack on a phone, the destructive one last.
- **Density is real.** The theme's density reaches every kit through the CSS variable `--cg-density`, so `dark-compact`
  and `terminal` are tighter and `paper` roomier.

## Pitfalls

- Do not list nav links, a menu or a drawer in the spec: the layout is not data you write per resource. (no key for it)
- `ui.layout` is `auto`, `sidebar` or `topbar`; `ui.home` is `auto`, `list` or `dashboard`. Another value is refused with the choices named. (errors `ui_layout_unknown`, `ui_home_unknown`)
- A board needs a state machine: `ui.view: "board"` on a resource without one is refused. A board of two or eight states is allowed but a poor screen. (errors `resource_ui_needs`; lint `board_state_count`)
- `ui.view`, `ui.detail` and `ui.childTabs` belong to a resource, not to the top-level `ui`. (errors `resource_ui_key_unknown`)
- A request that names a board, an overview or a menu across the top needs the key; without it the default look is built. (lint `request_layout_ignored`)
- Put long text in a field, not in a label. Labels and nav links are one line and are truncated with a `title`.
- An icon name is Lucide's kebab-case name (`shopping-cart`, `trash-2`), not a component name (`ShoppingCart`) or an emoji. An unknown one is refused with the nearest names. (errors `icon_unknown`, `icon_shape`)
- `ui` only changes the web app. The API, the database and the generated API tests are identical for every `ui`.

<!-- gen:pitfalls layout -->

## Related

`start-here` for the whole spec, `state-machines` for what a board's columns are, `relations` for `nestedList`, `fields` for field types, `mistakes` for the lints.
