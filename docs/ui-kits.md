# UI kits, themes and motion

A generated app's UI is one set of pages (the web runtime in `web-runtime/web/`) drawn by a **UI kit**. The spec
picks the kit, a **theme** and a **motion** level, and the same app comes out in a different style with no other
change:

```json
{
  "resources": [ ... ],
  "ui": { "kit": "shadcn", "theme": "dark-compact", "motion": "full", "layout": "auto", "home": "auto" }
}
```

Every part is optional. The defaults are `panel-frame-ui`, `default` and `subtle`. A build without `--ui` ignores
`ui`: the backend is the same either way. `validateHouseSpec` refuses an unknown kit, theme or motion level and names
the choices.

## One contract, several kits

The runtime never imports a component library. It imports from `src/web/ui/index.tsx`, which is the chosen kit's
adapter, and every adapter implements one contract, [`web-ui/contract.ts`](../web-ui/contract.ts): `UiProvider`,
`Shell`, `ModeControl`, `PageTransition`, `PageHeader`, `Button`, `Table`, `Badge`, `Skeleton`, `EmptyState`,
`Alert`, `FilterBar`, `Pagination`, `Form`, `InlineForm`, `TextField`, `TextArea`, `Checkbox`, `SelectField`,
`DescriptionList`, `ConfirmDialog`, and the layout parts `Breadcrumbs`, `Sheet`, `Tabs`, `Board` and `BoardCard`,
`StatGrid` and `StatCard`, and `Toaster`. An adapter ends with `export const kit = { ... } satisfies UiKit`, so a
missing component or prop fails the app's `tsc -p tsconfig.web.json` gate.

`Shell` takes the navigation as data (`nav.items`: href, label, icon, current, testId) and draws it itself, so every kit has
exactly one `<nav aria-label="Main">`, `aria-current="page"` on the current link, and a side panel that folds to a rail
(labels stay in the DOM and in a tooltip; the choice is kept in localStorage `codegen-nav-collapsed`). Below 768px, in
every kit, the panel is a modal drawer behind a menu button in a top bar (Escape closes it, focus returns to the button).
`ui.layout` is `auto`, `sidebar` or `topbar` (see Layouts below). The panel-frame-ui and shadcn kits share one shell
(`web-ui/shared/nav-shell.tsx`, `shell.css`) because the package's own `DashboardShell` cannot keep its links in a collapsed
rail; MUI uses `Drawer`. Long text follows one set of rules in every kit (`web-ui/shared/text.css`: `ui-*` classes,
a scrollable table region, a two-line clamp with a `title`, wrapping headings and errors, stacked dialog buttons on a
phone), and the theme's density reaches the kits as `--cg-density`.

