"""Layout probe violations grouped by who can fix them: the spec, or the generator's UI kit.

usage: python trial/probe_feedback.py <probes.json> [--format json|md] [--out FILE]

<probes.json>  what trial/screenshots.py --probes writes, or trial/matrix.mjs's merged file:
               {"violations": [{rule, selector, text, rect, detail, page, resource, cell, mode, viewport}, ...]}

The Phase 2 finish gate sends the "spec can fix" half back to the spec agent as it is; the "kit bug" half goes
to CI and to the people who maintain the kits (an agent can do nothing about it, and telling it to try only makes
the spec worse). The split is a table, SPEC_RULES, so a rule moves by editing one line.

Exit 0 always: this reports, the matrix decides what fails.
"""
import argparse
import json
import sys

# rule -> what the spec agent should change. Everything else is a kit bug.
SPEC_RULES = {
    "heading-uuid": (
        "The page heading of resource `{resource}` is an id. Give the resource a `title` (one to three of its "
        "field names, e.g. \"title\": \"name\") or add a text field called name or title, so every record has a "
        "human heading."
    ),
}

KIT_HINTS = {
    "page-hscroll": "the page scrolls sideways: a wide child needs min-width:0, overflow-wrap or its own scroll container",
    "offscreen": "an element is wider than the viewport and nothing clips it",
    "clipped-text": "text is cut off and has no title tooltip: add title={full text} wherever text is clamped",
    "box-overflow": "content spills out of its box: allow wrapping (overflow-wrap:anywhere) or clip with a tooltip",
    "overlap": "siblings overlap: let the row wrap (flex-wrap) or stack at narrow widths",
    "heading-lines": "the h1 takes more than 3 lines: clamp it to 3 lines and put the full text in title",
    "table-cell": "a table cell is too tall or breaks words mid-word: clamp or nowrap the first column, scroll the table",
    "target-size": "a tap target is smaller than the minimum",
    "target-unreachable": "a button cannot be clicked at this size (covered by another element or off-screen)",
    "dialog-fits": "a dialog or its buttons leave the viewport: cap its height and scroll the body",
    "nav-landmark": "the page needs exactly one main-menu <nav aria-label> and one <main>",
    "nav-link-name": "a menu link has no accessible name (a collapsed rail needs aria-label)",
    "phone-nav": "on a phone the menu must be behind a toggle (button aria-expanded)",
    "no-permanent-drawer-on-phone": "a permanent side panel takes the phone's screen: use a drawer below 768px",
}


def classify(rule):
    return "spec" if rule in SPEC_RULES else "kit"


def _example(v):
    return {k: v.get(k) for k in ("selector", "text", "detail", "page", "cell", "mode", "viewport") if v.get(k) not in (None, "")}


def build(violations):
    """{"summary": {...}, "spec_can_fix": [...], "kit_bug": [...]}; each group has a count and one example."""
    spec = {}
    kit = {}
    for v in violations:
        rule = v["rule"]
        if classify(rule) == "spec":
            key = (rule, v.get("resource") or v.get("page") or "")
            g = spec.setdefault(key, {"rule": rule, "resource": key[1], "count": 0, "pages": set(), "example": _example(v)})
            g["pages"].add(v.get("page", ""))
        else:
            g = kit.setdefault(rule, {"rule": rule, "count": 0, "cells": set(), "pages": set(), "example": _example(v),
                                      "hint": KIT_HINTS.get(rule, "")})
            g["cells"].add(" ".join(x for x in (v.get("cell"), v.get("viewport"), v.get("mode")) if x))
            g["pages"].add(v.get("page", ""))
        g["count"] += 1
    spec_out = []
    for g in sorted(spec.values(), key=lambda g: (-g["count"], g["rule"], g["resource"])):
        g["pages"] = sorted(g["pages"])
        g["fix"] = SPEC_RULES[g["rule"]].format(resource=g["resource"])
        spec_out.append(g)
    kit_out = []
    for g in sorted(kit.values(), key=lambda g: (-g["count"], g["rule"])):
        g["cells"] = sorted(g["cells"])
        g["pages"] = sorted(g["pages"])
        kit_out.append(g)
    return {
        "summary": {"violations": len(violations), "spec_can_fix": sum(g["count"] for g in spec_out),
                    "kit_bug": sum(g["count"] for g in kit_out)},
        "spec_can_fix": spec_out,
        "kit_bug": kit_out,
    }


def to_markdown(fb):
    s = fb["summary"]
    out = [f"# Layout feedback: {s['violations']} violation(s), {s['spec_can_fix']} the spec can fix, {s['kit_bug']} kit bug(s)", ""]
    out.append("## Spec can fix")
    if not fb["spec_can_fix"]:
        out.append("- nothing")
    for g in fb["spec_can_fix"]:
        ex = g["example"]
        out.append(f"- `{g['rule']}` on `{g['resource']}` ({g['count']}x; pages: {', '.join(g['pages'])}): {g['fix']}")
        if ex.get("text"):
            out.append(f"  - seen: `{ex.get('selector', '')}` \"{ex['text']}\"")
    out += ["", "## Kit bug (not for the spec agent)"]
    if not fb["kit_bug"]:
        out.append("- nothing")
    for g in fb["kit_bug"]:
        ex = g["example"]
        out.append(f"- `{g['rule']}` x{g['count']} in {len(g['cells'])} cell(s): {g['hint']}")
        out.append(f"  - e.g. {ex.get('page', '')} `{ex.get('selector', '')}`: {ex.get('detail', '')}")
    return "\n".join(out) + "\n"


def write(violations, path):
    """Writes the feedback to path: markdown for *.md, JSON otherwise."""
    fb = build(violations)
    with open(path, "w", encoding="utf-8") as f:
        f.write(to_markdown(fb) if path.endswith(".md") else json.dumps(fb, indent=2, ensure_ascii=False) + "\n")
    return fb


def main(argv):
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("probes")
    ap.add_argument("--format", choices=("json", "md"), default="json")
    ap.add_argument("--out")
    args = ap.parse_args(argv)
    with open(args.probes, encoding="utf-8") as f:
        data = json.load(f)
    fb = build(data["violations"])
    text = to_markdown(fb) if args.format == "md" else json.dumps(fb, indent=2, ensure_ascii=False) + "\n"
    if args.out:
        with open(args.out, "w", encoding="utf-8") as f:
            f.write(text)
    else:
        sys.stdout.write(text)
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
