# Follow-ups: ui-generator

What the run left for later: minor findings of passing reviews, the findings a level 2 ticket passed with after 2 review rounds, and Done when checks this host could not pass. Each is a candidate for a cleanup ticket.

## 01-ui-scaffold-and-serving (left for later)

- 1. minor vendor/panel-frame-ui/pack.mjs: when a build step fails, sh() calls process.exit(1) inside the try, so the finally never runs and the pfu-pack-* temp folder is left behind. Fix: throw from sh() and exit after the finally, or clean up before exiting. (single review)
- 2. minor web-runtime/test/web-serve.test.ts: no unit test covers "UI not built (dist/web missing): /ui/ is 404 JSON". Behaviour is correct and edge_cases.test.mjs covers it; a unit-level check would catch a regression sooner. (single review)

## 03-stepper-http-domain (left for later)

- 1. minor trial/stepper.mjs (removeInstalled/readManifest): the delete root m.stepperDir from out/stepper-installed.json is never checked against realpath(STEPPER_DIR) or SANDBOX; a corrupted manifest could make remove unlink files elsewhere. Fix: refuse a stepperDir that is not realpath(STEPPER_DIR) or realpath(SANDBOX). (single review)
- 2. minor trial/stepper.mjs (removeInstalled): inside(root, full) is lexical; a recorded folder swapped for a symlink after install would be followed. Fix: realAncestor each entry's parent before unlinking. (single review)
- 3. minor stepper-ext/stepper/sites/http/session.py (HttpClient._read): answer.read() has no size cap and the timeout is per socket read; cap (e.g. 10 MB) and fail past it. (single review)
- 4. minor stepper-ext/stepper/sites/http/pages/http_page.py (_int): str.isdigit() accepts Unicode digits like "²"; int() then raises. Use isascii() and isdigit(), or try/except. (single review)
- 5. minor trial/stepper.mjs (run without --sandbox): the stepper run can write reports/screenshots/heal cache into the real checkout that remove does not touch; note it in the usage text. (single review)
