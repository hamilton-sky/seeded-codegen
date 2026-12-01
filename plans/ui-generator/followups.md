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

## 04-generated-stepper-site (left for later)

- 1. minor plans/ui-generator/tasks/04-generated-stepper-site.md: `Not in this ticket` still rules out changing trial/stepper.mjs while Touches now includes it; plan owner should update that line. (single review)
- 2. minor trial/stepper.mjs: in finally and the cleanup closure, `keepArtifacts(); removeInstalled();` is unguarded; if cpSync/rmSync throws, removeInstalled never runs and a non-sandbox run leaves installed files in the real checkout. Fix: try { keepArtifacts(); } finally { removeInstalled(); }. Artifacts from several runs also pile up in out/stepper-run/artifacts/<site>. (single review)
- 3. minor src/web/render.ts (uiNameErrors): a --ui name that is a Python keyword (class, import, for, in, is, pass, ...) passes the regex and breaks `from poms.<name>...`. Reject Python keywords. (single review)
- 4. minor src/web/render-stepper.ts: upper(f.name) maps fooBar and foobar to the same FIELD_FOOBAR/FILTER_FOOBAR, so one Locator replaces the other. Build from snake(f.name) or reject the collision. (single review)
- 5. minor src/web/stepper-site/resource_actions.py: with no detail page, CreateAction stores found[-1]["id"], possibly an older row with the same values, searching only page 1; DeleteAction's gone-check reads only page 1. Compare against ids present before submitting, or document the limit. (single review)

## 06-accept-ui-and-the-bar (left for later)

- 1. major, belongs to ticket 03, trial/stepper.mjs: a full accept:ui run left 84 PNGs in the real checkout at stepper/sites/shared/artifacts/screenshots/. Target workflows live at targets/<t>/workflows/, so the stepper picks site `shared` from that path; keepArtifacts only moves artifacts/ out of site folders the install created, so shared/ is never cleaned. The stepper's .gitignore covers stepper/sites/shared/, so git status shows nothing. Fix: in runWorkflows also move and remove stepper/sites/shared/artifacts when the run created it, or refuse when it already exists. (Conductor note: the 84 files were removed by hand.) (single review)
- 2. minor trial/screenshots.py: `resource` is only type-checked yet goes into the PNG path, POST URL and a CSS selector; reject a resource not matching ^[a-z0-9-]+$ in read_pages. (single review)
- 3. minor trial/accept-ui.mjs: keepRunFiles copies .log/.app.log from the shared out/stepper-run/ which stepper.mjs does not clear; copy only files modified since this target's run started. (single review)

## 08-feature-review-fixes-1 (left for later)

- 1. minor trial/stepper.mjs: refusal uses existsSync, which follows symlinks; a dangling symlink at shared/artifacts is not refused. Use lstatSync. (single review)
- 2. minor trial/stepper.mjs: with --sandbox a stray shared/artifacts gets copied into the sandbox, so run --sandbox refuses, after makeSandbox leaves out/stepper-sandbox behind. Skip the refusal in sandbox mode or remove it from the copy. (single review)
- 3. minor trial/stepper.mjs: cpSync merges into out/stepper-run/artifacts/shared, mixing earlier runs' screenshots. Clear the destination at run start. (single review)
- 4. minor trial/stepper.mjs: if cpSync throws in keepArtifacts, removeInstalled() is skipped. Wrap keepArtifacts in try/finally. (single review)

## 09-feature-review-fixes-2 (left for later)

- 1. minor trial/stepper.mjs (keepReports): a symlinked reports/, allure-results or summary is not recorded and run output through it stays. Refuse at start or record the link target. (single review)
- 2. minor trial/stepper.mjs (summary restore): writeFileSync follows symlinks; if summary/ was deleted, ENOENT skips the remaining restores. lstat before writing and mkdirSync(dirname) before restoring. (single review)
- 3. minor trial/stepper.mjs: --sandbox still creates out/stepper-sandbox before the shared/artifacts refusal. Check before makeSandbox() or remove the sandbox on refusal. (single review)

## feature review (left for later)

- 1. minor src/web/render.ts (ticket 07): the nav leaves out a resource that has create but no list, and decisions.md does not say whether that is accepted. Add one line to decisions.md, or give such a resource a "New <x>" link. (feature review)
- 2. minor src/web/render.test.ts (ticket 02): the immutable-on-edit test only matches regexes against the source. Render the edit control in the generated component test, or record the gap. (feature review)
- 3. minor targets/contacts/workflows/contacts_address_book.json (ticket 05): no step for limit=1.5 or offset=-1, each should get http_assert_status 400. Add both. (feature review)
- 4. minor trial/stepper.mjs (ticket 09): followups under 09 still open (symlinked reports/, summary restore follows symlinks and stops on ENOENT, --sandbox creates out/stepper-sandbox before refusing). (feature review)
