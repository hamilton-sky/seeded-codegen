# The finish gate (src/finish/screenshots.ts) runs this; trial/screenshots.py is a shim that forwards here.
"""Full-page screenshots of every page a --ui app lists in its ui-pages.json, in light and dark.

usage: STEPPER_PYTHON tools/screenshots.py <appDir> <baseUrl> <outDir>
           [--profile default|long] [--viewport desktop|phone] [--probes <out.json>] [--feedback <out.json|out.md>]
           [--cell <label>]

<appDir>   a generated --ui app (reads <appDir>/ui-pages.json)
<baseUrl>  where that app is running, e.g. http://127.0.0.1:3000
<outDir>   where the PNGs go (removed first), e.g. out/screenshots/todo

--profile  default: the ordinary sample rows. long: those rows, then ui-pages.json's longSamples (text at maxLength or
           160, a 90-character unbroken token, mixed Unicode, big numbers, 64-character email local parts); the
           detail, edit and delete pages open the long row, and the list shows both.
--viewport desktop (1280x800, the default) or phone (390x844, touch, device scale 1). On a phone it also opens the
           menu on the first list page and shoots that as <resource>-menu-open-<theme>.png.
--probes   runs assets/layout-probes.js on every page once it is ready (the delete dialog open, the menu open) and writes
           {cell, profile, viewport, pages, violations} to the file; each violation is {rule, selector, text, rect,
           detail, page, resource, cell, mode, viewport, png}. Exit 3 when there is a violation and every page was
           captured. Probes are never skipped to make a run pass.
--feedback the violations grouped "spec can fix" / "kit bug" (trial/probe_feedback.py); *.md is markdown, else JSON.
--cell     a label ("<kit>/<theme>") copied into every violation, for trial/matrix.mjs's merged report.

env: BROWSER_EXECUTABLE_PATH  the browser (default /opt/pw-browsers/chromium)
     SCREENSHOT_ROLES         for an app with sign-in: its roles, comma separated, the broadest last (optional)
     SCREENSHOT_SIGNIN        1 for an app with real sign-in (auth.providers) started with AUTH_TEST_SIGNIN=1: the user
                              "screenshots" is signed in through POST /api/auth/test/sign-in (a session cookie) instead
                              of the x-user headers, for the samples and for every page

Creates the sample rows over HTTP first (parents first, each ref filled with its parent's new id), then saves
<outDir>/<resource-path>-<page>-<theme>.png for each page and each theme (light, dark; set through
localStorage "panel-frame-theme" before the page loads). new-invalid is the new form after submitting it
empty; delete is the detail page with the confirm dialog open. Prints one line per PNG and
"<N> screenshots" last. With SCREENSHOT_ROLES set, a sample the app refuses
(401 or 403), or a move of its parent the app refuses, is sent again as the user "screenshots" (x-user-id), with no role and then each role (x-user-role),
and the pages are loaded signed in as that user with the last role (localStorage "codegen-user-id" and
"codegen-user-role", which the generated UI reads). Exit 0 when every page was captured, 1 naming each page that was not, 2 on bad input.
"""

import argparse
import base64
import json
import os
import shutil
import sys
import urllib.error
import urllib.request
import uuid

REPO = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.join(REPO, "trial"))   # probe_feedback.py stays where its tests and the matrix expect it
import probe_feedback  # noqa: E402
from playwright.sync_api import TimeoutError as PlaywrightTimeout  # noqa: E402

PROBES_JS = os.path.join(REPO, "assets", "layout-probes.js")
VIEWPORTS = {"desktop": {"width": 1280, "height": 800}, "phone": {"width": 390, "height": 844}}
# Entrance animations move boxes while a probe measures them; none of this changes layout.
SETTLE_CSS = "*,*::before,*::after{animation-duration:0s!important;animation-delay:0s!important;transition-duration:0s!important;transition-delay:0s!important}"

THEMES = ("light", "dark")
PAGES = ("list", "new", "new-invalid", "detail", "edit", "delete", "home", "board", "sheet", "tab", "sign-in")
TIMEOUT_MS = 15_000


def fail_input(message):
    print(message, file=sys.stderr)
    sys.exit(2)


