"""Runs one browser check for the escape-hatches acceptance tests. Not a test file itself.

Reads {"base": "<app base URL>", "code": "<python>"} as JSON on stdin, opens a headless Chromium page
(playwright from the stepper venv, BROWSER_EXECUTABLE_PATH or /opt/pw-browsers/chromium) and runs the code
with these names in scope:

  page, expect          playwright's page and expect (sync API)
  base                  the app's base URL, e.g. http://127.0.0.1:3000
  go(path)              page.goto(base + path)
  tid(x)                page.get_by_test_id(x)
  api(method, path, body=None) -> (status, parsed JSON or text)   a direct HTTP call to the app
  api_requests          every fetch/xhr request the page sent: [{"method", "url", "body"}]
  re, json              the modules
  data                  a dict the code may fill; it is returned to the test
  fail(msg)             records a failed expectation (the code keeps running)

Prints one JSON line: {"fails": [...], "error": "<exception or null>", "data": {...}}.
"""

import json
import os
import re
import sys
import traceback
import urllib.error
import urllib.request

from playwright.sync_api import expect, sync_playwright

job = json.loads(sys.stdin.read())
base = job["base"].rstrip("/")
fails = []
data = {}
api_requests = []


def fail(msg):
    fails.append(str(msg))


def api(method, path, body=None):
    req = urllib.request.Request(base + path, method=method)
    payload = None
    if body is not None:
        payload = json.dumps(body).encode()
        req.add_header("content-type", "application/json")
    try:
        with urllib.request.urlopen(req, payload, timeout=20) as r:
            status, text = r.status, r.read().decode()
    except urllib.error.HTTPError as e:
        status, text = e.code, e.read().decode()
    try:
        return status, json.loads(text) if text else None
    except ValueError:
        return status, text


error = None
with sync_playwright() as p:
    browser = p.chromium.launch(
        executable_path=os.environ.get("BROWSER_EXECUTABLE_PATH", "/opt/pw-browsers/chromium"),
        headless=True,
    )
    try:
        context = browser.new_context()
        page = context.new_page()
        page.set_default_timeout(10000)
        expect.set_options(timeout=10000)

        def _on_request(req):
            if req.resource_type in ("fetch", "xhr"):
                api_requests.append({"method": req.method, "url": req.url, "body": req.post_data})

        page.on("request", _on_request)

        def go(path):
            page.goto(base + path)

        def tid(x):
            return page.get_by_test_id(x)

        scope = {
            "page": page, "expect": expect, "base": base, "go": go, "tid": tid, "api": api,
            "api_requests": api_requests, "data": data, "fail": fail, "json": json, "re": re,
        }
        exec(compile(job["code"], "<acceptance check>", "exec"), scope)
    except Exception as e:  # noqa: BLE001 - every failure is reported to the test
        error = f"{type(e).__name__}: {e}\n{traceback.format_exc(limit=3)}"
    finally:
        browser.close()

print(json.dumps({"fails": fails, "error": error, "data": data}, default=str))
