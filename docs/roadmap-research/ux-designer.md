# UX/UI designer: roadmap research (Phase 1 "Make it look right" and Phase 2 layouts)

Inputs read: `BRIEF.md`, `web-ui/contract.ts` and the three adapters (`web-ui/{panel-frame-ui,shadcn,mui}/`),
`web-runtime/web/*.tsx`, `src/web/{themes,kits,render}.ts`, `docs/ui-kits.md`, `trial/REPORT-final.md`, and the
panel-frame-ui fork (`/home/claude/hamilton-sky-panel-frame-ui/src` and `styles/`). Screenshots I looked at, from
`trial/results-final-run2/screenshots/`:

| Screenshot | What it shows |
|---|---|
| `seeded-opus-freight/shipments-list-dark.png` (shadcn) | "Reference / 1", "Origin / 1" and "Plate / 1" wrap inside cells. The last column ("Total volume m…", "0.00000…") is cut off at the right edge with no scroll hint. The status filter is a free-text box. The filters wrap onto two rows. Status shows as plain `planned`. |
| `plain-opus-freight/shipments-list-dark.png` | The same data, with one line per cell, a status pill, tabular numbers, a total count in the pager, a page description, and a top bar with three links. |
| `seeded-opus-claims/claims-detail-light.png` (MUI) | The heading is "Claim: Summary 1". Ten buttons sit in one undifferentiated row: eight moves, then Edit and Delete with the same weight. Status is the text `in-review`. The Claim items table links on "1", because the description textarea column was dropped. The 240px drawer is a bordered card that ends at about 800px. |
| `plain-opus-claims/claims-detail-light.png` | Edit and Delete sit top right. The moves are in their own "Move this claim" panel. Status is a pill. Each nested table has its own "Add an item" action. |
| `seeded-opus-hiring/applications-detail-dark.png` (pfu, terminal) | The UUID heading wraps over four lines at 48px. The sign-in form fills the toolbar. Status (`applied`) is plain text. The nested table's link is "1". |
| `seeded-opus-courses/courses-delete-dark.png` (pfu, ocean) | The dialog says "Delete this course? This cannot be undone." and doesn't name the record or say what else goes. The confirm button reads only "Delete", and its pale red is weaker than Cancel. |
| `seeded-opus-claims/claims-new-invalid-light.png` (MUI) | The messages are machine copy: "incidentDate must not be blank", "policyId must not be blank". The form mixes outlined TextFields with underlined NativeSelects. |

Two facts matter for every section below:

- The runtime already knows almost everything a better UI needs: `ResourceConfig.display`, `actions[].from`,
  `field.options`, `server: "readOnly"` and `nested`.
- What's missing is that the contract has no vocabulary for it. There are no status tones, no record header, no
  toast, no nav items as data, and no layout choice.

---

## 1. Long-text and CSS fixes

The long-text rule every fix below applies:

- **One-line slots** (nav links, table cells for short text, badges, the toolbar, filter labels) truncate with an
  ellipsis, and the full text is in a `title`. Truncation always comes with a `title`.
- **Prose slots** (headings, alerts, field errors, `dd`, dialog text) wrap with `overflow-wrap: anywhere`. Headings
  also clamp to 2 lines (3 in a dialog).
- **Every flex and grid child that holds text gets `min-width: 0`.** Without it, ellipsis and wrapping silently do
  nothing.

### 1.0 Shared utilities, so the runtime can ask for a behaviour without knowing the kit

`src/web/kits.ts` writes `src/web/ui/theme.css` for every kit. Add these kit-neutral utility classes there, and
the runtime can use them in every kit:

```css
.ui-truncate { display:block; min-width:0; max-width:100%; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
.ui-clamp-2  { display:-webkit-box; -webkit-box-orient:vertical; -webkit-line-clamp:2; overflow:hidden; overflow-wrap:anywhere; }
.ui-wrap     { overflow-wrap:anywhere; word-break:normal; min-width:0; }
.ui-prose    { white-space:pre-wrap; overflow-wrap:anywhere; max-width:72ch; }
.ui-nowrap   { white-space:nowrap; }
.ui-num      { font-variant-numeric:tabular-nums; white-space:nowrap; }
```

### 1.1 The fixes