def read_pages(app_dir, profile="default"):
    path = os.path.join(app_dir, "ui-pages.json")
    try:
        with open(path, encoding="utf-8") as f:
            data = json.load(f)
    except (OSError, ValueError) as e:
        fail_input(f"{path}: cannot read it as JSON ({e})")
    pages = data.get("pages") if isinstance(data, dict) else None
    samples = data.get("samples") if isinstance(data, dict) else None
    if not isinstance(pages, list) or not isinstance(samples, list):
        fail_input(f'{path}: expected {{"pages": [...], "samples": [...]}}')
    for p in pages:
        if not (isinstance(p, dict) and isinstance(p.get("resource"), str) and p.get("page") in PAGES
                and isinstance(p.get("url"), str) and p["url"].startswith("/")):
            fail_input(f"{path}: not a page entry: {json.dumps(p)}")
    for s in samples:
        if not (isinstance(s, dict) and isinstance(s.get("resource"), str) and isinstance(s.get("body"), dict)
                and isinstance(s.get("refs", {}), dict) and isinstance(s.get("moves", []), list)):
            fail_input(f"{path}: not a sample entry: {json.dumps(s)}")
    long_samples = data.get("longSamples")
    if profile == "long":
        if not isinstance(long_samples, list) or not long_samples:
            fail_input(f"{path}: --profile long needs a longSamples list; regenerate the app with a generator that writes one")
        for s in long_samples:
            if not (isinstance(s, dict) and isinstance(s.get("resource"), str) and isinstance(s.get("body"), dict)
                    and isinstance(s.get("refs", {}), dict) and isinstance(s.get("moves", []), list)):
                fail_input(f"{path}: not a longSamples entry: {json.dumps(s)}")
        samples = samples + long_samples
    return pages, samples


SHOT_USER = "screenshots"


def read_roles():
    """SCREENSHOT_ROLES as a list; [] when unset (an app with no sign-in)."""
    return [r.strip() for r in os.environ.get("SCREENSHOT_ROLES", "").split(",") if r.strip()]


def post_json(url, body, headers):
    req = urllib.request.Request(
        url, data=json.dumps(body).encode("utf-8"), method="POST", headers={"content-type": "application/json", **headers},
    )
    with urllib.request.urlopen(req, timeout=15) as res:
        return json.loads(res.read().decode("utf-8"))


def sign_in_headers(base_url, role):
    """The Cookie header of SHOT_USER signed in through the app's test sign-in (AUTH_TEST_SIGNIN=1) with `role` (none when empty)."""
    req = urllib.request.Request(
        f"{base_url}/api/auth/test/sign-in", data=json.dumps({"id": SHOT_USER, "role": role}).encode("utf-8"), method="POST",
        headers={"content-type": "application/json"},
    )
    with urllib.request.urlopen(req, timeout=15) as res:
        return {"cookie": "; ".join(c.split(";")[0] for c in res.headers.get_all("Set-Cookie") or [])}


def post_as(url, body, users):
    """POSTs body as each user in turn until one is not refused (401 or 403); the last refusal is raised.
    A user may be a function giving the headers, called as the request is made (a sign-in, which sets the role then)."""
    for n, headers in enumerate(users):
        try:
            return post_json(url, body, headers() if callable(headers) else headers)
        except urllib.error.HTTPError as e:
            if e.code in (401, 403) and n + 1 < len(users):
                continue
            raise


def upload_file(url, file, users):
    """POSTs a sample file (ui-pages.json "files": name, type, base64) as multipart form data, as each user in turn until one is not refused."""
    boundary = "----samples" + uuid.uuid4().hex
    head = f'--{boundary}\r\nContent-Disposition: form-data; name="file"; filename="{file["name"]}"\r\nContent-Type: {file["type"]}\r\n\r\n'
    payload = head.encode("utf-8") + base64.b64decode(file["base64"]) + f"\r\n--{boundary}--\r\n".encode("utf-8")
    for n, headers in enumerate(users):
        extra = headers() if callable(headers) else headers
        req = urllib.request.Request(url, data=payload, method="POST", headers={"content-type": f"multipart/form-data; boundary={boundary}", **extra})
        try:
            with urllib.request.urlopen(req, timeout=15) as res:
                return json.loads(res.read().decode("utf-8"))
        except urllib.error.HTTPError as e:
            if e.code in (401, 403) and n + 1 < len(users):
                continue
            raise
    raise RuntimeError("no user was let upload")


