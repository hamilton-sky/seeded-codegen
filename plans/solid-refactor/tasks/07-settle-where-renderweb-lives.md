# Settle where the TypeScript-composing renderWeb lives once the web layer stops importing the backend

Type: settle
Status: resolved
Blocked by: —
Test first: no
Level: 1

The user decides, because the choice changes what the bar means. The planner recommends A, but that is a
recommendation, not the user's answer. Only ticket 04 waits for it; the rest of the plan does not depend on it.

Two lines of the bar cannot both hold literally:
- "src/web/ imports nothing from src/backend/" (P1-3).
- "every existing test passes unchanged".

Today `renderWeb(model, name, checks?, ui?)`, exported from `src/web/render.ts`, returns the **TypeScript** `--ui` app's composition, and the tests pin it:
- `package.json` built from the Express backend's `PACKAGE`;
- `tsconfig.json` from its `TSCONFIG`;
- the app's src/server/app.ts from `renderApp(model, { ui: true })`;
- its test/app.test.ts from `renderTests(model, { ui: true })`.

`src/render-golden.test.ts` hashes every file `renderWeb` returns. `src/web/render.test.ts` asserts that `app.ts` equals `renderApp(model, { ui: true })` and compares `package.json` with `renderBackend`'s. Any `renderWeb` in `src/web/render.ts` that returns those files has to reach the TypeScript backend.

Ticket 04 builds the rest of P1-3 either way:
- `renderUi(model, name, checks?, ui?)` in `src/web/render.ts` returns only the UI's files and depends only on the model and the UI options.
- Each target provides a `WebHost`.
- The TypeScript and Python `--ui` apps are composed from `renderUi` plus their target's host.

The only open question is where the old `renderWeb` lives.

Options:

- **A (planner's recommendation).** `renderWeb` stays exported from `src/web/render.ts`, with today's signature and output, as a thin wrapper: `renderUi(...)` composed with the TypeScript target's web host.
  - That file then has exactly one import from `src/backend/`: `../backend/typescript-web-host`. None of `PACKAGE`, `TSCONFIG`, `renderApp`, `renderTests` or `kebab` is imported.
  - The layering test allows that one import and nothing else.
  - The bar reads: "src/web/ imports nothing from src/backend/ except `renderWeb`'s one compatibility import".
  - No test, trial script or acceptance helper changes.
  - Cost: one documented exception to the layering rule.
- **B.** No exception. `src/web/render.ts` exports `renderUi` and the UI checks only. The TypeScript-composing `renderWeb` moves to the TypeScript target (for example `src/backend/typescript-web.ts`, a new file). Every caller changes the line that imports `renderWeb`; the assertions stay the same.
  - 7 test files: `src/render-golden.test.ts`, `src/web/render.test.ts`, `src/web/pages.test.ts`, `src/web/stepper-site.test.ts`, `src/backend/python/render.test.ts`, `src/phase4-docs.test.ts`, `src/phase4-judge.test.ts`.
  - 5 trial scripts: `trial/accept-regen.mjs`, `trial/stepper.mjs`, `trial/phase4/judge.mjs`, `trial/phase4/driver.mjs`, `trial/phase4/run-seeded.mjs`. `trial/builder-experiment/lib.mjs` reads only `uiSpecErrors`, which stays.
  - Acceptance tests and helpers in 4 earlier plans:
    - `plans/escape-hatches/acceptance/`: `helpers.mjs`, `story_1_declare_hooks_and_actions_in_a_spec.test.mjs`, `story_4_use_a_custom_action_from_the_ui_and_the_stepper.test.mjs`.
    - `plans/python-backend/acceptance/`: `helpers.mjs`, `goal_and_the_bar.test.mjs`.
    - `plans/trial-all-targets/acceptance/`: `helpers.mjs`, `story_1_shared_instructions_for_both_arms.test.mjs`, `story_4_judge_any_app_folder_the_same_way.test.mjs`.
    - `plans/trial-run-2/acceptance/helpers.mjs`.
    - Of these, `plans/python-backend/acceptance/goal_and_the_bar.test.mjs` also reads `renderWeb` from the *baseline's* `web/render.js` (`baselineDist('web/render.js').renderWeb`), so under B it would need to read `renderWeb` from a different path for its baseline than for the current build.
  - Cost: the bar's "every existing test passes unchanged" holds for assertions only, and the trial harness changes in the PR that comes just before the trial.

Write the choice under Answer as `A` or `B`.

## Not in this ticket

- Building either option, the `WebHost` contract and `renderUi`: ticket 04.

## Done when

- The Answer names A or B.

## Reference

- spec.md § Story 5, § Goal and the bar, § Decisions
- src/web/render.ts, src/web/render.test.ts, src/render-golden.test.ts (read-only)

## Answer

A

The user chose A ("Keep it as a thin wrapper") on 2026-12-02, answering the decision card.

- `renderWeb` stays exported from `src/web/render.ts` with today's signature and output, as `renderUi(...)` composed with the TypeScript target's web host.
- `src/web/render.ts` keeps exactly one import from `src/backend/`: `../backend/typescript-web-host`. The layering test allows that one import and nothing else.
- The bar reads: "src/web/ imports nothing from src/backend/ except `renderWeb`'s one compatibility import".
- Rejected: B. It holds the layering rule with no exception, but it changes the import line in 7 test files, 5 trial scripts and the acceptance helpers of 4 earlier plans, right before the final trial, so "every existing test passes unchanged" would hold for assertions only.