| # | File | Change |
|---|---|---|
| F1 | `web-runtime/web/data-table.tsx` (`FieldValue`, the column builder) | **Cell content contract.** <br>• Wrap every text value in `<span className="ui-truncate" title={text}>` and cap the cell at `max-width: 28rem`. <br>• The first (link) column and number, date, ref and badge columns get `ui-nowrap`; numbers also get `ui-num`. <br>• Format numbers with `Intl.NumberFormat` (no `0.000001` in a volume column; use `maximumSignificantDigits` or the field's `step`). <br>• Never use a UUID as link text: when `display` is blank, show the singular name ("Open claim") with a `title` holding the id. <br>• Textarea fields come back as a 1-line truncated column when there is no other text field. This fixes the "links on 1" problem in claims and hiring. |
| F2 | `web-runtime/web/detail-page.tsx` | Heading = `displayOf(row)` only. Pass the singular as an `eyebrow` ("CLAIM"), never the `"Claim: Summary 1"` prefix (contract change in §2.9). <br>Render textarea values in `<div className="ui-prose">`. <br>Hide the `Id` row behind a "Copy id" ghost button in the header meta, or move it last and render it with `ui-truncate` plus a `title`. |
| F3 | pfu fork `styles/primitives.css` (`.pf-page-header`, `.pf-page-heading`, `.pf-page-actions`) and `src/primitives.tsx` `PageHeader` | `.pf-page-header{flex-wrap:wrap; align-items:flex-start}` <br>`.pf-page-heading{flex:1 1 18rem; min-width:0}` <br>`.pf-page-heading h1{overflow-wrap:anywhere}` plus the `ui-clamp-2` rules <br>`.pf-page-actions{flex:0 1 auto; justify-content:flex-end; min-width:0}` <br>Today the actions are `flex:0 0 auto`, which is why the UUID heading in hiring is squeezed to about 300px. <br>Set `title={typeof title === "string" ? title : undefined}` on the `<h1>`. <br>Reduce the h1 to `clamp(1.5rem, 2.4vw, 2.2rem)`; 2.6rem is too loud for a record name. |
| F4 | pfu fork `styles/table.css` | `.pf-table td{max-width:28rem; overflow-wrap:anywhere}` <br>`.pf-table td :where(a){overflow-wrap:normal}` <br>`.pf-table td[data-align=end]{font-variant-numeric:tabular-nums; white-space:nowrap}` <br>Add a right-edge scroll shadow on `.pf-table-wrap`: the `background-attachment: local, scroll` two-gradient trick, so a cut-off column is visibly scrollable. The freight list cuts "Total volume" with no hint. |
| F5 | pfu fork `styles/dashboard-shell.css` (`.pf-toolbar-content`, `.pf-sidebar-link`, `.pf-brand`) | `.pf-toolbar-content{flex-wrap:wrap; justify-content:flex-end; row-gap:6px}` <br>`.pf-sidebar-link{min-width:0}` <br>`.pf-sidebar-link > span:not([data-icon]){overflow:hidden; text-overflow:ellipsis; white-space:nowrap}` with a `title` from the runtime <br>`.pf-brand{overflow:hidden; text-overflow:ellipsis; white-space:nowrap}` <br>Below 768px, collapse the toolbar's sign-in form into an account menu button (§2.4). |
| F6 | pfu fork `styles/primitives.css` `.pf-badge` | `max-width:16rem; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; flex:0 0 auto; vertical-align:middle`. The runtime passes `title`. |
| F7 | pfu fork `styles/primitives.css` (`.pf-alert`, `.pf-field-error`, `.pf-field-label`, `.pf-empty-state h2`, `.pf-description-item dt`) | Add `overflow-wrap:anywhere`. Server errors often carry ids, emails and URLs. `dd` already has it. |
| F8 | pfu fork `styles/primitives.css` (`.pf-filter-bar-fields > *`, `.pf-input`, `.pf-form`) | Filter children `flex:1 1 12rem; min-width:0; max-width:20rem`. <br>`.pf-filter-bar-actions{margin-inline-start:auto}`. <br>`.pf-input{min-width:0}`. <br>Size form fields by kind: `.pf-input:is([type=number],[type=date]){max-width:16rem}`. <br>`.pf-textarea{field-sizing:content; max-height:60vh}`. <br>`.pf-form{width:100%}`, keeping `max-width:640px`. |
| F9 | pfu fork `styles/overlays.css` (`.pf-dialog-heading h2/p`, `.pf-dialog-actions`) | `overflow-wrap:anywhere` on the h2 and p, and clamp the h2 to 3 lines. <br>`@media (max-width:480px){.pf-dialog{width:calc(100vw - 16px)} .pf-dialog-actions{flex-direction:column-reverse} .pf-dialog-actions > *{width:100%}}`. <br>Thumb-reach buttons, with the destructive one at the bottom. |
| F10 | `web-ui/mui/index.tsx` | **Shell:** `useMediaQuery(theme.breakpoints.down("md"))` → `Drawer variant="temporary"` with a menu `IconButton` (`aria-expanded`, `aria-controls`) in the AppBar. Drop the `flexWrap:"nowrap"` toolbar comment's assumption and let the toolbar go into an overflow menu on phones. <br>**PageHeader:** `Typography sx={{flex:"1 1 18rem", minWidth:0, overflowWrap:"anywhere", fontSize:{xs:"1.5rem", md:"2rem"}}}` with the clamp. <br>**TableCell:** `sx={{maxWidth:"28rem", overflowWrap:"anywhere"}}`. <br>**Chip:** `sx={{maxWidth:"16rem"}}` plus `title`. <br>**DescriptionList:** `gridTemplateColumns:{xs:"minmax(0,1fr)", sm:"minmax(8rem,max-content) minmax(0,1fr)"}`, and on `& dd`: `minWidth:0, overflowWrap:"anywhere"`. <br>**FilterBar/InlineForm:** replace `"& > *":{minWidth:200}` with `{flex:"1 1 12rem", minWidth:0, maxWidth:"20rem"}`. <br>**Dialog:** `fullWidth maxWidth="xs"`, title `overflowWrap:"anywhere"`. <br>**SelectField:** use `TextField select slotProps={{select:{native:true}}}`, outlined, so the form doesn't mix outlined and underlined controls (see claims-new-invalid). |
| F11 | `web-ui/shadcn/index.tsx` | **Shell:** phone drawer (§2.3). Today the `<aside>` stacks above the content as a full block, so on a phone the first screen is all nav. <br>**Header:** add `flex-wrap` and `min-w-0`. <br>**`td`:** `max-w-[28rem] [overflow-wrap:anywhere]`. <br>**PageHeader h1:** `min-w-0 flex-[1_1_18rem] [overflow-wrap:anywhere] line-clamp-2`. <br>**Badge:** `max-w-64 truncate`. <br>**FilterBar:** `[&>*]:min-w-48` → `[&>*]:min-w-0 [&>*]:basis-48 [&>*]:grow [&>*]:max-w-80`, and the actions get `ml-auto`. <br>**Dialog:** `max-w-[min(28rem,calc(100vw-1rem))]`; title and description `[overflow-wrap:anywhere]`; actions `flex-col-reverse sm:flex-row`. <br>**Alert and field error:** `[overflow-wrap:anywhere]`. |
| F12 | pfu adapter `web-ui/panel-frame-ui/kit.css` | Until the fork ships F3 to F9, carry the same rules here, scoped under `.pf-dashboard-shell`, so apps get them without a new tarball. Delete them once the vendored tarball has them. |
| F13 | `web-runtime/web/list-page.tsx` (filters) | Not CSS, but the cause of the "loose" filter bar: <br>• `select` and state fields filter with a `SelectField` of `options` (with an "Any" choice). <br>• `ref` fields filter with a select of parents. <br>• Text stays a TextField. <br>Labels already come from `f.label`. |

**Breakpoint.** Use one value everywhere: phone is `< 768px` (`max-width: 767.98px`). The pfu fork uses 780 and
520, shadcn uses `md` (768), and MUI's `md` is 900. Override MUI's breakpoints in `muiTheme()` to
`{xs:0, sm:480, md:768, lg:1024, xl:1440}` and change the fork's 780 to 767.98.

---

## 2. Layout system

### 2.1 The spec field

```jsonc
"ui": {
  "kit": "mui", "theme": "paper", "motion": "subtle",
  "layout": "auto",                       // shorthand: "auto" | "sidebar" | "topbar"
  // or the object form; every key optional, every default "auto"
  "layout": {
    "nav": "auto",                        // "sidebar" | "topbar" | "auto"
    "sidebar": { "collapsible": true, "startCollapsed": false },
    "home": "auto",                       // "dashboard" | "list" | "auto"
    "density": "auto"                     // "comfortable" | "compact" | "auto" (auto = theme.density)
  }
}
```

Per resource (optional, next to the resource's existing keys):

```jsonc
"ui": {
  "view": "auto",        // "table" | "board" | "auto"; board needs a stateMachine
  "detail": "auto",      // "page" | "sheet" | "auto"; how a child's new/edit form opens from its parent
  "tabs": "auto",        // true | false | "auto"; the detail page's sections as tabs
  "group": "Operations", // nav group label
  "icon": "truck",       // one of the built-in icon names; omitted → picked from the name (§2.3)
  "title": "reference"   // the field that names a record (see §5 and the title-field roadmap item)
}
```

How the spec side handles it:

- `uiOptionErrors` (`src/http/ui-options.ts`) accepts `layout` as a string or an object and names the choices,
  like it does for kit and theme.
- `uiOptions()` resolves every `auto` at generate time into concrete values and writes them into
  `src/web/ui/theme.ts` as `LAYOUT`. The app never decides at runtime, and a screenshot can be tied to a resolved
  layout.

### 2.2 When the generator picks each layout (the `auto` rules)

| Choice | Picked automatically when | Otherwise |
|---|---|---|
| `nav: "topbar"` | At most 4 nav resources, no `group`s, and no `auth` toolbar (the sign-in form needs the room). | `sidebar` |
| `nav: "sidebar"` | 5 or more nav resources, any `group`, or auth. Groups get labelled sections. With 8 or more resources and no groups, group them automatically by parent: each top-level resource with its `nested` children under it. | |
| `sidebar.collapsible` | Always `true`. Only the default state varies: `startCollapsed:true` when the request says compact or dense (`density < 0.9`). | |
| `home: "dashboard"` | 3 or more list resources, or any resource with a `stateMachine` or `aggregates`. | `list`: `/ui/` shows the first list (today's behaviour). |
| `view: "board"` | Only when the request says board, kanban, pipeline or "columns by status" (the spec agent sets it), **and** the resource has a `stateMachine` with 3 to 7 states and a list page. When the stateMachine exists but the request is silent, keep `table` and offer a Table/Board view switch. | `table` |
| `detail: "sheet"` | Child resources reached through a parent's `nested` list whose form has 6 or fewer editable fields: new and edit open in a side sheet over the parent. Their own `/ui/<child>/<id>` pages stay, so deep links and the stepper keep working. | `page` |
| `tabs: true` | The detail page has 2 or more `nested` lists, or more than 12 fields. Tabs are "Details", then one per nested list with its count, then "Activity" when an audit log exists (Phase 3). | One scrolling page |
| `density: "compact"` | `theme.density < 0.9`, or the request says compact or dense. Compact means table rows at 36px (40px comfortable), `size="small"` in MUI, and a 13px base in tables. | `comfortable` |

### 2.3 Collapsible side panel (pfu fork `src/dashboard-shell.tsx`; shadcn and MUI shells match)

What's wrong today:

- The `<aside>` is `role="complementary"` and has **no `<nav>`**.
- Collapsing to the 88px rail sets `.pf-sidebar-navigation` to `visibility:hidden` and `inert`, so the rail is
  empty and the links are unreachable.
- The state is not persisted.

The spec:

| Part | Spec |
|---|---|
| **Landmark** | `<aside class="pf-sidebar">` holds `<nav aria-label="Main">` around the links. Drop `role="complementary"` from the aside: two landmarks with near-identical names confuse screen readers, and only the nav needs to be one. On a phone, while open, the aside gets `role="dialog" aria-modal="true" aria-label="Main menu"`, as it does today. |
| **Rail (collapsed, desktop)** | 64px wide. Each link shows its 20px icon centred; the label is still in the DOM as `.pf-sidebar-link-label` with the visually-hidden clip (not `display:none`), so the link keeps its accessible name. A tooltip with the label shows on hover and focus (`placement="end"`). Group labels become 1px dividers. Links are **never** `inert` while collapsed. |
| **Icons** | A `NavItem.icon` from a fixed built-in set of about 24 inline SVGs (box, truck, user, users, calendar, file, clipboard, tag, cart, card, building, chart, inbox, briefcase, book, wrench, flag, map-pin, package, receipt, shield, star, layers, circle). The generator picks one by keyword in the resource name: shipment and truck map to truck, invoice to receipt, and so on. If nothing matches, it uses a 2-letter monogram in a rounded square. |
| **Toggle** | One button at the top of the sidebar with `aria-controls="pf-dashboard-sidebar"`, `aria-expanded={!collapsed}`, and `aria-label` "Collapse menu" / "Expand menu". The keyboard shortcut is `[`, ignored while focus is in a field. The brand stays a link to home and is not the toggle; today the brand *is* the toggle, which hides home behind a surprising control. |
| **Persistence** | `localStorage["panel-frame-sidebar"] = "expanded" \| "collapsed"`, read through the fork's `internal/stored-choice.ts`. Set it before paint as `<html data-sidebar="collapsed">` by the same inline bootstrap that sets `data-theme`, so there is no flash. The default comes from `LAYOUT.sidebar.startCollapsed`. |
| **Current page** | `aria-current="page"` (already set by `render.ts`). In the rail, also show a 3px accent bar at the inline start, so the current page is visible without the label. |
| **Width** | Expanded 240px (`--pf-sidebar-width`), rail 64px (`--pf-sidebar-collapsed-width`, today 88). Animate `grid-template-columns` only at motion `subtle` and `full`. |

### 2.4 Phone menu (below 768px, every kit)

| Part | Spec |
|---|---|
| Top bar | 56px and sticky. From the start: menu button (44×44, `aria-expanded`, `aria-controls`, label "Open menu"), then the brand (truncated), then a spacer, then one **account/overflow button** that holds the toolbar contents: sign-in, role and theme. The toolbar's sign-in form never sits inline on a phone. |
| Drawer | Slides from the start edge. Width `min(300px, 100vw - 56px)`, full height (`100dvh`), with a scrim. Focus trap (the pfu fork already has one), Escape closes, and closing returns focus to the menu button. Tapping a link closes it (pfu does this). `inert` on the main content while open. |
| Links | 44px minimum height, icon plus full label (wrapping to 2 lines is allowed here, not truncated). |
| MUI | `Drawer variant="temporary"` with `ModalProps={{keepMounted:true}}` below md, and `permanent` above. Remove the 64px `<Toolbar />` spacer inside the temporary drawer. |
| shadcn | A native `<dialog>` with `showModal()` and a `translate-x` transition (no Radix). Matches the ConfirmDialog pattern already in the kit. |

### 2.5 Top bar layout (`nav: "topbar"`)

- One 56–64px bar: brand, then links (with `aria-current`), then a spacer, then the toolbar.
- The links sit in `<nav aria-label="Main">`.
- Content max width is 1200px, centred. This is the plain-Opus freight look the reviewers preferred.
- Overflow: when the links don't fit (measured with a ResizeObserver), the extra links go into a "More" menu
  button.
- Below 768px it becomes the phone menu (§2.4).
- Contract: the same `Shell` with `layout: "topbar"`.

### 2.6 Dashboard home (`home: "dashboard"`, at `/ui/`)

| Block | Content | Needs |
|---|---|---|
| Stat cards | One per list resource: label, count, and a link to its list. For a stateMachine resource, the count per state as toned badges, each linking to the list filtered on that state. | A count. Today the list API has no total. Add `GET /<p>?count=true` → `{ total }` (or `X-Total-Count`), generated alongside list. |
| Needs attention | Up to 5 rows per stateMachine resource whose state tone is `warning` (§5), newest first. | The list filter on the state field (exists). |
| Recent | The last 5 created or updated records across resources. | `createdAt` and `updatedAt`. Show this block only when the spec has timestamps. |
| Quick create | A "New <singular>" button per resource that has `create`. | Nothing new |

Contract: `StatGrid`, `StatCard {label, value, href?, children?}`.

### 2.7 Side sheets (`detail: "sheet"`)

- A `Sheet` holds the child's create or edit form over the parent detail page.
- Desktop: right edge, `min(480px, 100vw)` wide. Phone: full screen.
- It's a native `<dialog>` (or MUI `Drawer anchor="end" variant="temporary"`), labelled by its heading
  ("New claim item for *Water damage*"), with Escape and focus return.
- The URL gets `?sheet=new-claim-items`, so Back closes it and the stepper can open it directly.
- On save: close, toast, and refetch the nested list.

Contract: `Sheet {open, onOpenChange, title, description?, children, footer}`. DOM rule: an open `<dialog>` or
`[role=dialog]`, and its heading is the accessible name.

### 2.8 Tabs on the detail page (`tabs: true`)

- `Tabs {label, tabs: {id, label, count?, panel}[], value, onChange}`, rendered as a `role="tablist"` with
  roving tabindex. Arrow keys move, Home and End jump.
- The URL holds `?tab=<id>`.
- The record header (§3) stays above the tabs.
- A nested tab shows its table and the child's "Add …" action, the way plain Opus claims does it.

### 2.9 Status board (`view: "board"`)

- One column per state value, in the field's `values` order.
- Column header: state label (humanised), its count, and the tone dot (§5). Cards: the title field, 2 or 3 short
  fields, and ref labels.
- Moving a card calls the **transition** that goes from the card's state to the target state.
  - If no transition does that, the target column is dimmed during the drag and the drop is refused with a
    message: "Can't move *X* to Paid: a claim goes to Paid only from Approved."
  - Two transitions between the same two states mean a menu.
- **Keyboard and phone parity, which is required.** Every card has a "Move to…" menu button listing only the
  allowed transitions by their labels. Drag and drop is an enhancement on top of that, so the board works without
  it.
- Phone: columns become a horizontal scroll-snap row at 85vw each, with a state picker above.
- Uses the same list API with `?<field>=<state>` per column. Each column shows its first page, with "Show more".

Contract: `Board {label, columns: {id, label, tone, count, cards: ReactNode, canDrop?: boolean}[]}`,
`BoardCard {title, href, meta, actions}`. DOM: `<section aria-label>` per column, cards as `<article>`.

### 2.10 Contract changes, summarised

| Change | Why |
|---|---|
| `ShellProps.navigation: ReactNode` → `nav: NavItem[]` plus `LinkComponent`, `layout: "sidebar" \| "topbar"`, `sidebar: {collapsible, startCollapsed}` | Kits need the label, icon and group as data to build a rail, a "More" menu and a phone drawer. `NavItem = {key, label, href, icon, current, group?, count?, testId}`. |
| `PageHeaderProps` gains `eyebrow?`, `status?: ReactNode`, `meta?: ReactNode`, `primaryActions?`, `secondaryActions?`, `back?: {href, label}` | The record header (§3 #1) |
| `BadgeProps.tone` gains `"info"` | It maps to the accent tone; pfu already has `accent`. |
| New `Toaster` and `useToast()` | §3 #2 |
| New `Breadcrumbs {items: {label, href?}[]}`, a `<nav aria-label="Breadcrumb">` with `aria-current` on the last item | §3 #6 |
| New `Sheet`, `Tabs`, `Board`, `BoardCard`, `StatGrid`, `StatCard`, `Menu {label, items}` | §2.6–2.9, plus overflow menus |
| `TableColumn` gains `kind?: "text" \| "number" \| "date" \| "badge" \| "link" \| "select"` and `sticky?: boolean` | Kits apply truncation, alignment and nowrap per kind (F1) without the runtime knowing CSS. |
| `ConfirmDialogProps` gains `tone?: "danger"` and `details?: ReactNode` | §4 delete copy, plus a solid danger confirm |
| Each new component's DOM rule goes in the contract header comment | `test/ui-components.test.ts` checks every kit renders it the same way. |

---

## 3. What else business-app users expect, ranked

Scores are 1–5. Rank = value ÷ effort, with ties broken by how often the reviewers named the item.

| Item | Value | Effort | Note |
|---|---|---|---|
| **Record header**: title, status badge, primary moves, an overflow menu with Edit and Delete | 5 | 1 | Fixes UUID headings, the flat 10-button row, and Delete weighted like Edit |
| **Human messages + toasts** after create, save, delete and move | 5 | 2 | §4. Today success is silent: the page just navigates. |
| **Value formatting**: enum labels humanised (`in-review` → "In review"), numbers through Intl, dates in the locale, money | 5 | 1 | Every screenshot shows raw values. |
| **Status badges** in list, detail and nested tables | 5 | 1 | §5 |
| **Empty states, two kinds**: first use (with create) and no match (with "Clear filters") | 4 | 1 | Today both say "No records yet", even under a filter. |
| **Filter bar with proper controls + active-filter chips + Clear** | 4 | 2 | F13, plus chips. The status filter is a text box today. |
| **Breadcrumbs / back link** (Claims › Water damage › Edit) | 4 | 1 | Detail and edit pages have no way up except the nav. |
| **Inline validation on blur**, with an error summary at the top of a long form that links to each field | 4 | 2 | Field errors exist on submit only. |
| Sticky table header + sticky first column | 3 | 2 | Needs `.pf-table-wrap` as the scroll container with `max-height`. Only for pages with more than 25 rows. |
| Compact density honoured in tables | 3 | 1 | Covered by `layout.density` (§2.2). |
| Column sorting | 4 | 3 | Needs a backend `sort` param. Phase 2. |
| Unsaved-changes guard on forms | 3 | 2 | |
| Bulk actions beyond delete (bulk move) | 3 | 3 | Uses transitions; Phase 2 with the board. |
| Keyboard shortcuts (`n` new, `/` focus filter, `[` sidebar, `?` help) | 2 | 2 | |
| Column chooser | 2 | 3 | Phase 2+ |
| Saved filters | 2 | 3 | The filters already persist per session in the store. Phase 3 with workspaces. |
| Dark-mode parity | 4 | 0 | Already right in every screenshot. Keep it locked by the matrix in §6. |

**Top 8, in build order:**

1. **Record header.** A detail page has:
   - eyebrow = singular ("CLAIM")
   - h1 = title field, falling back to "Untitled claim"; never a UUID
   - status badge next to the h1
   - meta line: key refs, e.g. "Policy Number 1 · Filed 3 Jan 2030"
   - transitions as buttons in their own group, labelled "Move this claim". Allowed moves are primary (the first
     one) or secondary. Disallowed moves are hidden behind "More moves" when there are more than 4; otherwise they
     show disabled with a `title` saying why: "Only from Submitted".
   - Edit as a secondary button, and Delete inside a `Menu` ("More actions") as a danger item, apart from the
     moves.
2. **Messages and toasts** (§4). The `Toaster` is `role="status"` and `aria-live="polite"`, at the bottom-start
   on desktop and the bottom on a phone. It lasts 5s and pauses on hover and focus. Errors stay inline as Alerts,
   never as a toast.
3. **Value formatting and status badges** (§5). A `FieldValue` switch, plus `option labels` in the spec,
   defaulting to the humanised value.
4. **Two empty states.**
5. **Filter bar.** Selects for enums and refs, chips for active filters, and "Clear all".
6. **Breadcrumbs and back.**
7. **Inline validation on blur, plus an error summary.**
8. **Density and sticky header**, together, for list pages.

---

## 4. Human messages: copy style guide

### Rules

1. **Name the thing.** Use the record's title in quotes, never "this item" or an id. If there's no title, use
   "this <singular>".
2. **Field labels, not field names.** Write "Incident date", never `incidentDate`. The runtime has `field.label`;
   the backend's zod messages are rewritten client-side, keyed by path, to the label.
3. **Say what to do, not what went wrong.** "Enter an incident date", not "incidentDate must not be blank".
4. **Sentence case and short.** At most 1 sentence for a toast, 2 for an error. No "Error:", no exclamation marks,
   no "successfully".
5. **Verbs on buttons, matching the outcome.** "Create claim", "Save changes", "Delete claim", "Approve claim".
   Never bare "Delete" or "Submit" when the object is known. "New" → "New claim".
6. **Destructive copy says what is lost**: the record, its children with counts, and that it can't be undone.
7. **Refusals from rules** (409, or a transition not allowed) explain the rule in the user's terms and the way
   forward.
8. **Truncate titles in messages at 60 characters with "…"**, and keep the full title in the `title` attribute.

### Templates

`{S}` = singular, lowercase (`{Sc}` capitalised). `{T}` = the record title, quoted and truncated. `{P}` = plural (`{Pc}` capitalised). `{F}` = a field label.

| Situation | Template | Example |
|---|---|---|
| Created (toast) | `{Sc} {T} created.` | Claim "Water damage in kitchen" created. |
| Saved (toast) | `Changes to {T} saved.` | Changes to "Water damage in kitchen" saved. |
| Deleted (toast) | `{Sc} {T} deleted.` | Claim "Water damage in kitchen" deleted. |
| Bulk deleted | `{n} {P} deleted.` | 3 claims deleted. |
| Moved (transition) | `{T} is now {state label}.` | "Water damage in kitchen" is now Approved. |
| Counter applied | `{counter label}: {T} now has {field} {value}.` | Add stock: "Blue mug" now has 14 in stock. |
| Required field | `Enter {a/an} {F lower}.` (`Choose a {F lower}.` for selects and refs) | Enter an incident date. / Choose a policy. |
| Too short / too long | `{F} needs at least {min} characters.` / `{F} can be at most {max} characters.` | Summary can be at most 200 characters. |
| Number range | `{F} must be at least {min}.` / `… more than {min}.` (exclusiveMin) / `… between {min} and {max}.` | Length must be more than 0 cm. |
| Field vs field | `{F1} must be on or after {F2}.` | File by must be on or after Incident date. |
| Email / date format | `Enter an email like name@example.com.` / `Enter a date.` | |
| Unique conflict (409) | `Another {S} already has this {F lower}.` | Another truck already has this plate. |
| Transition not allowed | `Can't {verb} {T}: {S} can be {past} only when it is {from states}.` | Can't pay "Water damage": a claim can be paid only when it is Approved. |
| Hook refusal | The hook's message, as written. The book tells hook authors to follow this guide. | Approval needs an assessment first. |
| Permission | `You can't {verb} {P}. Ask a {roles} to do it.` | You can't edit roles. Ask a manager to do it. |
| Signed out | `Sign in to {verb} {P}.` | Sign in to add claims. |
| Not found | Title `{Sc} not found`, body `It may have been deleted. ` + link `Back to {P}` | |
| Network / 500 | `Couldn't reach the server. Check your connection and try again.` + Retry button | |
| Empty, first use | Title `No {P} yet`, body `{Pc} you add appear here.`, action `New {S}` | No claims yet. Claims you add appear here. |
| Empty, filtered | Title `No {P} match these filters`, action `Clear filters` | |
| Empty nested | `No {child P} for this {S} yet.` + `Add {child S}` | No claim items for this claim yet. |

### Delete confirmation

| Part | Template |
|---|---|
| Title | `Delete {S} {T}?` (bulk: `Delete {n} {P}?`) |
| Body | `This deletes the {S} and its {n} {child P}. You can't undo this.` If there are no children: `You can't undo this.` |
| Bulk body | List up to 3 titles, then "and {n−3} more". |
| Buttons | `Cancel` (secondary, gets focus first) then `Delete {S}` (solid danger fill, not the pale danger-surface). |
| Refused by a rule (`whileParent`) | Don't open the dialog. Show the Alert: `Can't delete {T}: it still has {n} {child P}. Delete or move them first.` |

The child counts come from the nested lists already loaded on the detail page; the list page uses the counts or
omits them.

---

## 5. Status badges: tones from the state machine

The contract tones are `neutral`, `info` (new, the accent), `success`, `warning` and `danger`. They're resolved at
generate time into `ResourceConfig.states: {value, label, tone}[]`, so the runtime only looks them up.

**Resolution order. The first rule that matches wins:**

1. **The spec says so.** An optional `stateMachine.tones: { "<state>": "<tone>" }` in the spec, for the agent when
   the request names colours or meanings.
2. **Lexicon match** on the state name (lowercased, split on `-`, `_` and spaces; any token matches):

| Tone | Tokens |
|---|---|
| `success` | done, complete(d), approved, accepted, paid, delivered, shipped, hired, active, open (for a course or role), published, resolved, closed-won, enrolled, confirmed, passed, fulfilled, settled, live |
| `danger` | rejected, denied, declined, cancelled/canceled, failed, lost, lapsed, expired, void, blocked, overdue, withdrawn, closed-lost, banned, error |
| `warning` | pending, review, in-review, awaiting, waiting, waitlist(ed), on-hold, hold, held, appeal(ed), escalated, draft-review, needs, flagged, late, partial |
| `info` | in-progress, progress, screening, interview(ing), loading, in-transit, transit, submitted, scheduled, offered, processing, assigned, started |
| `neutral` | draft, new, planned, created, idle, inactive, archived, closed (without won or lost) |

3. **Graph position**, when no token matches:
   - The **initial** state (the field `default`) is `neutral`.
   - A **terminal** state (no transition leaves it) is `danger` when the transition that enters it has a negative
     name (reject, deny, cancel, fail, withdraw, lapse, void), and `success` otherwise.
   - Any **other** state is `info`.
4. **Sanity pass.**
   - If more than half of the states came out the same non-neutral tone, demote the middle states to `info`, so
     the badges still tell states apart.
   - `archived` and `closed` are always `neutral` unless rule 1 set them.

Rendering:

- The badge label is the humanised value ("In review"). A short `title` gives the state and what moved it there,
  once there's an audit log.
- Badges never carry meaning by colour alone: the label is always visible, and each tone has a 6px leading dot
  (`●`) so it survives greyscale and colour blindness.
- The same tone drives the board column dot, the dashboard counts, and "Needs attention" (= warning).
- The contrast test in `src/web/themes.test.ts` already covers each tone's text on its surface. Add `info` there
  (accent text on an accent-tinted surface at 8%).

Boolean fields keep Yes (success) and No (neutral). Enum fields that aren't state machines show as a neutral badge
only when they have 6 or fewer values; otherwise they're plain text.

---

## 6. Design score rubric and the long-text screenshot matrix

### 6.1 Rubric (0–100), for a screenshot-reviewing agent

The reviewer scores **one app** from its page set: list, detail, new, new-invalid and delete; light and dark;
desktop and phone. Each criterion has fixed anchors, so two reviewers land within ±5. Score the worst page for
each criterion, not the average.

| # | Criterion | Points | Full marks | Half | Zero |
|---|---|---|---|---|---|
| C1 | **Record identity** | 15 | Every list's first column and every detail heading is a human title; nested tables link on a title; no UUID visible except an explicit Id row | A title exists but a heading or a nested link uses an id, a number or "1" | Any heading is a UUID, or a list has no human column |
| C2 | **Layout integrity** | 15 | No horizontal page scroll; no clipped text without a tooltip; no overlap; table overflow is scrollable and hinted | One page with a wrapped-mid-word cell or an unhinted cut-off column | Horizontal page scroll or overlapping boxes anywhere |
| C3 | **Hierarchy and actions** | 15 | One primary action per page; moves grouped apart from Edit/Delete; Delete visually destructive and separated; headings scale sensibly | Actions all present but in one flat row of equal weight | Primary action unclear or destructive action looks primary |
| C4 | **Copy** | 10 | Messages follow §4: labels, record names, verbs on buttons, delete names the record and its children | Mostly human, with 1–2 machine strings | camelCase field names, "must not be blank", bare "Delete this item?" |
| C5 | **Data presentation** | 10 | Status as toned badges; enums humanised; numbers right-aligned, tabular and sensibly rounded; dates localised | Raw values but aligned | Raw enum slugs, `0.000001`, ISO strings everywhere |
| C6 | **Responsive / phone** | 10 | Nav is a drawer below 768px; toolbar collapses into a menu; forms are single column; dialog buttons reachable; tap targets ≥ 40px | Works but the nav or toolbar takes over half the first screen | A permanent sidebar on a phone, or content off-screen |
| C7 | **Theme fidelity and dark parity** | 10 | The requested kit, theme and density are visible; dark mode is equal in finish (no light islands, focus rings visible); character matches the request | Right kit and theme, density ignored | Wrong kit or theme, or broken dark mode |
| C8 | **States and feedback** | 10 | Loading skeletons; empty states with an action and a filtered variant; inline errors with a summary; success confirmed (toast or visible change) | Errors inline but success silent, or one empty state for both cases | Blank pages, errors only in the console, dialogs without a backdrop |
| C9 | **Consistency** | 5 | One control style per kind (no outlined/underlined mix), one spacing rhythm, aligned edges | One mismatch | Several |

**Caps** stop one good criterion from hiding a broken one:

- Horizontal page overflow at any viewport caps the score at **60**.
- A UUID as an h1 caps it at **70**.
- A destructive action without confirmation caps it at **50**.

The reviewer outputs JSON:

```json
{ "score": 74, "criteria": { "C1": 15, "C2": 8 }, "caps": [], "worst": [{ "png": "…", "criterion": "C2", "note": "…" }] }
```

Anchor calibration: from the run-2 screenshots, seeded-opus-freight scores about 58 (C1 7, C2 7, C3 9, C4 5,
C5 3, C6 n/a → 5, C7 6, C8 7, C9 4) and plain-opus-freight about 84. Keep these two as the reviewer's reference
pair in its prompt.

### 6.2 Long-text screenshot test matrix

**Axes.** Kits (3) × themes (5) × modes light/dark (2) × viewports desktop 1280×800 / phone 390×844 (2) = 60
combinations.

- **DOM assertions** (cheap, no model) run on all 60.
- **Screenshots for the agent** cover a pairwise subset of 12, chosen so every kit×theme, kit×mode and
  kit×viewport pair appears at least once. Any combination whose assertions fail is always screenshotted too.

**The fixture app.** A generated target, `targets/longtext/spec.json`, with three resources:

- `projects` (stateMachine with 6 states, long state names)
- `tasks`, nested under projects (textarea, url, email, number, date, ref)
- `people`

It has 12 extra one-field resources with long names (to load the nav), `auth` (so the toolbar holds a sign-in
form), and the brand "Northwind Regional Logistics & Customer Operations".

**Fixture rows** (seeded through the HTTP API before the shots):

| Row | Values |
|---|---|
| `short` | Every text field "A"; numbers 0 |
| `typical` | Realistic values |
| `long-words` | Title is 240 characters of normal prose |
| `no-spaces` | Title is a 120-character single token: "Pneumonoultramicroscopicsilicovolcanoconiosis…" |
| `url` | A 300-character URL with a query string in the url field and in the title |
| `email` | A 64-character local part plus a 60-character domain |
| `intl` | CJK title (40 characters), Arabic (RTL) note, emoji ZWJ sequences "👩🏽‍💻📦" |
| `numbers` | 999 999 999 999.99, −42, 0.000001, 1e15 |
| `enum` | State "awaiting-external-review-by-underwriting" |
| `textarea` | 5,000 characters with 40 line breaks |
| `ref-long` | A task whose project has the 240-character title |
| list volume | 0 rows (empty), 1 row, 26 rows (pagination) |

**Pages per combination:**

- list (0, 1 and 26 rows)
- list filtered to empty
- detail of `long-words`, `no-spaces`, `url`, `intl` and `textarea`
- new
- new-invalid (submit empty)
- edit of `no-spaces`
- the delete dialog of `long-words`
- nav collapsed (desktop)
- phone drawer open
- toolbar signed-in with a 60-character user name
- board view and sheet, once those ship

That's about 16 pages, so about 960 assertion runs in about 4 minutes of headless time with a shared browser.

**Assertions.** Each runs in the page and must pass. This is implemented as one new read-only stepper engine
action, `assert_layout`, in `stepper/engine/actions/measurement.py`:

- It declares its `params` (`checks`, `ignore`, `min_target`).
- It reports **failed** with the offending selector, text and rect.
- Per the stepper rules, it doesn't resolve elements through the fuzzy cascade.

| ID | Assertion | How |
|---|---|---|
| A1 | No horizontal page overflow | `document.documentElement.scrollWidth <= innerWidth + 1` |
| A2 | Nothing outside the viewport horizontally, except inside a scroll container | For every visible element, `rect.right <= innerWidth + 1` unless an ancestor has `overflow-x: auto` or `scroll` |
| A3 | No clipped text without a tooltip | For elements with `scrollWidth > clientWidth + 1` or `scrollHeight > clientHeight + 1` and computed `overflow`/`text-overflow` hiding it: the element or its closest `[title]` ancestor has a non-empty `title`, or the element is inside a scroll container |
| A4 | No overlapping boxes | Within the same container, pairwise rect intersection of visible siblings in the header, toolbar, page actions, filter bar, form rows, dialog actions and table cells is 0 (tolerance 1px). Positioned overlays (dialog, drawer, toast, tooltip) are excluded. |
| A5 | Headings readable | The h1 is at most 3 lines (`rect.height / lineHeight <= 3`) and has `title` when clamped. The h1 is never a UUID: `/^[0-9a-f]{8}-[0-9a-f]{4}-/i`. |
| A6 | Table cells sane | No `td` taller than 4 lines. No word broken inside the first column (`white-space: nowrap` or a single line). |
| A7 | Phone targets | At 390px, every visible `a`, `button` or `[role=button]` in the nav, toolbar, page actions and dialog is ≥ 40×40 CSS px (or a 24px target with 8px spacing). |
| A8 | Dialog fits | An open dialog's rect is inside the viewport; its buttons are visible without scrolling the page. |
| A9 | Landmarks | Exactly one `main`; one `nav[aria-label]` for the main menu, plus pagination and breadcrumb navs, each with a unique name. The drawer toggle has `aria-expanded` matching the state. Collapsed-rail links have an accessible name. |
| A10 | Nav reachable | In every sidebar state (expanded, rail, phone closed then opened), every nav link can be reached by Tab and is not `inert` or `visibility:hidden` while its container is shown. |
| A11 | Focus visible | Tab to the first nav link, the primary button and a field: the computed `outline` or `box-shadow` differs from the unfocused state. |
| A12 | Contrast on rendered text | Sample the badge, muted, link and error text: contrast ≥ 4.5:1 against the computed background, in both modes. This backs up `themes.test.ts` with real rendering. |

**Feeding failures back to the spec agent (the Phase 2 finish gate):**

- On a failure, the gate sends the agent: the assertion id, the page, the combination, the element's selector and
  text, and the cropped screenshot of the element's rect plus 40px.
- Kit-level failures (A1–A4, A6–A12) are generator bugs, not spec bugs. They fail CI in `npm run accept:ui` and
  are never sent to the agent. Only failures the spec can fix go back, such as A5 (no title field) and C1/C4 from
  the rubric.
