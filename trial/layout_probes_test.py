"""Static fixtures for assets/layout-probes.js: pages that must pass and pages that must fail, rule by rule.

usage: STEPPER_PYTHON trial/layout_probes_test.py        (unittest; needs playwright and a chromium)

env: BROWSER_EXECUTABLE_PATH  the browser (default /opt/pw-browsers/chromium)

Each fixture in trial/fixtures/probes/ is loaded from file:// at desktop (1280x800) and phone (390x844, touch)
and the probes run on it. A fixture names the rules it must trigger; nothing else may be reported, so a probe
that goes quiet and a probe that turns noisy both fail here. The probes are never loosened to make a page pass.
"""
import os
import pathlib
import unittest

from playwright.sync_api import sync_playwright

ROOT = pathlib.Path(__file__).resolve().parent.parent
PROBES = (ROOT / "assets" / "layout-probes.js").read_text(encoding="utf-8")
FIXTURES = ROOT / "trial" / "fixtures" / "probes"
SIZES = {"desktop": {"width": 1280, "height": 800}, "phone": {"width": 390, "height": 844}}

# fixture -> {viewport: the rules it must trigger}. Each fixture is run with `checks` set to those rules, so it
# says what it is about and an unrelated rule cannot make it pass or fail; the same checks must stay quiet on
# good.html, which is run with every rule.
EXPECT = {
    "hscroll.html": {"desktop": {"box-overflow"}, "phone": {"page-hscroll", "offscreen", "box-overflow"}},
    "clipped.html": {"desktop": {"clipped-text"}, "phone": {"clipped-text"}},
    "spill.html": {"desktop": {"box-overflow"}, "phone": {"box-overflow"}},
    "overlap.html": {"desktop": {"overlap"}, "phone": {"overlap"}},
    "landmarks.html": {"desktop": {"nav-landmark", "heading-uuid"}, "phone": {"nav-landmark", "heading-uuid"}},
    "phone.html": {"desktop": {"target-size"}, "phone": {"phone-nav", "no-permanent-drawer-on-phone", "target-size"}},
    # The kit's own bug, as a page: an open phone drawer that is an <aside>, not a <nav>.
    "drawer-open-no-nav.html": {"phone": {"nav-landmark"}},
    "dialog.html": {"desktop": {"dialog-fits"}, "phone": {"dialog-fits"}},
    "h1.html": {"desktop": {"heading-lines", "table-cell"}, "phone": {"heading-lines", "table-cell"}},
}


def run_probes(page, **opts):
    import json
    return page.evaluate(f"() => {{ const p = {PROBES}; return p.run({json.dumps(opts)}); }}")


class LayoutProbes(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.pw = sync_playwright().start()
        cls.browser = cls.pw.chromium.launch(executable_path=os.environ.get("BROWSER_EXECUTABLE_PATH") or "/opt/pw-browsers/chromium")

    @classmethod
    def tearDownClass(cls):
        cls.browser.close()
        cls.pw.stop()

    def probe(self, name, viewport, **opts):
        phone = viewport == "phone"
        ctx = self.browser.new_context(viewport=SIZES[viewport], is_mobile=phone, has_touch=phone, device_scale_factor=1)
        try:
            page = ctx.new_page()
            page.goto((FIXTURES / name).as_uri())
            return run_probes(page, **opts)
        finally:
            ctx.close()

    def test_every_fixture_reports_exactly_its_rules(self):
        for name, per_view in EXPECT.items():
            for viewport, rules in per_view.items():
                with self.subTest(fixture=name, viewport=viewport):
                    got = {v["rule"] for v in self.probe(name, viewport, checks=sorted(rules))["violations"]}
                    self.assertEqual(got, rules, f"{name} at {viewport}")

    def test_the_good_page_passes_every_rule_on_both_viewports(self):
        for viewport in SIZES:
            with self.subTest(viewport=viewport):
                self.assertEqual(self.probe("good.html", viewport)["violations"], [])

    def test_the_landmarks_behind_an_open_modal_still_count(self):
        # The page is aria-hidden while the dialog is open; that must not read as "no <nav>".
        res = self.probe("modal-open.html", "desktop", checks=["nav-landmark", "dialog-fits"])
        self.assertEqual(res["violations"], [])

    def test_a_sticky_toolbar_over_content_is_not_an_overlap(self):
        self.assertEqual(self.probe("sticky.html", "desktop", checks=["overlap"])["violations"], [])

    def test_an_open_phone_drawer_with_a_nav_is_not_a_permanent_drawer(self):
        res = self.probe("drawer-open.html", "phone", checks=["nav-landmark", "phone-nav", "no-permanent-drawer-on-phone", "target-size"])
        self.assertEqual(res["violations"], [])

    def test_a_modal_drawer_makes_its_own_button_inert_and_that_is_still_an_open_menu(self):
        res = self.probe("drawer-open-inert.html", "phone", checks=["nav-landmark", "phone-nav", "no-permanent-drawer-on-phone"])
        self.assertEqual(res["violations"], [])

    def test_a_title_on_an_inner_span_that_wraps_the_whole_text_is_a_tooltip(self):
        self.assertEqual(self.probe("heading-inner-title.html", "desktop", checks=["clipped-text"])["violations"], [])

    def test_a_violation_names_its_element_and_rect(self):
        v = self.probe("clipped.html", "desktop")["violations"][0]
        self.assertEqual(v["selector"], '[data-testid="clipped"]')
        self.assertIn("An email address", v["text"])
        self.assertGreater(v["rect"]["width"], 0)
        self.assertIn("title", v["detail"])

    def test_checks_select_the_rules_that_run(self):
        res = self.probe("landmarks.html", "desktop", checks=["heading-uuid"])
        self.assertEqual(res["rules"], ["heading-uuid"])
        self.assertEqual({v["rule"] for v in res["violations"]}, {"heading-uuid"})

    def test_ignore_skips_a_subtree(self):
        res = self.probe("clipped.html", "desktop", ignore=['[data-testid="clipped"]'])
        self.assertEqual(res["violations"], [])

    def test_min_target_is_a_parameter(self):
        small = self.probe("good.html", "desktop", checks=["target-size"], minTarget=60)
        self.assertTrue(small["violations"])
        self.assertEqual(self.probe("good.html", "desktop", checks=["target-size"], minTarget=24)["violations"], [])

    def test_an_unknown_rule_is_an_error_not_a_pass(self):
        with self.assertRaises(Exception) as cm:
            self.probe("good.html", "desktop", checks=["no-such-rule"])
        self.assertIn("unknown layout rule", str(cm.exception))


@unittest.skipUnless(os.environ.get("STEPPER_DIR"), "set STEPPER_DIR to a stepper checkout that has assert_layout")
class SteppersCopy(unittest.TestCase):
    """assert_layout runs stepper/engine/actions/layout_probes.js; it must be this file, byte for byte."""

    def test_the_steppers_copy_is_this_file(self):
        theirs = pathlib.Path(os.environ["STEPPER_DIR"]) / "stepper" / "engine" / "actions" / "layout_probes.js"
        self.assertEqual(theirs.read_text(encoding="utf-8"), PROBES, f"copy assets/layout-probes.js to {theirs}")


if __name__ == "__main__":
    unittest.main()
