"""trial/probe_feedback.py: who gets which violation. usage: python trial/probe_feedback_test.py"""
import os
import sys
import unittest

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import probe_feedback as pf  # noqa: E402


def v(rule, **kw):
    return {"rule": rule, "selector": "#x", "text": "t", "detail": "d", "page": "tasks-detail", "resource": "tasks",
            "cell": "mui/default", "mode": "light", "viewport": "phone", **kw}


class Feedback(unittest.TestCase):
    def test_an_id_heading_is_the_specs_and_everything_else_the_kits(self):
        fb = pf.build([v("heading-uuid"), v("clipped-text"), v("page-hscroll"), v("heading-lines")])
        self.assertEqual([g["rule"] for g in fb["spec_can_fix"]], ["heading-uuid"])
        self.assertEqual(sorted(g["rule"] for g in fb["kit_bug"]), ["clipped-text", "heading-lines", "page-hscroll"])
        self.assertEqual(fb["summary"], {"violations": 4, "spec_can_fix": 1, "kit_bug": 3})

    def test_groups_count_and_name_their_cells(self):
        fb = pf.build([v("clipped-text", cell="mui/default"), v("clipped-text", cell="shadcn/default"), v("clipped-text", cell="mui/default")])
        g = fb["kit_bug"][0]
        self.assertEqual(g["count"], 3)
        self.assertEqual(len(g["cells"]), 2)

    def test_the_spec_fix_names_the_resource(self):
        fb = pf.build([v("heading-uuid", resource="projects")])
        self.assertIn("`projects`", fb["spec_can_fix"][0]["fix"])
        self.assertIn("title", fb["spec_can_fix"][0]["fix"])

    def test_markdown_has_both_sections_even_when_empty(self):
        md = pf.to_markdown(pf.build([]))
        self.assertIn("## Spec can fix\n- nothing", md)
        self.assertIn("## Kit bug (not for the spec agent)\n- nothing", md)
        self.assertIn("0 violation(s)", md)

    def test_an_unknown_rule_is_a_kit_bug_not_a_crash(self):
        self.assertEqual(pf.build([v("new-rule")])["summary"]["kit_bug"], 1)


if __name__ == "__main__":
    unittest.main()
