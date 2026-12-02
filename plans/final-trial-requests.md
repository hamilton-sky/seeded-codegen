# Writing the final trial's requests

From the spec-authoring research of 2026-12-02 (report: https://claude.ai/artifact/HtxKtffm147Bu4hCXMfn1e,
experiment: `trial/builder-experiment/`). For the final 4-app trial and any later trial that compares how an agent
authors specs.

## Why

The phase 4 requests name every field, path, value and status. That was right for run 1 and run 2: the judge's
acceptance tests and workflows call those names, and a request that left them out cost checks that said nothing about
the app (inventory's `delta`, the 204 of a delete). It also makes the request a dictation. In the builder experiment,
every request written that way scored 100% for every mode and both models (112 of 112 runs), so the trial could not
tell good design from transcription.

The one vague request (`trial/builder-experiment/requests/vague.md`, an equipment rental shop that names no field) was
the only request that produced validator retries, and it is the kind of request a real user writes. The final trial is
meant to prove the generator handles complex logic, so its requests must make the agent design that logic.

## The rule: name the contract, describe the logic

Split every request into two parts.

1. **The contract: only what the judge calls.** Name the paths, fields, values and statuses that the acceptance tests
   and the stepper workflows use, and nothing more. Keep this as a short list at the end ("The judge uses: ..."), not
   woven through the prose. If a check needs it, it goes here. If no check needs it, it doesn't.
2. **The logic: in the business's own words.** State machines, guards, who may do what, totals, limits, jobs and
   notifications are told as the owner would tell them, with no spec vocabulary: no "state machine", "guard",
   "aggregate", "whileParent", "readOnly" or "effect".
   - Write "you can't hand over a rental that has no items on it", not "a hand-over transition with a guard on lines,
     min 1".
   - Write "you can't add or remove items once it has been handed over", not "whileParent".
   - Write "only managers can waive a late fee", not "permissions.actions".

## What to check before the trial starts

- `src/phase4-requests.test.ts` must still hold every request to naming each name its checks use. That test is the
  contract half, and it should pass unchanged.
- No sentence of the logic half uses a word from the spec's types (`grep` the request for the field names of
  `src/http/spec.ts`'s types and the words in the list above).
- At least half of each app's rules need a decision from the agent: what is a state, what is a guard, which rule is
  a hook. The rental request has about a dozen of them.
- Score design as well as checks. Use a rubric per app, built the way the experiment's are
  (`trial/builder-experiment/requests/*.rubric.json`, `score.mjs`), but written as facts about behaviour. Write
  "cancelling after hand-over is refused", not "transition cancel has from [quote, confirmed]". Run the rubric against
  both arms.

## Example

`trial/builder-experiment/requests/vague.md`. All 8 specs it produced (one-shot and builder, Haiku and Opus) modelled
the same app: a rental state machine with a guarded hand-over, computed line costs, items locked after hand-over, a
nightly overdue job, an accounting webhook and a manager-only waive action. The vague style is hard enough to make
the agent design, and still clear enough for it to land.
