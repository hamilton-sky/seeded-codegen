import { test } from "node:test";
import { strict as assert } from "node:assert";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { DEFAULT_UI, KIT_IDS, uiOptionErrors, uiOptions } from "./kits";
import { contrast, THEMES, type ThemeColors } from "./themes";
import { validateHouseSpec, type ApiSpec } from "../http/spec";

test("there are five themes with distinct ids, and the default one exists", () => {
  assert.equal(THEMES.length, 5);
  assert.equal(new Set(THEMES.map((t) => t.id)).size, THEMES.length);
  assert.ok(THEMES.some((t) => t.id === DEFAULT_UI.theme));
});

test("every theme differs in more than colour: radius, density or font", () => {
  const shapes = new Set(THEMES.map((t) => `${t.radius.sm}/${t.radius.md}/${t.radius.lg}`));
  const densities = new Set(THEMES.map((t) => t.density));
  const fonts = new Set(THEMES.map((t) => t.font));
  assert.ok(shapes.size >= 4 && densities.size >= 4 && fonts.size >= 4, `${shapes.size} shapes, ${densities.size} densities, ${fonts.size} fonts`);
});

/** The pairs of text on background a theme must keep at 4.5:1 (WCAG AA for body text). */
const PAIRS: [keyof ThemeColors, keyof ThemeColors][] = [
  ["text", "background"],
  ["text", "surface"],
  ["text", "raised"],
  ["muted", "surface"],
  ["muted", "background"],
  ["onAccent", "accent"],
  ["accent", "surface"],
  ["danger", "dangerSurface"],
  ["danger", "surface"],
  ["success", "successSurface"],
  ["warning", "warningSurface"],
];

for (const theme of THEMES) {
  for (const mode of ["light", "dark"] as const) {
    test(`${theme.id} (${mode}): text keeps 4.5:1 on every surface it sits on`, () => {
      const c = theme[mode];
      for (const color of Object.values(c)) assert.match(color, /^#[0-9a-f]{6}$/);
      const low = PAIRS.map(([fg, bg]) => [`${fg} on ${bg}`, contrast(c[fg], c[bg])] as const).filter(([, r]) => r < 4.5);
      assert.deepEqual(low.map(([pair, r]) => `${pair}: ${r.toFixed(2)}`), []);
    });
  }
}

test("uiOptions fills in the defaults; uiOptionErrors names each bad part", () => {
  assert.deepEqual(uiOptions(undefined), DEFAULT_UI);
  assert.deepEqual(uiOptions({ kit: "mui" }), { ...DEFAULT_UI, kit: "mui" });
  assert.deepEqual(uiOptionErrors(undefined), []);
  assert.deepEqual(uiOptionErrors({ kit: "shadcn", theme: "paper", motion: "full" }), []);
  assert.deepEqual(uiOptionErrors("mui"), ["ui must be an object { kit?, theme?, motion?, layout?, home? }."]);
  const errors = uiOptionErrors({ kit: "bootstrap", theme: "neon", motion: "lots", colour: "red" });
  assert.equal(errors.length, 4, errors.join("\n"));
  assert.ok(errors.some((e) => e.includes(KIT_IDS.join(", "))));
  assert.ok(errors.some((e) => e.includes("ui.theme must be one of default, dark-compact, ocean, paper, terminal")));
  assert.ok(errors.some((e) => e.includes("ui.colour")));
});

test("validateHouseSpec checks the spec's ui", () => {
  const spec = JSON.parse(readFileSync(join(__dirname, "..", "..", "examples", "http", "todos.spec.json"), "utf8")) as ApiSpec;
  assert.deepEqual(validateHouseSpec({ ...spec, ui: { kit: "mui", theme: "terminal" } }), []);
  assert.deepEqual(validateHouseSpec({ ...spec, ui: { theme: "neon" } }), ["ui.theme must be one of default, dark-compact, ocean, paper, terminal."]);
});