The contract also fixes the DOM that the app's stepper site and screenshots read, the same in every kit: ids and
`data-testid`s on the native controls, errors at `#<id>-error`, a native `<table>`, `<select>` and checkbox,
`data-pagination-status`, and the delete confirmation inside an open `<dialog>` or `[role="alertdialog"]`. The app's
`test/ui-components.test.ts` builds its kit for the server (`dist/ui-ssr/`, with the app's vite config), renders
every component and checks that DOM. So the same stepper workflows pass on every kit.

| Kit | Library | What the app gets |
| --- | --- | --- |
| `panel-frame-ui` | Our copy of [panel-frame-ui](https://github.com/hamilton-sky/hamilton-sky-panel-frame-ui), vendored as a tarball | The package's own `MotionProvider`, `ThemeProvider` and styles; `kit.css` maps the theme onto its `--pf-*` tokens |
| `shadcn` | shadcn/ui-style components written into the app as source: Tailwind v4, `class-variance-authority`, `cn()` | Native form controls and a native `<dialog>` instead of Radix; Tailwind's `--spacing` scales with the theme's density |
| `mui` | Material UI 9 (`@mui/material`, Emotion) | The theme becomes an MUI theme (palette per mode, shape, spacing, typography); `NativeSelect`, MUI `Dialog` as `alertdialog` |

To add a kit, add `web-ui/<kit>/index.tsx` (plus any CSS it imports) and an entry in `KITS` in
[`src/web/kits.ts`](../src/web/kits.ts) with its exact npm versions and vite plugins. The unit tests and the app's
component test cover it from there.

## Layouts

The structure of the pages is a second choice beside the look, made when the app is generated (`LAYOUT` and `HOME` in
`src/web/ui/theme.ts`) and drawn by every kit from the same runtime pages:

| Key | Values | What it changes |
| --- | --- | --- |
| `ui.layout` | `auto`, `sidebar`, `topbar` | The navigation: a side panel that folds to a rail, or one bar across the top (the links wrap, never hide). `auto` is the top bar for at most four resources with a list and no sign-in, else the side panel. Under 768px both are the same drawer. |
| `ui.home` | `auto`, `list`, `dashboard` | `/ui/`: the first list, or an overview with a count card per resource, a count per state, the totals of number aggregates and the newest rows. `auto` is the overview for three or more lists or any state machine. |
| `resources[].ui.view` | `table`, `board` | The list as a column per state with a button on each card for each move it may make (not dragging: the keyboard has the same moves). Needs a state machine. |
| `resources[].ui.detail` | `page`, `sheet` | A row opens in a side sheet over the list, `?open=<id>`; the direct page still works. |
| `resources[].ui.childTabs` | boolean | A detail page shows its nested lists as tabs, `?tab=<child path>`. |

Every detail and form page has breadcrumbs, and a success is a toast (the error alert, with its `data-testid`, stays on the
page for the stepper). The components that draw them are in the contract (`Breadcrumbs`, `Sheet`, `Tabs`, `Board`,
`StatGrid`, `Toaster`) and shared by panel-frame-ui and shadcn in `web-ui/shared/layout-parts.tsx`; MUI has its own. The Sheet is a native modal `<dialog>` in
panel-frame-ui and shadcn and an MUI `Drawer` in MUI. The stepper site gets `<app>_open_home`, `<app>_open_board`,
`<app>_move_card` and `<app>_open_tab` (and `open_detail` takes `sheet: true`), generated only where the spec has the
layout. The `board-demo` target (`targets/board-demo/`) uses all of them.

The long-text screenshot matrix (`trial/matrix.mjs`) draws every kit in both layouts with a dashboard home, a board, a
sheet and tabs: the CI subset rotates the layout over its cells (a kit's default theme in one layout and its extreme
theme in the other), the nightly full matrix covers every theme in both, 120 cells.

## Themes

Themes are kit-neutral tokens ([`src/web/themes.ts`](../src/web/themes.ts)): colors for light and dark, three corner
radii, a density that multiplies every padding and gap, and a font. The generator writes them into the app as
`src/web/ui/theme.css` (`--ui-*` properties, dark under `data-theme="dark"` or a dark system preference) and
`src/web/ui/theme.ts`, and each kit maps them onto its own styling.

| Theme | Starts in | Shape | Density | Font |
| --- | --- | --- | --- | --- |
| `default` | system | rounded (7/11/16) | 1 | system |
| `dark-compact` | dark | tight (4/6/8) | 0.78 | Inter, then system |
| `ocean` | light | pill (999/18/24) | 1.05 | rounded |
| `paper` | light | sharp (2/3/4) | 1.2 | serif |
| `terminal` | dark | square (0/0/2) | 0.85 | monospace |

Every theme keeps 4.5:1 contrast for text, muted text, text on the accent and each status color on its surface, in
both modes (`src/web/themes.test.ts`). The light/dark switch (`ModeControl`) stays in every kit, kept in localStorage
`panel-frame-theme`; the theme only sets which mode an app starts in.

## Motion

Animation lives in the component library, not in the generated pages: panel-frame-ui has `MotionProvider` and
`PageTransition` built on [Motion](https://motion.dev), and the shadcn and MUI kits share the same entrances
(`web-ui/shared/motion.tsx`). `ui.motion` sets the level:

- `none`: nothing moves.
- `subtle` (default): pages, alerts, empty states and dialogs fade in.
- `full`: they also rise or scale, and table rows stagger in (the stagger stops at the twelfth row).

A person whose system asks for reduced motion always gets `none`. Entrances only: a page never waits on an exit, so
the stepper sees the new page as soon as it is there.

## Where each target is checked

`npm run accept:ui` builds every target with its UI and runs its stepper workflows in Chromium. Four targets pick a
non-default style, so CI covers every kit:

| Target | Kit | Theme | Motion |
| --- | --- | --- | --- |
| inventory | shadcn | ocean | full |
| booking | shadcn | terminal | none |
| orders | mui | dark-compact | full |
| projects | panel-frame-ui | paper | full |
| board-demo | shadcn | default | subtle (top bar, overview, board, sheet, tabs) |
| the rest | panel-frame-ui | default | subtle |
