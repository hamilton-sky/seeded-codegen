import { test } from "node:test";
import { strict as assert } from "node:assert";
import * as kits from "../web/kits";
import { THEMES } from "../web/themes";
import * as themes from "../web/themes";
import { DEFAULT_UI, KIT_IDS, MOTION_LEVELS, resolveLayout, THEME_IDS, uiOptionErrors, uiOptions } from "./ui-options";

test("THEME_IDS are THEMES' ids, in THEMES' order", () => {
  assert.deepEqual([...THEME_IDS], THEMES.map((t) => t.id));
  assert.deepEqual([...THEME_IDS], ["default", "dark-compact", "ocean", "paper", "terminal"]);
  assert.equal(themes.THEME_IDS, THEME_IDS, "themes.ts takes its ids from the spec side");
});

test("kits.ts re-exports the spec side's UI options, the same values", () => {
  assert.equal(kits.KIT_IDS, KIT_IDS);
  assert.equal(kits.MOTION_LEVELS, MOTION_LEVELS);
  assert.equal(kits.THEME_IDS, THEME_IDS);
  assert.equal(kits.DEFAULT_UI, DEFAULT_UI);
  assert.equal(kits.uiOptions, uiOptions);
  assert.equal(kits.uiOptionErrors, uiOptionErrors);
});

test("uiOptionErrors reads as before: kit, theme and motion ids in their order", () => {
  assert.deepEqual(uiOptionErrors(undefined), []);
  assert.deepEqual(uiOptionErrors({}), []);
  assert.deepEqual(uiOptionErrors(null), ["ui must be an object { kit?, theme?, motion?, layout? }."]);
  assert.deepEqual(uiOptionErrors([]), ["ui must be an object { kit?, theme?, motion?, layout? }."]);
  assert.deepEqual(uiOptionErrors({ kit: "mui", theme: "paper", motion: "none" }), []);
  assert.deepEqual(uiOptionErrors({ theme: 7 }), ["ui.theme must be one of default, dark-compact, ocean, paper, terminal."]);
  assert.deepEqual(uiOptionErrors({ kit: "x", theme: "y", motion: "z", w: 1 }), [
    "ui.w is not a ui option (kit, theme, motion, layout).",
    "ui.kit must be one of panel-frame-ui, shadcn, mui.",
    "ui.theme must be one of default, dark-compact, ocean, paper, terminal.",
    "ui.motion must be one of none, subtle, full.",
  ]);
});

test("ui.layout takes auto or sidebar, names the choices otherwise, and auto resolves to the side panel", () => {
  assert.deepEqual(uiOptionErrors({ layout: "auto" }), []);
  assert.deepEqual(uiOptionErrors({ layout: "sidebar" }), []);
  assert.deepEqual(uiOptionErrors({ layout: "topbar" }), ["ui.layout must be one of auto, sidebar."]);
  assert.equal(uiOptions(undefined).layout, "auto");
  assert.equal(resolveLayout("auto"), "sidebar");
  assert.equal(resolveLayout("sidebar"), "sidebar");
});