def create_samples(base_url, samples, roles=(), sign_in=False):
    """POSTs each sample in order; returns {resource path: the id of its last row}. Raises RuntimeError saying which failed.

    With roles, a 401 or 403 (on a sample or a move) is retried as SHOT_USER with no role, then with each role in turn."""
    users = [{}] + ([{"x-user-id": SHOT_USER}] + [{"x-user-id": SHOT_USER, "x-user-role": r} for r in roles] if roles else [])
    if sign_in:
        # An app with real sign-in: the same users, as sessions made by its test sign-in.
        users = [{}, lambda: sign_in_headers(base_url, "")] + [(lambda r=r: sign_in_headers(base_url, r)) for r in roles]
    ids = {}
    for s in samples:
        # A parent moved into the state a child's whileParent allows (ui-pages.json "moves"), before the child.
        for move in s.get("moves", []):
            parent, transition = move.get("resource"), move.get("transition")
            if parent not in ids:
                raise RuntimeError(f"sample {s['resource']}: its move {transition} is on {parent}, which has no sample before it")
            try:
                post_as(f"{base_url}/{parent}/{ids[parent]}/{transition}", {}, users)
            except urllib.error.HTTPError as e:
                raise RuntimeError(f"POST /{parent}/<id>/{transition} answered {e.code}: {e.read().decode('utf-8', 'replace')[:300]}") from e
            except (urllib.error.URLError, ValueError, OSError) as e:
                raise RuntimeError(f"POST /{parent}/<id>/{transition} failed: {e}") from e
        body = dict(s["body"])
        # A file or image field (ui-pages.json "files"): the file is uploaded first and the row names its id.
        for field, file in s.get("files", {}).items():
            try:
                body[field] = upload_file(f"{base_url}/files", file, users)["id"]
            except urllib.error.HTTPError as e:
                raise RuntimeError(f"POST /files for {s['resource']}.{field} answered {e.code}: {e.read().decode('utf-8', 'replace')[:300]}") from e
            except (urllib.error.URLError, ValueError, OSError, KeyError) as e:
                raise RuntimeError(f"POST /files for {s['resource']}.{field} failed: {e}") from e
        for field, parent in s.get("refs", {}).items():
            if parent not in ids:
                raise RuntimeError(f"sample {s['resource']}: its ref {field} names {parent}, which has no sample before it")
            body[field] = ids[parent]
        try:
            row = post_as(f"{base_url}/{s['resource']}", body, users)
        except urllib.error.HTTPError as e:
            raise RuntimeError(f"POST /{s['resource']} answered {e.code}: {e.read().decode('utf-8', 'replace')[:300]}") from e
        except (urllib.error.URLError, ValueError, OSError) as e:
            raise RuntimeError(f"POST /{s['resource']} failed: {e}") from e
        if not isinstance(row, dict) or "id" not in row:
            raise RuntimeError(f"POST /{s['resource']} answered without an id: {json.dumps(row)[:300]}")
        # A later row of the same resource wins: with --profile long that is the long row, which the detail, edit
        # and delete pages open (the ordinary row still shows in the list).
        ids[s["resource"]] = row["id"]
    return ids


def run_probes(page):
    """The layout probes on the page as it is now: [violation]; raises if they cannot run."""
    with open(PROBES_JS, encoding="utf-8") as f:
        source = f.read()
    return page.evaluate(f"() => {{ const probes = {source}; return probes.run({{}}); }}")["violations"]


def click_or_note(page, locator, what, notes, testid):
    """Clicks like a person would. When that cannot be done (covered, off-screen, never stable) it clicks with force so the
    page can still be probed and shot, and records a target-unreachable violation: a button nobody can press is the
    kit's bug, not something to hide by skipping the page."""
    try:
        locator.click(timeout=5_000)
    except PlaywrightTimeout as e:
        reason = " ".join(str(e).split("Call log:")[-1].split()[-30:])
        locator.click(timeout=TIMEOUT_MS, force=True)
        notes.append({"rule": "target-unreachable", "selector": f'[data-testid="{testid}"]', "text": what,
                      "rect": {"x": 0, "y": 0, "width": 0, "height": 0},
                      "detail": f"{what} cannot be clicked like a person would (covered, off-screen or never stable): {reason}"})


