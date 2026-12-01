# Settle whether the copied web runtime and stepper templates may change for every --ui app

Type: settle
Status: open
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
