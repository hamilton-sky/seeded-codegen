import { test } from "node:test";
import { strict as assert } from "node:assert";
import * as kits from "../web/kits";
import { THEMES } from "../web/themes";
import * as themes from "../web/themes";
import { DEFAULT_UI, KIT_IDS, MOTION_LEVELS, resolveUi, THEME_IDS, uiOptionErrors, uiOptions } from "./ui-options";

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
  assert.deepEqual(uiOptionErrors(null), ["ui must be an object { kit?, theme?, motion?, layout?, home? }."]);
  assert.deepEqual(uiOptionErrors([]), ["ui must be an object { kit?, theme?, motion?, layout?, home? }."]);
  assert.deepEqual(uiOptionErrors({ kit: "mui", theme: "paper", motion: "none" }), []);
  assert.deepEqual(uiOptionErrors({ theme: 7 }), ["ui.theme must be one of default, dark-compact, ocean, paper, terminal."]);
  assert.deepEqual(uiOptionErrors({ kit: "x", theme: "y", motion: "z", w: 1 }), [
    "ui.w is not a ui option (kit, theme, motion, layout, home).",
    "ui.kit must be one of panel-frame-ui, shadcn, mui.",
    "ui.theme must be one of default, dark-compact, ocean, paper, terminal.",
    "ui.motion must be one of none, subtle, full.",
  ]);
});

test("ui.layout takes auto, sidebar or topbar and ui.home auto, list or dashboard, naming the choices otherwise", () => {
  assert.deepEqual(uiOptionErrors({ layout: "auto", home: "auto" }), []);
  assert.deepEqual(uiOptionErrors({ layout: "sidebar", home: "list" }), []);
  assert.deepEqual(uiOptionErrors({ layout: "topbar", home: "dashboard" }), []);
  assert.deepEqual(uiOptionErrors({ layout: "rail" }), ["ui.layout must be one of auto, sidebar, topbar."]);
  assert.deepEqual(uiOptionErrors({ home: "tiles" }), ["ui.home must be one of auto, list, dashboard."]);
  assert.equal(uiOptions(undefined).layout, "auto");
  assert.equal(uiOptions(undefined).home, "auto");
});

const lists = (n: number, extra: Record<string, unknown> = {}) => ({ resources: Array.from({ length: n }, () => ({ operations: ["create", "list"], ...extra })) });

test("auto picks a top bar for 4 links or fewer without sign-in, else the side panel; explicit choices win", () => {
  const auto = { layout: "auto", home: "auto" } as const;
  assert.equal(resolveUi(auto, lists(1)).layout, "topbar");
  assert.equal(resolveUi(auto, lists(4)).layout, "topbar");
  assert.equal(resolveUi(auto, lists(5)).layout, "sidebar");
  assert.equal(resolveUi(auto, { ...lists(2), auth: { roles: ["a"] } }).layout, "sidebar", "the sign-in form needs the room");
  assert.equal(resolveUi({ layout: "sidebar", home: "auto" }, lists(1)).layout, "sidebar");
  assert.equal(resolveUi({ layout: "topbar", home: "auto" }, lists(9)).layout, "topbar");
  // Resources with no list page are no links.
  assert.equal(resolveUi(auto, { resources: [...lists(3).resources, ...Array.from({ length: 6 }, () => ({ operations: ["create"] }))] }).layout, "topbar");
});

test("auto picks a dashboard home from 3 listed resources or any state machine, else the first list; explicit choices win", () => {
  const auto = { layout: "auto", home: "auto" } as const;
  assert.equal(resolveUi(auto, lists(2)).home, "list");
  assert.equal(resolveUi(auto, lists(3)).home, "dashboard");
  assert.equal(resolveUi(auto, { resources: [{ operations: ["list"], stateMachine: {} }] }).home, "dashboard");
  assert.equal(resolveUi({ layout: "auto", home: "list" }, lists(8)).home, "list");
  assert.equal(resolveUi({ layout: "auto", home: "dashboard" }, lists(1)).home, "dashboard");
});

