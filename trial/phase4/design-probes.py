"""The automated half of the design score: tools/screenshots.py, with two extra measurements on every page it probes.

usage: STEPPER_PYTHON trial/phase4/design-probes.py <referenceDir> <baseUrl> <outDir> --axe <axe.min.js> [screenshots.py's flags]

Runs tools/screenshots.py unchanged (the same pages, the same sample rows, the same layout probes), and wraps its
`run_probes(page)` so that each probed page also reports, as extra entries in the violations list:

  rule "axe:<id>"               one axe-core violation of impact serious or critical (detail: its help text)
  rule "metric:row-height"      on a list page, the median height in px of the rows of its table (detail: the number)
  rule "metric:title-uuid"      on a list page, a row whose link text is a UUID (the record has no human identity)
  rule "metric:no-title"        on a list page, a table none of whose cells holds a word of three letters

`metric:` entries are measurements, not violations; trial/phase4/design-score.mjs reads them from the probes file.
The generator and tools/screenshots.py are not changed.
"""
import importlib.util
import os
import sys

REPO = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
spec = importlib.util.spec_from_file_location("screenshots_tool", os.path.join(REPO, "tools", "screenshots.py"))
tool = importlib.util.module_from_spec(spec)
sys.modules["screenshots_tool"] = tool
spec.loader.exec_module(tool)

argv = sys.argv[1:]
axe_path = None
if "--axe" in argv:
    i = argv.index("--axe")
    axe_path = argv[i + 1]
    del argv[i:i + 2]
with open(axe_path, encoding="utf-8") as f:
    AXE = f.read()

MEASURE = r"""() => {
  const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  const table = document.querySelector('[data-testid$="-table"] table, table[data-testid$="-table"]');
  if (!table || !document.querySelector('[data-testid$="-table"]')) return null;
  const rows = [...table.querySelectorAll('tbody tr')].filter((r) => r.getBoundingClientRect().height > 0);
  if (!rows.length) return null;
  const hs = rows.map((r) => r.getBoundingClientRect().height).sort((a, b) => a - b);
  const uuidLinks = rows.filter((r) => { const a = r.querySelector('a'); return a && UUID.test(a.textContent.trim()); }).length;
  const hasWords = rows.some((r) => [...r.querySelectorAll('td')].some((c) => /[A-Za-zÀ-ɏ]{3,}/.test(c.textContent) && !UUID.test(c.textContent.trim())));
  return { rowHeight: hs[Math.floor(hs.length / 2)], rows: rows.length, uuidLinks, hasWords, path: location.pathname };
}"""

original = tool.run_probes


def run_probes(page):
    found = list(original(page))
    try:
        if page.evaluate("() => typeof window.axe") != "object":
            page.add_script_tag(content=AXE)
        res = page.evaluate("async () => (await window.axe.run(document, {resultTypes: ['violations']})).violations"
                            ".filter((v) => v.impact === 'serious' || v.impact === 'critical')"
                            ".map((v) => ({id: v.id, impact: v.impact, help: v.help, nodes: v.nodes.length}))")
        for v in res:
            found.append({"rule": "axe:" + v["id"], "selector": "", "text": "", "rect": {"x": 0, "y": 0, "width": 0, "height": 0},
                          "detail": f'{v["impact"]}: {v["help"]} ({v["nodes"]} elements)'})
    except Exception as e:  # axe could not run on this page: say so, never pass silently
        found.append({"rule": "axe-error", "selector": "", "text": "", "rect": {"x": 0, "y": 0, "width": 0, "height": 0}, "detail": str(e)[:200]})
    try:
        m = page.evaluate(MEASURE)
    except Exception:
        m = None
    if m:
        zero = {"x": 0, "y": 0, "width": 0, "height": 0}
        found.append({"rule": "metric:row-height", "selector": "", "text": m["path"], "rect": zero, "detail": str(m["rowHeight"])})
        if m["uuidLinks"]:
            found.append({"rule": "metric:title-uuid", "selector": "", "text": m["path"], "rect": zero, "detail": f'{m["uuidLinks"]} of {m["rows"]} rows link on a UUID'})
        if not m["hasWords"]:
            found.append({"rule": "metric:no-title", "selector": "", "text": m["path"], "rect": zero, "detail": "no cell holds a word"})
    return found


tool.run_probes = run_probes
sys.exit(tool.main(argv))
