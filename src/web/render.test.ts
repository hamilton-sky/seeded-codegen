import { test } from "node:test";
import { strict as assert } from "node:assert";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { validateApiSpec, type ApiSpec } from "../http/spec";
import { buildApiModel, type ApiModel } from "../http/generate";
import { renderBackend } from "../backend/render";
import { renderApp } from "../backend/render-express";
import { renderTests } from "../backend/render-tests";
import { KIT_IDS, KITS, LUCIDE_VERSION, modeBootstrapScript, type UiOptions } from "./kits";
import { RESERVED_UI_NAMES, renderWeb, uiNameErrors, uiSpecErrors } from "./render";
import { THEMES } from "./themes";
import { PFU_TARBALL_NAME } from "./vendor";

const examples = join(__dirname, "..", "..", "examples", "http");
const webRuntime = join(__dirname, "..", "..", "web-runtime");

function load(name: string): ApiModel {
  const spec = JSON.parse(readFileSync(join(examples, `${name}.spec.json`), "utf8")) as ApiSpec;
  assert.deepEqual(validateApiSpec(spec), [], `${name} spec is valid`);
  return buildApiModel(spec);
}

function file(files: Map<string, string>, path: string): string {
  const text = files.get(path);
  assert.ok(text !== undefined, `${path} is rendered; files: ${[...files.keys()].join(", ")}`);
  return text;
}

const EXAMPLES = ["todos", "books", "contacts", "inventory", "blog"];

test("uiNameErrors: ^[a-z][a-z0-9]*$ and not a reserved stepper name", () => {
  for (const ok of ["todo", "blog", "a1", "inventory"]) assert.deepEqual(uiNameErrors(ok), [], ok);
  for (const bad of ["", "Todo", "1todo", "to-do", "to_do", "todo app"]) assert.equal(uiNameErrors(bad).length, 1, bad);
  assert.deepEqual([...RESERVED_UI_NAMES].sort(), ["db", "http", "mac", "openlibrary", "pathly", "phptravels", "saucedemo", "shared", "ti"]);
  for (const name of RESERVED_UI_NAMES) assert.match(uiNameErrors(name)[0] ?? "", new RegExp(`"${name}".*reserved`));
});

test("uiSpecErrors: a resource whose path is ui is refused", () => {
  assert.deepEqual(uiSpecErrors(load("blog")), []);
  const page = { name: "Page", path: "ui", fields: [{ name: "title", type: "string" }], refs: [], operations: ["create"], filters: [], counters: [] };
  const spec = { resources: [page] } as unknown as ApiSpec;
  assert.deepEqual(validateApiSpec(spec), []);
  assert.equal(uiSpecErrors(buildApiModel(spec)).length, 1);
  assert.match(uiSpecErrors(buildApiModel(spec))[0] ?? "", /^Page: path "ui" /);
});

for (const name of EXAMPLES) {
  test(`${name}: renderWeb's file set, with app.ts and the app test in their ui variants`, () => {
    const model = load(name);
    const files = renderWeb(model, "app");
    for (const p of ["package.json", "tsconfig.json", "tsconfig.web.json", "vite.config.ts", "src/web/index.html", "src/web/main.tsx", "test/ui-components.test.ts"]) {
      file(files, p);
    }
    assert.equal(file(files, "src/server/app.ts"), renderApp(model, { ui: true }));
    assert.equal(file(files, "test/app.test.ts"), renderTests(model, { ui: true }));
    for (const p of files.keys()) assert.ok(!p.startsWith("/") && !p.includes("..") && !p.startsWith("node_modules/") && !p.startsWith("dist/"), p);
    assert.equal(JSON.stringify([...renderWeb(model, "app")]), JSON.stringify([...files]), "rendering twice is identical");
  });
}

