// renderUi (solid-refactor spec.md § Story 5): the UI's own files, rendered from the model and the UI options alone.
// The files that host the UI on the TypeScript backend (its package.json, tsconfig.json, app.ts, app test, Express
// static serving and its test) come from the TypeScript target's web host, and the two together are renderWeb.
import { test } from "node:test";
import { strict as assert } from "node:assert";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { TYPESCRIPT_WEB_HOST } from "../backend/typescript-web-host";
import { buildApiModel } from "../model/api-model";
import type { ApiSpec } from "../http/spec";
import { KIT_IDS, type UiOptions } from "./kits";
import { uiPackages } from "./packages";
import { renderUi, renderWeb } from "./render";

const repo = join(__dirname, "..", "..");
const HOST_FILES = ["package.json", "tsconfig.json", "src/server/app.ts", "src/server/web.ts", "test/app.test.ts", "test/web-serve.test.ts"];

/** Every example spec, every target spec and the fixture with checks, as [where, spec]. */
function specs(): [string, ApiSpec][] {
  const paths = [
    ...readdirSync(join(repo, "examples", "http")).filter((f) => f.endsWith(".spec.json")).map((f) => join("examples", "http", f)),
    ...readdirSync(join(repo, "targets"), { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => join("targets", d.name, "spec.json")).filter((p) => existsSync(join(repo, p))),
    join("src", "fixtures", "checks.spec.json"),
  ];
  return paths.sort().map((p) => [p, JSON.parse(readFileSync(join(repo, p), "utf8")) as ApiSpec]);
}

/** renderUi's files with the TypeScript host's composed over them. */
function composed(spec: ApiSpec, name: string, checks: ApiSpec["checks"], ui: Partial<UiOptions> | undefined): Map<string, string> {
  const model = buildApiModel(spec);
  const files = renderUi(model, name, checks, ui);
  return new Map([...files, ...TYPESCRIPT_WEB_HOST.compose(model, { name, files, packages: uiPackages(ui) })]);
}

test("the specs cover every kit and a spec with checks", () => {
  const all = specs();
  assert.ok(all.length >= 10, `${all.length} specs`);
  assert.ok(all.some(([, s]) => (s.checks?.length ?? 0) > 0), "a spec with checks");
  for (const kit of KIT_IDS.filter((k) => k !== "panel-frame-ui")) assert.ok(all.some(([, s]) => s.ui?.kit === kit), kit);
});

test("renderUi returns none of the six host files and nothing under src/server/", () => {
  for (const [where, spec] of specs()) {
    const files = renderUi(buildApiModel(spec), "shop", spec.checks, spec.ui);
    for (const p of HOST_FILES) assert.ok(!files.has(p), `${where}: ${p} is the host's`);
    assert.deepEqual([...files.keys()].filter((p) => p.startsWith("src/server/")), [], `${where}: nothing under src/server/`);
    for (const p of ["tsconfig.web.json", "vite.config.ts", "ui-pages.json", "src/web/main.tsx", "test/ui-components.test.ts", "test/web-api.test.ts"]) assert.ok(files.has(p), `${where}: ${p}`);
  }
});

test("the TypeScript host composes exactly the six host files", () => {
  for (const [where, spec] of specs()) {
    const model = buildApiModel(spec);
    const files = renderUi(model, "shop", spec.checks, spec.ui);
    assert.deepEqual([...TYPESCRIPT_WEB_HOST.compose(model, { name: "shop", files, packages: uiPackages(spec.ui) }).keys()].sort(), [...HOST_FILES].sort(), where);
  }
});

test("for every kit, renderUi's files plus the TypeScript host's equal renderWeb's", () => {
  for (const [where, spec] of specs()) {
    const options: (Partial<UiOptions> | undefined)[] = [spec.ui, undefined, ...KIT_IDS.map((kit) => ({ ...spec.ui, kit }))];
    for (const ui of options) {
      const want = renderWeb(buildApiModel(spec), "shop", spec.checks, ui);
      const got = composed(spec, "shop", spec.checks, ui);
      assert.deepEqual([...got.keys()].sort(), [...want.keys()].sort(), `${where} ${JSON.stringify(ui)}: the same paths`);
      for (const [p, text] of want) assert.equal(got.get(p), text, `${where} ${JSON.stringify(ui)}: ${p}`);
    }
  }
});

test("renderUi is the same twice, and a host's compose does not change the files it is given", () => {
  const [, spec] = specs().find(([, s]) => (s.checks?.length ?? 0) > 0)!;
  const model = buildApiModel(spec);
  const files = renderUi(model, "shop", spec.checks, spec.ui);
  const before = JSON.stringify([...files]);
  TYPESCRIPT_WEB_HOST.compose(model, { name: "shop", files, packages: uiPackages(spec.ui) });
  assert.equal(JSON.stringify([...files]), before);
  assert.equal(JSON.stringify([...renderUi(model, "shop", spec.checks, spec.ui)]), before);
});

// WP1.1 / WP1.2: the long-text rules and the layout system, the same in every kit.
const blog = (): ReturnType<typeof buildApiModel> => buildApiModel(JSON.parse(readFileSync(join(repo, "examples", "http", "blog.spec.json"), "utf8")) as ApiSpec);

test("every kit ships text.css with the shared long-text rules, and its adapter imports it", () => {
  const selectors = [".ui-truncate", ".ui-clamp-2", ".ui-wrap", ".ui-prose", ".ui-nowrap", ".ui-num", ".ui-table-region", ".ui-dl", ".ui-filter-fields", ".ui-dialog-actions", "overflow-wrap: anywhere", "minmax(8rem, max-content) minmax(0, 1fr)", "repeat(auto-fit, minmax(12rem, 1fr))", "min(32rem, 100vw - 2rem)", "flex-direction: column;"];
  for (const kit of KIT_IDS) {
    const files = renderUi(blog(), "blog", [], { kit });
    const css = files.get("src/web/ui/text.css");
    assert.ok(css !== undefined, `${kit}: text.css`);
    for (const s of selectors) assert.ok(css.includes(s), `${kit}: text.css has ${s}`);
    assert.match(files.get("src/web/ui/index.tsx")!, /import "\.\/text\.css";/, kit);
  }
});

test("theme.css carries the density as --cg-density, and the kits read it", () => {
  for (const kit of KIT_IDS) {
    const files = renderUi(blog(), "blog", [], { kit, theme: "dark-compact" });
    assert.match(files.get("src/web/ui/theme.css")!, /--cg-density: 0\.78;/, kit);
  }
  assert.match(readFileSync(join(repo, "web-ui", "shadcn", "styles.css"), "utf8"), /--spacing: calc\(0\.25rem \* var\(--cg-density\)\)/);
  assert.match(readFileSync(join(repo, "web-ui", "panel-frame-ui", "kit.css"), "utf8"), /--pf-density: var\(--cg-density\)/);
});

test("every kit's Shell draws the Main <nav>, the collapse toggle with its state, and the phone drawer, on one 768px breakpoint", () => {
  for (const kit of KIT_IDS) {
    const files = renderUi(blog(), "blog", [], { kit });
    const source = [...files].filter(([p]) => /^src\/web\/ui\/[^/]+\.(tsx|css|ts)$/.test(p) && !p.endsWith("contract.ts")).map(([, t]) => t).join("\n");
    assert.ok(source.includes(`aria-label="Main"`), `${kit}: a nav named Main`);
    assert.ok(source.includes("nav-collapse-toggle") && source.includes("nav-menu-button"), kit);
    assert.ok(source.includes("aria-expanded") && source.includes("aria-controls"), kit);
    assert.ok(source.includes("codegen-nav-collapsed") || files.get("src/web/ui/shell-state.ts")!.includes("codegen-nav-collapsed"), kit);
    assert.ok(!/max-width:\s*780px|breakpoints\.down\("lg"\)/.test(source), `${kit}: no second phone breakpoint`);
  }
  assert.match(readFileSync(join(repo, "web-ui", "mui", "index.tsx"), "utf8"), /md: 768/);
});

test("ShellProps takes the navigation as data and the main.tsx passes it, the layout resolved at generate time", () => {
  // blog has at most four resources and no sign-in: auto is the top bar. An explicit layout wins.
  for (const [layout, resolved] of [["auto", "topbar"], ["sidebar", "sidebar"], ["topbar", "topbar"]] as const) {
    const files = renderUi(blog(), "blog", [], { layout });
    assert.match(files.get("src/web/ui/theme.ts")!, new RegExp(`export const LAYOUT: ShellLayout = "${resolved}";`), layout);
    assert.match(files.get("src/web/main.tsx")!, /nav=\{\{\s+items: \[/, layout);
  }
  assert.match(readFileSync(join(repo, "web-ui", "contract.ts"), "utf8"), /nav: \{ items: NavItem\[\] \};/);
});