def ready(page, base_url, entry, ids, notes):
    """Loads one page and brings it to the state its name says. Appends to `notes` what a person could not do."""
    p = entry["resource"]
    url = entry["url"]
    if ":id" in url:
        if p not in ids:
            raise RuntimeError(f"no sample row of {p} to fill :id with")
        url = url.replace(":id", str(ids[p]))
    page.goto(base_url + url, wait_until="load")
    page.add_style_tag(content=SETTLE_CSS)
    kind = entry["page"]
    if kind == "list":
        page.locator(f'[data-testid="{p}-table"], [data-testid="{p}-empty"], [data-testid="{p}-board"]').first.wait_for(state="visible", timeout=TIMEOUT_MS)
    elif kind in ("new", "edit"):
        page.get_by_test_id(f"{p}-submit").wait_for(state="visible", timeout=TIMEOUT_MS)
    elif kind == "new-invalid":
        click_or_note(page, page.get_by_test_id(f"{p}-submit"), f"the {p} form's submit button", notes, f"{p}-submit")
        page.locator(f'[aria-invalid="true"], [data-testid="{p}-form-error"]').first.wait_for(state="visible", timeout=TIMEOUT_MS)
    elif kind == "sign-in":
        page.locator('[data-testid="sign-in-email"], [data-testid="sign-in-google"], [data-testid="sign-in-as-user"]').first.wait_for(state="visible", timeout=TIMEOUT_MS)
    elif kind == "detail":
        page.get_by_test_id(f"{p}-detail").wait_for(state="visible", timeout=TIMEOUT_MS)
    elif kind == "home":
        page.get_by_test_id("home-counts").wait_for(state="visible", timeout=TIMEOUT_MS)
        page.locator('[data-testid^="home-latest-"]').first.wait_for(state="visible", timeout=TIMEOUT_MS)
    elif kind == "board":
        page.get_by_test_id(f"{p}-board").wait_for(state="visible", timeout=TIMEOUT_MS)
    elif kind == "sheet":
        page.get_by_test_id(f"{p}-sheet").wait_for(state="visible", timeout=TIMEOUT_MS)
        page.get_by_test_id(f"{p}-detail").wait_for(state="visible", timeout=TIMEOUT_MS)
    elif kind == "tab":
        page.locator('[role="tab"][aria-selected="true"]').first.wait_for(state="visible", timeout=TIMEOUT_MS)
    elif kind == "delete":
        click_or_note(page, page.get_by_test_id(f"{p}-delete"), f"the {p} Delete button", notes, f"{p}-delete")
        page.get_by_test_id(f"{p}-confirm-delete").wait_for(state="visible", timeout=TIMEOUT_MS)


def open_menu(page):
    """Opens the phone menu: the first visible button with aria-expanded="false". False when the page has none."""
    toggle = page.locator('button[aria-expanded="false"], [role="button"][aria-expanded="false"]').locator("visible=true").first
    if toggle.count() == 0:
        return False
    handle = toggle.element_handle(timeout=TIMEOUT_MS)
    toggle.click(timeout=TIMEOUT_MS)
    # The button just clicked must report expanded: another aria-expanded="true" element earlier in the document (the
    # shell's collapse toggle, hidden on a phone) is not the menu, and wait_for_selector would wait on that one.
    page.wait_for_function("el => el.getAttribute('aria-expanded') === 'true'", arg=handle, timeout=TIMEOUT_MS)
    page.wait_for_timeout(100)
    return True


def capture(page, base_url, entry, theme, ids, png, probes=None):
    """Loads one page in one theme, brings it to the state its name says, probes it and saves a full-page PNG.

    Returns the probes' violations ([] when probes is None)."""
    notes = []
    ready(page, base_url, entry, ids, notes)
    page.wait_for_function("t => document.documentElement.dataset.theme === t", arg=theme, timeout=TIMEOUT_MS)
    found = (run_probes(page) + notes) if probes else []
    page.screenshot(path=png, full_page=True, animations="disabled")
    return found


def capture_menu(page, base_url, entry, theme, ids, png, probes=None):
    """The first list page with the phone menu open: probed (nav-landmark, link names, tap targets in the drawer) and shot."""
    ready(page, base_url, entry, ids, [])
    page.wait_for_function("t => document.documentElement.dataset.theme === t", arg=theme, timeout=TIMEOUT_MS)
    if not open_menu(page):
        found = [{"rule": "phone-nav", "selector": "body", "text": "", "rect": {"x": 0, "y": 0, "width": 0, "height": 0},
                  "detail": "no visible button with aria-expanded opens a menu on a phone"}] if probes else []
    else:
        found = run_probes(page) if probes else []
    page.screenshot(path=png, full_page=True, animations="disabled")
    return found


def parse_args(argv):
    ap = argparse.ArgumentParser(prog="tools/screenshots.py", add_help=True)
    ap.add_argument("app_dir")
    ap.add_argument("base_url")
    ap.add_argument("out_dir")
    ap.add_argument("--profile", choices=("default", "long"), default="default")
    ap.add_argument("--viewport", choices=tuple(VIEWPORTS), default="desktop")
    ap.add_argument("--probes", metavar="OUT.json")
    ap.add_argument("--feedback", metavar="OUT.json|OUT.md")
    ap.add_argument("--cell", default="")
    try:
        return ap.parse_args(argv)
    except SystemExit as e:
        sys.exit(2 if e.code not in (0, None) else 0)


