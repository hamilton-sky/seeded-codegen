"""Full-page screenshots of every page a --ui app lists in its ui-pages.json, in light and dark.

usage: STEPPER_PYTHON trial/screenshots.py <appDir> <baseUrl> <outDir>

<appDir>   a generated --ui app (reads <appDir>/ui-pages.json)
<baseUrl>  where that app is running, e.g. http://127.0.0.1:3000
<outDir>   where the PNGs go (removed first), e.g. out/screenshots/todo

env: BROWSER_EXECUTABLE_PATH  the browser (default /opt/pw-browsers/chromium)
     SCREENSHOT_ROLES         for an app with sign-in: its roles, comma separated, the broadest last (optional)

Creates the sample rows over HTTP first (parents first, each ref filled with its parent's new id), then saves
<outDir>/<resource-path>-<page>-<theme>.png for each page and each theme (light, dark; set through
localStorage "panel-frame-theme" before the page loads). new-invalid is the new form after submitting it
empty; delete is the detail page with the confirm dialog open. Prints one line per PNG and
"<N> screenshots" last. With SCREENSHOT_ROLES set, a sample the app refuses
(401 or 403), or a move of its parent the app refuses, is sent again as the user "screenshots" (x-user-id), with no role and then each role (x-user-role),
and the pages are loaded signed in as that user with the last role (localStorage "codegen-user-id" and
"codegen-user-role", which the generated UI reads). Exit 0 when every page was captured, 1 naming each page that was not, 2 on bad input.
"""

import json
import os
import shutil
import sys
import urllib.error
import urllib.request

THEMES = ("light", "dark")
PAGES = ("list", "new", "new-invalid", "detail", "edit", "delete")
TIMEOUT_MS = 15_000


def fail_input(message):
    print(message, file=sys.stderr)
    sys.exit(2)


def read_pages(app_dir):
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


def post_as(url, body, users):
    """POSTs body as each user in turn until one is not refused (401 or 403); the last refusal is raised."""
    for n, headers in enumerate(users):
        try:
            return post_json(url, body, headers)
        except urllib.error.HTTPError as e:
            if e.code in (401, 403) and n + 1 < len(users):
                continue
            raise


def create_samples(base_url, samples, roles=()):
    """POSTs each sample in order; returns {resource path: new id}. Raises RuntimeError saying which failed.

    With roles, a 401 or 403 (on a sample or a move) is retried as SHOT_USER with no role, then with each role in turn."""
    users = [{}] + ([{"x-user-id": SHOT_USER}] + [{"x-user-id": SHOT_USER, "x-user-role": r} for r in roles] if roles else [])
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
        ids.setdefault(s["resource"], row["id"])
    return ids


def capture(page, base_url, entry, theme, ids, png):
    """Loads one page in one theme, brings it to the state its name says, and saves a full-page PNG."""
    p = entry["resource"]
    url = entry["url"]
    if ":id" in url:
        if p not in ids:
            raise RuntimeError(f"no sample row of {p} to fill :id with")
        url = url.replace(":id", str(ids[p]))
    page.goto(base_url + url, wait_until="load")
    page.wait_for_function(
        "t => document.documentElement.dataset.theme === t", arg=theme, timeout=TIMEOUT_MS,
    )
    kind = entry["page"]
    if kind == "list":
        page.locator(f'[data-testid="{p}-table"], [data-testid="{p}-empty"]').first.wait_for(state="visible", timeout=TIMEOUT_MS)
    elif kind in ("new", "edit"):
        page.get_by_test_id(f"{p}-submit").wait_for(state="visible", timeout=TIMEOUT_MS)
    elif kind == "new-invalid":
        page.get_by_test_id(f"{p}-submit").click(timeout=TIMEOUT_MS)
        page.locator(f'[aria-invalid="true"], [data-testid="{p}-form-error"]').first.wait_for(state="visible", timeout=TIMEOUT_MS)
    elif kind == "detail":
        page.get_by_test_id(f"{p}-detail").wait_for(state="visible", timeout=TIMEOUT_MS)
    elif kind == "delete":
        page.get_by_test_id(f"{p}-delete").click(timeout=TIMEOUT_MS)
        page.get_by_test_id(f"{p}-confirm-delete").wait_for(state="visible", timeout=TIMEOUT_MS)
    page.screenshot(path=png, full_page=True, animations="disabled")


def main(argv):
    if len(argv) != 3:
        fail_input("usage: trial/screenshots.py <appDir> <baseUrl> <outDir>")
    app_dir, base_url, out_dir = argv
    base_url = base_url.rstrip("/")
    if not base_url.startswith(("http://", "https://")):
        fail_input(f"{base_url}: the base URL must start with http:// or https://")
    pages, samples = read_pages(app_dir)
    if not pages:
        fail_input(f"{app_dir}/ui-pages.json lists no page")

    if os.path.lexists(out_dir) and not os.path.isdir(out_dir):
        fail_input(f"{out_dir} exists and is not a folder")
    if os.path.isdir(out_dir):
        shutil.rmtree(out_dir)
    os.makedirs(out_dir)

    roles = read_roles()
    try:
        ids = create_samples(base_url, samples, roles)
    except RuntimeError as e:
        print(f"could not create the sample rows: {e}", file=sys.stderr)
        print(f"not captured: every page ({len(pages) * len(THEMES)})", file=sys.stderr)
        return 1

    from playwright.sync_api import Error as PlaywrightError
    from playwright.sync_api import sync_playwright

    browser_path = os.environ.get("BROWSER_EXECUTABLE_PATH") or "/opt/pw-browsers/chromium"
    missed = []
    taken = 0
    with sync_playwright() as pw:
        browser = pw.chromium.launch(executable_path=browser_path)
        try:
            for theme in THEMES:
                for entry in pages:
                    name = f"{entry['resource']}-{entry['page']}-{theme}"
                    png = os.path.join(out_dir, f"{name}.png")
                    # A fresh context per shot: the theme is in localStorage before the page's own script runs.
                    context = browser.new_context(viewport={"width": 1280, "height": 800})
                    context.add_init_script(f"localStorage.setItem('panel-frame-theme', {json.dumps(theme)})")
                    if roles:
                        context.add_init_script(
                            f"localStorage.setItem('codegen-user-id', {json.dumps(SHOT_USER)});"
                            f"localStorage.setItem('codegen-user-role', {json.dumps(roles[-1])})"
                        )
                    try:
                        capture(context.new_page(), base_url, entry, theme, ids, png)
                        taken += 1
                        print(f"{name}.png")
                    except (PlaywrightError, RuntimeError) as e:
                        missed.append(f"{name}: {str(e).splitlines()[0] if str(e) else type(e).__name__}")
                    finally:
                        context.close()
        finally:
            browser.close()

    print(f"{taken} screenshots")
    if missed:
        print(f"not captured ({len(missed)}):", file=sys.stderr)
        for m in missed:
            print(f"  {m}", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
