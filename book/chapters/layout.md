---
id: layout
order: 40
title: Layout & style
read_when: the request names a look or a screen size ("compact", "dark", "on a phone", "collapsible menu", "side navigation"), or long names, ids or text must not break a page
keys: [ui, kit, theme, motion, layout]
triggers: [dark, compact, dense, phone, mobile, menu, sidebar, side panel, navigation, collapse, theme, kit, long text]
related: [start-here, fields, mistakes]
tokens: 1100
---
# Layout & style

## What it is

The request says how the app should look: a dark compact app, a menu that folds away, something usable on a phone.
In the spec this is one optional block, `ui`. The same pages are drawn by a **kit** (the component library), a **theme**
(colors, corners, density, font), a **motion** level and a **layout** (where the navigation sits). Every part has a
default, so most specs leave `ui` out or set only what the request names.

## When to use

| The request says | Spec |
| --- | --- |
| nothing about the look | leave `ui` out |
| "dark", "compact", "dense", "roomy", "serif", "terminal" | `ui.theme` (`default`, `dark-compact`, `ocean`, `paper`, `terminal`) |
| "Material", "MUI" / "shadcn" / nothing | `ui.kit`: `mui`, `shadcn`, `panel-frame-ui` (default) |
| "no animation", "calm" / "lively" | `ui.motion`: `none`, `subtle` (default), `full` |
| "side navigation", "menu on the left" | `ui.layout`: `sidebar`. `auto` (default) picks it for you. |

## Spec example

```spec
{ "ui": { "kit": "shadcn", "theme": "dark-compact", "motion": "subtle", "layout": "sidebar" },
  "resources": [
    { "name": "Author", "path": "authors", "fields": [ { "name": "name", "type": "string" } ], "refs": [], "operations": ["create","list","get","delete"], "filters": [], "counters": [] } ] }
```

## Keys

| Key | Values | Meaning |
| --- | --- | --- |
| `ui.kit` | `panel-frame-ui`, `shadcn`, `mui` | The component library the pages are drawn with. |
| `ui.theme` | `default`, `dark-compact`, `ocean`, `paper`, `terminal` | Colors for light and dark, three corner radii, a density and a font. |
| `ui.motion` | `none`, `subtle`, `full` | How much pages, dialogs and table rows animate. A person who asks their system for reduced motion always gets `none`. |
| `ui.layout` | `auto`, `sidebar` | Where the navigation sits. Phase 1 has the side panel only, so `auto` is `sidebar`. It is resolved when the app is generated and written to `src/web/ui/theme.ts` as `LAYOUT`. |

## What it generates

Every kit gets the same behaviour, so a request never needs a kit to get it:

- **Navigation is a real landmark.** One `<nav aria-label="Main">` holds one link per resource that has a list page,
  with `aria-current="page"` on the current one. The links keep their `data-testid="nav-<path>"`.
- **The side panel folds to a rail.** A toggle (`data-testid="nav-collapse-toggle"`, with `aria-expanded`) collapses
  the 15rem panel to a 4rem rail of initials. The labels stay in the page, visually hidden, so every link keeps its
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
- `ui.layout` is `auto` or `sidebar`. A value such as `topbar` is refused with the choices named (`ui.layout must be one of auto, sidebar`).
- A request for a different top-level structure (top bar, dashboard home, tabs, a board) is Phase 2: say so, keep `auto`.
- Put long text in a field, not in a label. Labels and nav links are one line and are truncated with a `title`.
- `ui` only changes the web app. The API, the database and the generated API tests are identical for every `ui`.

## Related

`start-here` for the whole spec, `fields` for field types, `mistakes` for the lints.