test("the web runtime is copied as is: server/ to src/server/, test/ to test/, web/ to src/web/runtime/, never over a backend file", () => {
  const model = load("todos");
  const files = renderWeb(model, "todo");
  const backend = renderBackend(model);
  const copied: [string, string][] = [
    ["server", "src/server"],
    ["test", "test"],
    ["web", "src/web/runtime"],
  ];
  let count = 0;
  for (const [from, to] of copied) {
    for (const f of readdirSync(join(webRuntime, from)).filter((n) => n.endsWith(".ts") || n.endsWith(".tsx"))) {
      assert.equal(file(files, `${to}/${f}`), readFileSync(join(webRuntime, from, f), "utf8"), `${from}/${f}`);
      assert.ok(!backend.has(`${to}/${f}`), `${to}/${f} is not a backend file`);
      count++;
    }
  }
  file(files, "src/server/web.ts");
  file(files, "test/web-serve.test.ts");
  for (const f of ["router.ts", "api.ts", "form.ts", "config.ts", "list-page.tsx", "form-page.tsx", "detail-page.tsx", "pages.tsx"]) file(files, `src/web/runtime/${f}`);
  for (const f of ["web-router.test.ts", "web-api.test.ts", "web-form.test.ts"]) file(files, `test/${f}`);
  assert.ok(count >= 13);
});

test("pure runtime helpers are plain .ts without DOM or JSX, so the app's node --test can import them", () => {
  for (const f of readdirSync(join(webRuntime, "web")).filter((n) => n.endsWith(".ts"))) {
    const text = readFileSync(join(webRuntime, "web", f), "utf8");
    // Code, not comments: a comment may say "window" without the file touching it.
    const code = text.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "");
    assert.doesNotMatch(code, /\b(document|window|history|HTMLElement)\b/, `${f} uses the DOM`);
    assert.doesNotMatch(text, /from "react/, `${f} imports React`);
  }
  // The runtime tests import only those pure files.
  for (const f of readdirSync(join(webRuntime, "test")).filter((n) => n.startsWith("web-") && n !== "web-serve.test.ts")) {
    const text = readFileSync(join(webRuntime, "test", f), "utf8");
    for (const m of text.matchAll(/from "\.\.\/src\/web\/runtime\/([^"]+)"/g)) assert.match(m[1]!, /\.ts$/, `${f} imports ${m[1]}`);
  }
});

