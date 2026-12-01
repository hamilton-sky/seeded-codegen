# Follow-ups: trial-run-2

What the run left for later: minor findings of passing reviews, the findings a level 2 ticket passed with after 2 review rounds, and Done when checks this host could not pass. Each is a candidate for a cleanup ticket.

## 01-move-to-the-new-stepper-main (left for later)

- 1. minor src/stepper-mjs.test.ts: the accept-ui case decides "nothing was built" by stat-ing the real repo's `out/accept-ui/todo`. If the refusal ever regressed, the test would let accept-ui start a real build in the repo's `out/` for up to 60s before the timeout. Change: run it on a repo copy, or point accept-ui's output somewhere temporary. (single review)
- 2. minor src/web/stepper-site/resource_actions.py: carried over from round 1 and still open. `amount` is declared `number` and `page` `int`, while `_execute` checks types its own way: a numeric-string `amount` passes `_execute` but is refused at validate time; a numeric-string `page` passes validate but is refused by `_execute`. Change: make `_execute` match the declared types, or note the difference. (single review)

## 02-stepper-validate-and-book (left for later)

- 1. minor, src/web/stepper-tools.ts: `HTTP_DOMAIN`, `DEFAULT_STEPPER_DIR` and the checkout check (`checkCheckout`) duplicate the same constants and check in trial/stepper.mjs, so the two can drift. Have stepper.mjs import them from the compiled module (it already loads that module for run), or note that the two must change together. (single review)
- 2. minor, src/web/stepper-tools.ts: `call()` spawns Python without `detached`. On a timeout, SIGKILL reaches Python but not any children it started, unlike `runLogged` in stepper.mjs, which kills the whole process group. Spawn it detached and kill `-pid`, as stepper.mjs does. (single review)
