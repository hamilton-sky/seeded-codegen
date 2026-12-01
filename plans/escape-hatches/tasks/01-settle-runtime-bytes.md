# Settle whether the copied web runtime and stepper templates may change for every --ui app

Type: settle
Status: resolved
Blocked by: —
Test first: no
Level: 1

The brief says specs without hooks or actions must "generate byte-identical output". The backend can keep
that literally (the hooks runtime is copied only when a spec needs it). The UI side cannot without a cost: the
action button needs a change to files that `renderWeb` copies as is into **every** `--ui` app, whatever its
spec: `web-runtime/web/config.ts` (an optional `actions` field on `ResourceConfig`),
`web-runtime/web/detail-page.tsx` (the buttons), and the stepper templates `src/web/stepper-site/base_page.py`
(an `Action` descriptor, `actions` on `Resource`, a click method) and `src/web/stepper-site/resource_actions.py`
(the `<app>_action` glue). Every per-resource file stays byte-identical either way.

Options (the user decides; it changes what "byte-identical" means for them):

- **A (recommended).** Change those four files once. For a spec without actions, a `--ui` app then differs from
  today's only in those four copied files (plus the new `.codegen-manifest.json`, which every app gains);
  backend-only output and every per-resource file stay byte-identical. The golden test (spec.md § Story 1) lists the
  four as the only files allowed to change. Cost: an existing `--ui` app shows a one-time diff in four runtime
  files the first time it is regenerated.
- **B.** Leave those four files untouched. When a spec declares actions, the generator copies extra files: a
  second detail page that renders the buttons (`web-runtime/optional/action-detail-page.tsx`, about 200 lines
  duplicating `detail-page.tsx`, against the house plan's no-duplicates rule), a POM module
  (`src/web/stepper-site/action_page.py`, `ActionDetailPage(DetailPage)` with `click_action`), a glue module
  (`src/web/stepper-site/custom_actions.py`, `<app>_action`), and a register line (spec.md § Story 4). Output for specs without actions is literally byte-identical. Cost: two detail pages to keep in step.

Write the choice under Answer as `A` or `B`, with any files the user adds to or removes from the list.

## Not in this ticket

- Building either option — the action-button ticket builds the chosen one.

## Done when

- The Answer names A or B, and for A the exact list of files that may change.

## Reference

- spec.md § Story 1 (last bullet), § Migration and compatibility
- `src/web/render.ts` (`RUNTIME_FOLDERS`), `src/web/render-stepper.ts` (`template`)

## Answer

A

**Decision**: option A, chosen by the user (decision card answered 2026-12-01 06:08 UTC, relayed by the
conductor: "Let the custom-action button change the shared detail page for every generated UI app?" → "Yes,
change it once"). No files added to or removed from the list. The exact list of files that may change in the
output of a spec without actions (source → path in the generated app):

1. `web-runtime/web/config.ts` → `src/web/runtime/config.ts`
2. `web-runtime/web/detail-page.tsx` → `src/web/runtime/detail-page.tsx`
3. `src/web/stepper-site/base_page.py` → `stepper-site/poms/<stem>/pages/base_page.py`
4. `src/web/stepper-site/resource_actions.py` → `stepper-site/stepper/sites/<stem>/pages/resource_actions.py`

Every other file `renderWeb` returns, and everything `renderBackend` returns, stays byte-identical with the same
set of paths for a spec without hooks or actions (plus the `.codegen-manifest.json` that `build.js` adds to
every app, which neither function returns).

**Built**: no code (settle ticket). Changed only this ticket's Status and Answer and one line in `map.md`.

**Proof**:
- "The Answer names A or B, and for A the exact list of files that may change": the first non-empty line under
  `## Answer` is `A`, and the list above names the four files with their source and generated paths. Checked by
  running the acceptance helper that reads it:
  `node -e "import('./plans/escape-hatches/acceptance/helpers.mjs').then(m=>console.log(m.ticket01Option()))"`
  printed `A`.

**Decisions**:
- A, for these reasons: one detail page and one POM/glue pair stay the single source (option B would copy
  about 200 lines of `detail-page.tsx` into `web-runtime/optional/action-detail-page.tsx`, against the house
  plan's no-duplicates rule, and every later detail-page fix would have to be made twice); the generator keeps
  one code path for apps with and without actions instead of a conditional copy plus an extra register line;
  and the cost is bounded and one-off: an existing `--ui` app shows a diff in four runtime/template files the
  first time it is regenerated, with every per-resource file and all backend output unchanged.
- Rejected: **B** (leave the four files untouched; copy `action-detail-page.tsx`, `action_page.py`
  (`ActionDetailPage(DetailPage)`), `custom_actions.py` and a register line only when a spec declares actions).
  It would keep output for specs without actions literally byte-identical, but at the price of two detail pages
  to keep in step for the life of the generator; the user chose not to pay that.

**Shortcuts taken**: none.

**For later tickets**:
- The action-button ticket builds option A: an optional `actions` field on `ResourceConfig` in
  `web-runtime/web/config.ts`, the buttons in `web-runtime/web/detail-page.tsx`, an `Action` descriptor,
  `actions` on `Resource` and a click method in `src/web/stepper-site/base_page.py`, and the `<app>_action` glue
  in `src/web/stepper-site/resource_actions.py`. None of option B's files (`web-runtime/optional/action-detail-page.tsx`,
  `src/web/stepper-site/action_page.py`, `src/web/stepper-site/custom_actions.py`) should be created.
- The golden test (spec.md § Story 1) allows exactly those four generated paths to differ; the acceptance
  helper `ticket01Option()` returns `A` from this Answer. Keep `A` as the first non-empty line here.
- For a spec without actions, the changed `detail-page.tsx` must render no action buttons (an absent or empty
  `actions` field shows nothing), so the existing UI workflows keep passing.