test("an immutable field on the edit page is shown as text with its testid, not as a read-only control", () => {
  // The value is then part of the page's text, and no control on the page holds a value that cannot be changed.
  const formPage = readFileSync(join(webRuntime, "web", "form-page.tsx"), "utf8");
  assert.match(formPage, /\breadOnlyText\(/, "form-page.tsx renders read-only fields through readOnlyText");
  // Control's own readOnly prop says the field cannot be changed; no panel-frame-ui control may be handed it.
  assert.doesNotMatch(formPage, /\breadOnly=\{readOnly\}/, "no control gets readOnly");
  assert.doesNotMatch(formPage, /\bdisabled=\{readOnly\}/, "no checkbox is disabled for being immutable");
  const form = readFileSync(join(webRuntime, "web", "form.ts"), "utf8");
  assert.match(form, /export function readOnlyText\(/);
});

test("uiSpecErrors: a resource whose page file would be main.tsx or routes.tsx is refused", () => {
  for (const name of ["Main", "Routes"]) {
    const spec = { resources: [{ name, path: "things", fields: [{ name: "title", type: "string" }], refs: [], operations: ["create"], filters: [], counters: [] }] } as unknown as ApiSpec;
    assert.deepEqual(validateApiSpec(spec), []);
    assert.match(uiSpecErrors(buildApiModel(spec))[0] ?? "", new RegExp(`^${name}: `));
  }
});

test("package.json: Phase 1's, plus React, the kit's packages (panel-frame-ui from the vendored tarball by default), build and typecheck", () => {
  const model = load("todos");
  const before = JSON.parse(file(renderBackend(model), "package.json")) as Record<string, Record<string, string>>;
  const react = { "@types/react": "19.3.3", "@types/react-dom": "19.3.0", "@vitejs/plugin-react": "6.3.0", vite: "8.4.0" };
  const pkg = (ui?: Partial<UiOptions>) => JSON.parse(file(renderWeb(model, "todo", [], ui), "package.json")) as Record<string, Record<string, string>>;
  /** In every kit: server state (TanStack Query) and per-page UI state (Zustand). */
  const state = { "@tanstack/react-query": "5.108.4", zustand: "5.1.0" };
  const pfu = pkg();
  assert.deepEqual(pfu.dependencies, { ...before.dependencies, ...state, "lucide-react": LUCIDE_VERSION, "panel-frame-ui": `file:vendor/${PFU_TARBALL_NAME}`, react: "19.3.1", "react-dom": "19.3.1" });
  assert.deepEqual(pfu.devDependencies, { ...before.devDependencies, ...react });
  assert.deepEqual(pfu.scripts, {
    ...before.scripts,
    build: "vite build",
    typecheck: "tsc -p tsconfig.json && tsc -p tsconfig.web.json",
  });
  for (const key of ["name", "private", "type"]) assert.deepEqual(pfu[key], before[key], key);
  for (const kit of KIT_IDS) {
    const p = pkg({ kit });
    assert.deepEqual(p.dependencies, { ...before.dependencies, ...KITS[kit].dependencies, ...state, react: "19.3.1", "react-dom": "19.3.1" }, kit);
    assert.deepEqual(p.devDependencies, { ...before.devDependencies, ...KITS[kit].devDependencies, ...react }, kit);
    // Exact versions only: an app builds the same way every time.
    for (const v of [...Object.values(p.dependencies!), ...Object.values(p.devDependencies!)]) assert.match(v, /^(\d+\.\d+\.\d+|file:vendor\/)/, `${kit}: ${v}`);
  }
  assert.equal(pkg({ kit: "mui" }).dependencies!["panel-frame-ui"], undefined);
});

test("tsconfig.json is Phase 1's with src/web excluded; tsconfig.web.json is strict JSX for the browser", () => {
  const model = load("todos");
  const before = JSON.parse(file(renderBackend(model), "tsconfig.json")) as Record<string, unknown>;
  const files = renderWeb(model, "todo");
  assert.deepEqual(JSON.parse(file(files, "tsconfig.json")), { ...before, exclude: ["src/web"] });
  const web = JSON.parse(file(files, "tsconfig.web.json")) as { compilerOptions: Record<string, unknown>; include: string[] };
  assert.equal(web.compilerOptions.strict, true);
  assert.equal(web.compilerOptions.jsx, "react-jsx");
  assert.equal(web.compilerOptions.moduleResolution, "bundler");
  assert.equal(web.compilerOptions.noEmit, true);
  assert.ok((web.compilerOptions.lib as string[]).includes("DOM"));
  assert.deepEqual(web.include, ["src/web"]);
});

test("vite.config.ts builds src/web for /ui/ into dist/web, with each kit's plugins", () => {
  for (const kit of KIT_IDS) {
    const text = file(renderWeb(load("todos"), "todo", [], { kit }), "vite.config.ts");
    const plugins = ["react()", ...KITS[kit].vitePlugins, "themeBootstrap()"].join(", ");
    for (const part of [`root: "src/web"`, `base: "/ui/"`, `outDir: "../../dist/web"`, `import react from "@vitejs/plugin-react";`, `plugins: [${plugins}]`, ...KITS[kit].viteImports]) {
      assert.ok(text.includes(part), `${kit}: ${part} in:\n${text}`);
    }
  }
});

test("vite build inlines the light/dark bootstrap in index.html's <head>: panel-frame-ui's own, or the shared rules, starting at the theme's mode", () => {
  const files = renderWeb(load("todos"), "todo");
  const html = file(files, "src/web/index.html");
  assert.ok(html.includes(`<script type="module" src="/main.tsx"></script>`), html);
  assert.ok(html.includes(`<div id="root"></div>`), html);
  assert.ok(html.includes("<title>todo</title>"), html);
  const vite = file(files, "vite.config.ts");
  for (const part of [
    `import { getThemeBootstrapScript } from "panel-frame-ui";`,
    `getThemeBootstrapScript({ type: "localStorage", key: "panel-frame-theme" }, { initialTheme: "system" })`,
    "transformIndexHtml",
    `injectTo: "head"`,
  ]) {
    assert.ok(vite.includes(part), `${part} in:\n${vite}`);
  }
  const dark = file(renderWeb(load("todos"), "todo", [], { kit: "shadcn", theme: "dark-compact" }), "vite.config.ts");
  assert.ok(!dark.includes("panel-frame-ui"), dark);
  assert.ok(dark.includes(JSON.stringify(modeBootstrapScript("dark"))), dark);
  // The app's component test checks the built dist/web/index.html holds it, in <head>, before paint.
  const t = file(files, "test/ui-components.test.ts");
  assert.ok(t.includes(`"../dist/web/index.html"`), t);
  assert.ok(t.includes(`html.indexOf("panel-frame-theme")`), t);
});

test("modeBootstrapScript: the stored choice wins, else the theme's mode, applied as <html data-theme>", () => {
  const run = (stored: string | null, initial: "system" | "light" | "dark"): string | undefined => {
    const html = { dataset: {} as Record<string, string> };
    const localStorage = { getItem: () => stored };
    new Function("document", "localStorage", modeBootstrapScript(initial))({ documentElement: html }, localStorage);
    return html.dataset.theme;
  };
  assert.equal(run(null, "dark"), "dark");
  assert.equal(run("light", "dark"), "light");
  assert.equal(run("purple", "system"), "system");
});

test("main.tsx: the kit's shell, provider, mode control and page transition, with one nav link per resource; the same file for every kit", () => {
  const model = load("blog");
  const text = file(renderWeb(model, "blog"), "src/web/main.tsx");
  for (const part of [
    "testId: `nav-${r.path}`",
    "RESOURCES.filter((r) => r.list).map(",
    "href: homeUrl(r)",
    "LinkComponent={Link}",
    `layout={LAYOUT}`,
    "...RESOURCES.filter((r) => r.list).map(",
    "current: r.path === current",
    "<Pages home={HOME} resources={RESOURCES} />",
    `testId: "nav-home"`,
    "label: r.title",
    "toolbar={<ModeControl />}",
    "<UiProvider>",
    "<Shell",
    "<PageTransition transitionKey={pathname}>",
    `brand="Blog"`,
    `import { ModeControl, PageTransition, Shell, UiProvider } from "./ui/index.tsx";`,
    `import { HOME, LAYOUT } from "./ui/theme.ts";`,
  ]) {
    assert.ok(text.includes(part), `${part} in:\n${text}`);
  }
  assert.ok(!text.includes("panel-frame-ui"), text);
  for (const kit of KIT_IDS) assert.equal(file(renderWeb(model, "blog", [], { kit }), "src/web/main.tsx"), text, kit);
});

test("themes: theme.css carries the theme's tokens as --ui-* for light, dark and system-dark; theme.ts carries the tokens and the motion level", () => {
  for (const theme of THEMES) {
    const files = renderWeb(load("blog"), "blog", [], { theme: theme.id, motion: "full" });
    const css = file(files, "src/web/ui/theme.css");
    assert.match(css, new RegExp(`:root \\{[^}]*--ui-background: ${theme.light.background};[^}]*--ui-density: ${theme.density};`, "s"));
    assert.match(css, new RegExp(`:root\\[data-theme="dark"\\] \\{[^}]*--ui-background: ${theme.dark.background};`, "s"));
    assert.match(css, new RegExp(`prefers-color-scheme: dark[^@]*:root\\[data-theme="system"\\][^}]*--ui-text: ${theme.dark.text};`, "s"));
    const ts = file(files, "src/web/ui/theme.ts");
    assert.ok(ts.includes(`export const MOTION: MotionLevel = "full";`), ts);
    assert.ok(ts.includes(`"id": "${theme.id}"`), ts);
  }
});

test("kits: src/web/ui/ holds the contract, the kit's adapter and its shared files, and nothing of another kit", () => {
  for (const kit of KIT_IDS) {
    const files = renderWeb(load("blog"), "blog", [], { kit });
    const ui = [...files.keys()].filter((p) => p.startsWith("src/web/ui/")).sort();
    const own = readdirSync(join(__dirname, "..", "..", "web-ui", kit)).map((f) => `src/web/ui/${f}`);
    const shared = KITS[kit].shared.map((f) => `src/web/ui/${f}`);
    assert.deepEqual(ui, [...own, ...shared, "src/web/ui/contract.ts", "src/web/ui/icons.ts", "src/web/ui/theme.css", "src/web/ui/theme.ts"].sort(), kit);
    assert.match(file(files, "src/web/ui/index.tsx"), new RegExp(`name: "${kit}",[\\s\\S]*\\} satisfies UiKit;`));
  }
});

test("the web runtime renders only through the contract: no file imports a UI library itself", () => {
  for (const f of readdirSync(join(webRuntime, "web"))) {
    const text = readFileSync(join(webRuntime, "web", f), "utf8");
    // State libraries are not UI libraries: every kit gets the same TanStack Query cache and Zustand stores.
    const allowed = ["react", "zod", "@tanstack/react-query", "zustand", "zustand/vanilla"];
    for (const m of text.matchAll(/from "([^"]+)"/g)) assert.ok(allowed.includes(m[1]!) || m[1]!.startsWith("./") || m[1]!.startsWith("../ui/"), `${f} imports ${m[1]}`);
  }
});

test("navigation: a resource without a list page gets no nav link, in main.tsx and the component test", () => {
  const spec = JSON.parse(readFileSync(join(examples, "blog.spec.json"), "utf8")) as ApiSpec;
  const authors = spec.resources.find((r) => r.path === "authors");
  assert.ok(authors !== undefined);
  authors.operations = authors.operations.filter((o) => o !== "list");
  assert.deepEqual(validateApiSpec(spec), []);
  const files = renderWeb(buildApiModel(spec), "blog");
  assert.ok(file(files, "src/web/main.tsx").includes("...RESOURCES.filter((r) => r.list).map("));
  const t = file(files, "test/ui-components.test.ts");
  assert.ok(t.includes(`{ path: "posts", label: "Posts", href: "/ui/posts" }`), t);
  assert.ok(!t.includes(`path: "authors"`), t);
});

for (const name of EXAMPLES) {
  test(`${name}: UI_COMPONENTS in the app's component test covers every contract component the web code imports`, () => {
    const files = renderWeb(load(name), name.replace(/s$/, ""));
    const t = file(files, "test/ui-components.test.ts");
    const list = /export const UI_COMPONENTS[^=]*=\s*\[([\s\S]*?)\n\];/.exec(t);
    assert.ok(list, `UI_COMPONENTS is exported in:\n${t}`);
    const covered = new Set([...list[1]!.matchAll(/^\s*\{\s*name:\s*"([^"]+)"/gm)].flatMap((m) => m[1]!.split(" + ")));
    const web = [...files].filter(([p]) => (p.startsWith("src/web/runtime/") || p === "src/web/main.tsx") && p.endsWith(".tsx"));
    const imports = web.flatMap(([, text]) =>
      [...text.matchAll(/import\s*\{([^}]*)\}\s*from\s*"\.\.?\/ui\/index\.tsx";/g)].flatMap((m) => m[1]!.split(",").map((x) => x.trim())),
    );
    const components = new Set(imports.filter((n) => /^[A-Z]/.test(n)));
    for (const c of ["Table", "Form", "DescriptionList", "ConfirmDialog", "Pagination", "FilterBar", "EmptyState", "Skeleton", "Badge", "Alert", "Shell", "UiProvider", "ModeControl", "PageTransition", "InlineForm"]) {
      assert.ok(components.has(c), `the web code imports ${c}; imported: ${[...components].join(", ")}`);
    }
    for (const c of components) assert.ok(covered.has(c), `${c} is imported by the web code but not rendered in UI_COMPONENTS`);
  });
}