def main(argv):
    args = parse_args(argv)
    app_dir, out_dir = args.app_dir, args.out_dir
    base_url = args.base_url.rstrip("/")
    if not base_url.startswith(("http://", "https://")):
        fail_input(f"{base_url}: the base URL must start with http:// or https://")
    if args.feedback and not args.probes:
        fail_input("--feedback groups the probes' violations, so it needs --probes")
    pages, samples = read_pages(app_dir, args.profile)
    if not pages:
        fail_input(f"{app_dir}/ui-pages.json lists no page")

    if os.path.lexists(out_dir) and not os.path.isdir(out_dir):
        fail_input(f"{out_dir} exists and is not a folder")
    if os.path.isdir(out_dir):
        shutil.rmtree(out_dir)
    os.makedirs(out_dir)

    roles = read_roles()
    try:
        ids = create_samples(base_url, samples, roles, sign_in=os.environ.get("SCREENSHOT_SIGNIN") == "1")
    except RuntimeError as e:
        print(f"could not create the sample rows: {e}", file=sys.stderr)
        print(f"not captured: every page ({len(pages) * len(THEMES)})", file=sys.stderr)
        return 1

    from playwright.sync_api import Error as PlaywrightError
    from playwright.sync_api import sync_playwright

    phone = args.viewport == "phone"
    browser_path = os.environ.get("BROWSER_EXECUTABLE_PATH") or "/opt/pw-browsers/chromium"
    missed = []
    violations = []
    page_log = []
    taken = 0
    first_list = next((p for p in pages if p["page"] == "list"), None)
    with sync_playwright() as pw:
        browser = pw.chromium.launch(executable_path=browser_path)
        try:
            for theme in THEMES:
                todo = [(p, p["page"], capture) for p in pages]
                if phone and first_list:
                    todo.append((first_list, "menu-open", capture_menu))
                for entry, kind, fn in todo:
                    name = f"{entry['resource']}-{kind}-{theme}"
                    png = os.path.join(out_dir, f"{name}.png")
                    # A fresh context per shot: the theme is in localStorage before the page's own script runs.
                    context = browser.new_context(
                        viewport=VIEWPORTS[args.viewport], is_mobile=phone, has_touch=phone, device_scale_factor=1,
                    )
                    context.add_init_script(f"localStorage.setItem('panel-frame-theme', {json.dumps(theme)})")
                    if os.environ.get("SCREENSHOT_SIGNIN") == "1" and kind != "sign-in":
                        # Real sign-in: the context holds the session cookie of SHOT_USER with the last role.
                        signed = context.request.post(base_url + "/api/auth/test/sign-in", data={"id": SHOT_USER, "role": roles[-1] if roles else ""})
                        if not signed.ok:
                            raise RuntimeError(f"test sign-in answered {signed.status}: is AUTH_TEST_SIGNIN=1 set on the app?")
                    elif roles:
                        context.add_init_script(
                            f"localStorage.setItem('codegen-user-id', {json.dumps(SHOT_USER)});"
                            f"localStorage.setItem('codegen-user-role', {json.dumps(roles[-1])})"
                        )
                    try:
                        found = fn(context.new_page(), base_url, entry, theme, ids, png, probes=bool(args.probes))
                        taken += 1
                        print(f"{name}.png" + (f"  ({len(found)} probe violation(s))" if found else ""))
                        for v in found:
                            violations.append({**v, "page": f"{entry['resource']}-{kind}", "resource": entry["resource"],
                                               "cell": args.cell, "mode": theme, "viewport": args.viewport, "png": f"{name}.png"})
                        page_log.append({"page": f"{entry['resource']}-{kind}", "mode": theme, "violations": len(found)})
                    except (PlaywrightError, RuntimeError) as e:
                        missed.append(f"{name}: {str(e).splitlines()[0] if str(e) else type(e).__name__}")
                    finally:
                        context.close()
        finally:
            browser.close()

    print(f"{taken} screenshots")
    if args.probes:
        with open(args.probes, "w", encoding="utf-8") as f:
            json.dump({"cell": args.cell, "profile": args.profile, "viewport": args.viewport, "pages": page_log,
                       "violations": violations}, f, indent=2, ensure_ascii=False)
            f.write("\n")
        by_rule = {}
        for v in violations:
            by_rule[v["rule"]] = by_rule.get(v["rule"], 0) + 1
        print(f"{len(violations)} probe violation(s)" + (": " + ", ".join(f"{r} x{n}" for r, n in sorted(by_rule.items())) if by_rule else ""))
        if args.feedback:
            probe_feedback.write(violations, args.feedback)
    if missed:
        print(f"not captured ({len(missed)}):", file=sys.stderr)
        for m in missed:
            print(f"  {m}", file=sys.stderr)
        return 1
    return 3 if violations else 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
