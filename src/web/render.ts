// renderWeb(model, name): the files a `--ui <name>` app adds to, or replaces in, renderBackend(model): the UI build
// (package.json, both tsconfigs, vite.config.ts), the app shell (src/web/index.html, src/web/main.tsx), one page
// file per resource and src/web/routes.tsx, ui-pages.json, app.ts and the app test in their `ui` variants, the web
// runtime (web-runtime/, copied as is), the component test and the stepper site (stepper-site/, render-stepper.ts).
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { ApiModel } from "../model/api-model";
import type { Check } from "../http/spec";
import { PACKAGE, TSCONFIG } from "../backend/render";
import { renderApp } from "../backend/render-express";
import { renderTests } from "../backend/render-tests";
import { repoAsset } from "../shared/assets";
import { TS_WEB_HEADER as HEADER } from "../shared/headers";
import { kebab } from "../shared/naming";
import { RESERVED_PAGE_FILES, renderResourcePage, renderRoutes, titleOf } from "./render-pages";
import { renderStepperSite } from "./render-stepper";
import { uiPages } from "./samples";
import { KITS, kitFiles, themeTs, themeCss, uiOptions, viteConfig, type UiOptions } from "./kits";
import { themeById } from "./themes";

/** The hand-written web runtime, copied as is: web-runtime/<folder>/ to the app's folder beside it here. */
const RUNTIME_DIR = repoAsset("web-runtime");
const RUNTIME_FOLDERS: [string, string][] = [
  ["server", "src/server"],
  ["test", "test"],
  ["web", "src/web/runtime"],
];

/** Site names the stepper already has (or the http domain takes): a generated site must not clash with them. */
export const RESERVED_UI_NAMES: readonly string[] = ["shared", "http", "db", "mac", "ti", "pathly", "openlibrary", "saucedemo", "phptravels"];

/** Why `name` cannot be a `--ui` name, as messages (none when it can). */
export function uiNameErrors(name: string): string[] {
  if (!/^[a-z][a-z0-9]*$/.test(name)) return [`The --ui name ${JSON.stringify(name)} must match ^[a-z][a-z0-9]*$.`];
  if (RESERVED_UI_NAMES.includes(name)) return [`The --ui name "${name}" is reserved by the stepper (reserved: ${RESERVED_UI_NAMES.join(", ")}).`];
  return [];
}

/**
 * Why the model cannot get a UI: the UI lives under /ui/, so no resource may take that path; and a resource's page
 * file src/web/<n>.tsx must not be one the generator writes itself.
 */
export function uiSpecErrors(model: ApiModel): string[] {
  return [
    ...model.resources.filter((r) => r.path === "ui").map((r) => `${r.name}: path "ui" is where --ui serves the UI; choose another path.`),
    ...model.resources
      .filter((r) => RESERVED_PAGE_FILES.includes(kebab(r.name)))
      .map((r) => `${r.name}: its UI page file would be src/web/${kebab(r.name)}.tsx, which --ui writes itself; choose another resource name.`),
  ];
}

const q = (s: string): string => JSON.stringify(s);
const json = (value: unknown): string => `${JSON.stringify(value, null, 2)}\n`;
const sorted = (o: Record<string, string>): Record<string, string> => Object.fromEntries(Object.entries(o).sort(([a], [b]) => a.localeCompare(b)));


/** package.json for a --ui app: the backend's, plus React, the kit's packages and the two-step web build. */
function packageUi(options: UiOptions) {
  const kit = KITS[options.kit];
  return {
    ...PACKAGE,
    scripts: {
      ...PACKAGE.scripts,
      build: "vite build",
      typecheck: "tsc -p tsconfig.json && tsc -p tsconfig.web.json",
    },
    dependencies: sorted({
      ...PACKAGE.dependencies,
      ...kit.dependencies,
      // Server state (runtime/cache.ts, queries.tsx) and per-page UI state (runtime/store.ts), in every kit.
      "@tanstack/react-query": "5.108.4",
      react: "19.3.1",
      "react-dom": "19.3.1",
      zustand: "5.1.0",
    }),
    devDependencies: sorted({
      ...PACKAGE.devDependencies,
      ...kit.devDependencies,
      "@types/react": "19.3.3",
      "@types/react-dom": "19.3.0",
      "@vitejs/plugin-react": "6.3.0",
      vite: "8.4.0",
    }),
  };
}

const TSCONFIG_WEB = {
  compilerOptions: {
    strict: true,
    noUncheckedIndexedAccess: true,
    target: "ES2022",
    module: "ESNext",
    moduleResolution: "bundler",
    jsx: "react-jsx",
    lib: ["ES2022", "DOM", "DOM.Iterable"],
    allowImportingTsExtensions: true,
    verbatimModuleSyntax: true,
    noEmit: true,
    skipLibCheck: true,
    // The page files import the drizzle row type (import type: nothing of drizzle is bundled), and tsc then checks
    // src/db/columns.ts, which imports node:crypto.
    types: ["node"],
  },
  include: ["src/web"],
};

function indexHtml(name: string): string {
  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>${name}</title>
  </head>
  <body>
    <div id="root"></div>
    <script type="module" src="/main.tsx"></script>
  </body>
</html>
`;
}

/** The resources the navigation links to (those with a list page), with the URL each link opens, as a TypeScript array literal. */
function resourceList(model: ApiModel): string {
  const listed = model.resources.filter((r) => r.operations.includes("list"));
  return `[\n${listed.map((r) => `  { path: ${q(r.path)}, label: ${q(titleOf(r))}, href: ${q(`/ui/${r.path}`)} },`).join("\n")}\n]`;
}

/** The toolbar's sign-in, for a spec with auth: who the UI acts as (a user id and a role), kept in localStorage. */
function signInTsx(roles: string[]): string {
  return `
/** Who the UI acts as: a user id and a role, sent as x-user-id and x-user-role (as an auth proxy would). */
function SignIn() {
  const [id, setId] = useState(() => localStorage.getItem(USER_KEYS.id) ?? "");
  const [role, setRole] = useState(() => localStorage.getItem(USER_KEYS.role) ?? "");
  const apply = () => {
    if (id.trim()) localStorage.setItem(USER_KEYS.id, id.trim());
    else localStorage.removeItem(USER_KEYS.id);
    if (role) localStorage.setItem(USER_KEYS.role, role);
    else localStorage.removeItem(USER_KEYS.role);
    window.location.reload();
  };
  return (
    <div data-testid="sign-in">
      <InlineForm
        actions={
          <Button data-testid="sign-in-apply" onClick={apply} variant="secondary">
            Sign in
          </Button>
        }
      >
        <TextField data-testid="sign-in-user" id="sign-in-user" label="User" onChange={(e) => setId(e.target.value)} value={id} />
        <SelectField aria-label="Role" data-testid="sign-in-role" id="sign-in-role" label="Role" onChange={(e) => setRole(e.target.value)} value={role}>
          <option value="">No role</option>
${roles.map((r) => `          <option value=${q(r)}>${r}</option>`).join("\n")}
        </SelectField>
      </InlineForm>
    </div>
  );
}
`;
}

function mainTsx(name: string, roles?: string[]): string {
  const auth = roles !== undefined;
  return `${HEADER}
import { ${auth ? "useState, " : ""}StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { QueryClientProvider } from "@tanstack/react-query";
import { RESOURCES } from "./routes.tsx";${auth ? `\nimport { USER_KEYS } from "./runtime/api.ts";` : ""}
import { createQueryClient } from "./runtime/cache.ts";
import { homeUrl } from "./runtime/config.ts";
import { Link, useLocation } from "./runtime/navigation.tsx";
import { Pages, useCurrentPath } from "./runtime/pages.tsx";
import { ${auth ? "Button, InlineForm, " : ""}ModeControl, navLinkClass, PageTransition, ${auth ? "SelectField, " : ""}Shell, ${auth ? "TextField, " : ""}UiProvider } from "./ui/index.tsx";
${auth ? signInTsx(roles) : ""}
function App() {
  const current = useCurrentPath(RESOURCES);
  const { pathname } = useLocation();
  return (
    <Shell
      brand=${q(name)}
      navigation={RESOURCES.filter((r) => r.list).map((r) => (
        <Link aria-current={r.path === current ? "page" : undefined} className={navLinkClass} data-testid={\`nav-\${r.path}\`} key={r.path} to={homeUrl(r)}>
          {r.title}
        </Link>
      ))}
      toolbar={${auth ? "<>\n          <SignIn />\n          <ModeControl />\n        </>" : "<ModeControl />"}}
    >
      <PageTransition transitionKey={pathname}>
        <Pages resources={RESOURCES} />
      </PageTransition>
    </Shell>
  );
}

/** The server state of every page: one TanStack Query cache for the app (runtime/cache.ts says how it behaves). */
const queryClient = createQueryClient();

const root = document.getElementById("root");
if (root === null) throw new Error("index.html has no #root element");
createRoot(root).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <UiProvider>
        <App />
      </UiProvider>
    </QueryClientProvider>
  </StrictMode>,
);
`;
}

/**
 * test/ui-components.test.ts: builds the app's UI kit for the server (src/web/ui/index.tsx into dist/ui-ssr/, with
 * the app's vite.config.ts), renders every contract component with react-dom/server and the props the web code passes, and checks the DOM the
 * contract promises (web-ui/contract.ts): ids, data-testid values, labels, native controls. The same checks for every
 * kit. Also checks the built index.html applies the stored light/dark choice before paint. Plain .ts with
 * createElement: Node's type stripping cannot run JSX.
 */
function componentTest(model: ApiModel, name: string, options: UiOptions): string {
  return `${HEADER}
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { createElement, type ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { build } from "vite";

// The app's UI kit built for the server (its CSS and JSX need vite), with the app's own vite.config.ts.
const app = fileURLToPath(new URL("..", import.meta.url));
await build({
  configFile: \`\${app}vite.config.ts\`,
  root: \`\${app}src/web\`,
  logLevel: "error",
  build: { ssr: "ui/index.tsx", outDir: \`\${app}dist/ui-ssr\`, emptyOutDir: true },
});
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const ui: Record<string, any> = await import(new URL("../dist/ui-ssr/index.js", import.meta.url).href);

/** The resources main.tsx links to, and the page each link opens. */
const RESOURCES = ${resourceList(model)};

/** A data-testid prop. Spread in, since object literals refuse hyphenated keys a component's props do not declare. */
const tid = (id: string): object => ({ "data-testid": id });
const noop = (): undefined => undefined;
/** An opening tag of \`tag\` holding every attribute in \`attrs\` (any order, anything between). */
const tag = (tagName: string, ...attrs: string[]): RegExp =>
  new RegExp(\`<\${tagName}\\\\b\${attrs.map((a) => \`(?=[^>]*\\\\s\${a.replace(/[.*+?^\${}()|[\\]\\\\]/g, "\\\\$&")})\`).join("")}[^>]*>\`);
/** \`text\` as the whole content of an element (tags around it allowed, as kits wrap text). */
const text = (t: string): RegExp => new RegExp(\`>\\\\s*\${t.replace(/[.*+?^\${}()|[\\]\\\\]/g, "\\\\$&")}\\\\s*<\`);

const newButton = (): ReactElement => createElement(ui.Button, { ...tid("teams-new"), children: "New" });

type Case = { name: string; element: () => ReactElement; expect: (string | RegExp)[] };

/** Every contract component, with the props the web code passes, and what must come out in every kit. */
export const UI_COMPONENTS: Case[] = [
  {
    name: "UiProvider + Shell + ModeControl + PageTransition",
    element: () =>
      createElement(ui.UiProvider, {
        children: createElement(ui.Shell, {
          brand: ${q(name)},
          navigation: RESOURCES.map((r) => createElement("a", { className: ui.navLinkClass, "data-testid": \`nav-\${r.path}\`, href: r.href, key: r.path }, r.label)),
          toolbar: createElement(ui.ModeControl),
          children: createElement(ui.PageTransition, { transitionKey: "/ui/", children: createElement("p", null, "the pages") }),
        }),
      }),
    expect: [
      text(${q(name)}),
      ...RESOURCES.flatMap((r) => [tag("a", \`data-testid="nav-\${r.path}"\`, \`href="\${r.href}"\`), text(r.label)]),
      tag("div", 'data-testid="theme"'),
      /aria-label="Theme"|>\\s*Theme\\s*</,
      "<p>the pages</p>",
    ],
  },
  {
    name: "PageHeader",
    element: () => createElement(ui.PageHeader, { title: "Teams", actions: newButton() }),
    expect: [/<h1\\b[^>]*>(<[^>]+>)*Teams(<\\/[^>]+>)*<\\/h1>/, tag("button", 'data-testid="teams-new"'), text("New")],
  },
  {
    name: "Button",
    element: () => createElement(ui.Button, { ...tid("teams-submit"), type: "submit", disabled: false, children: "Create" }),
    expect: [tag("button", 'data-testid="teams-submit"', 'type="submit"'), text("Create")],
  },
  {
    name: "Table",
    element: () =>
      createElement(ui.Table, {
        ...tid("teams-table"),
        caption: "Teams",
        hideCaption: true,
        columns: [{ key: "name", header: "Name", align: "start", cell: (row: { id: string; name: string }) => createElement("a", { href: \`/ui/teams/\${row.id}\` }, row.name) }],
        rows: [{ id: "t1", name: "Rovers" }],
        rowKey: (row: { id: string }) => row.id,
        empty: "No records yet",
      }),
    expect: ['data-testid="teams-table"', "<table", /<caption\\b[^>]*>Teams<\\/caption>/, /<thead\\b/, /<th\\b[^>]*>(<[^>]+>)*Name/, /<tbody\\b/, '<a href="/ui/teams/t1">Rovers</a>'],
  },
  {
    name: "Badge",
    element: () => createElement(ui.Badge, { ...tid("teams-badge-active"), tone: "success", children: "Yes" }),
    expect: ['data-testid="teams-badge-active"', text("Yes")],
  },
  {
    name: "Skeleton",
    element: () => createElement("div", { "aria-busy": "true", "data-testid": "teams-loading" }, createElement(ui.Skeleton, { style: { height: "2.5rem" } })),
    expect: ['aria-busy="true"', 'data-testid="teams-loading"', 'aria-hidden="true"'],
  },
  {
    name: "EmptyState",
    element: () => createElement("div", { "data-testid": "teams-empty" }, createElement(ui.EmptyState, { title: "No records yet", action: newButton() })),
    expect: ['data-testid="teams-empty"', /<h2\\b[^>]*>(<[^>]+>)*No records yet/, 'data-testid="teams-new"'],
  },
  {
    name: "Alert",
    element: () => createElement(ui.Alert, { ...tid("teams-alert"), tone: "error", children: "the row still has players; delete them first" }),
    expect: ['role="alert"', 'data-testid="teams-alert"', "the row still has players; delete them first"],
  },
  {
    name: "FilterBar",
    element: () =>
      createElement(ui.FilterBar, {
        label: "Filter teams",
        onSubmit: noop,
        actions: createElement(ui.Button, { type: "submit", variant: "secondary", children: "Apply" }),
        children: createElement(ui.SelectField, { ...tid("teams-filter-active"), id: "teams-filter-active", label: "Active", value: "", onChange: noop, children: [createElement("option", { key: "", value: "" }, "Any"), createElement("option", { key: "true", value: "true" }, "Yes"), createElement("option", { key: "false", value: "false" }, "No")] }),
      }),
    expect: ['aria-label="Filter teams"', "<form", tag("select", 'id="teams-filter-active"', 'data-testid="teams-filter-active"'), text("Active"), ">Any</option>", tag("button", 'type="submit"'), text("Apply")],
  },
  {
    name: "Pagination",
    element: () => createElement("div", { "data-testid": "teams-pagination" }, createElement(ui.Pagination, { page: 2, hasNext: false, label: "Teams pages", onPageChange: noop })),
    expect: ['data-testid="teams-pagination"', tag("nav", 'aria-label="Teams pages"'), text("Previous"), /data-pagination-status=""[^>]*>[^<]*Page 2/, text("Next")],
  },
  {
    name: "Form",
    element: () =>
      createElement(ui.Form, {
        noValidate: true,
        busy: false,
        onSubmit: noop,
        error: createElement("span", { "data-testid": "teams-form-error" }, "name must be unique"),
        actions: createElement(ui.Button, { type: "submit", children: "Create" }),
        children: createElement("p", null, "the fields"),
      }),
    expect: ["<form", 'role="alert"', '<span data-testid="teams-form-error">name must be unique</span>', "<p>the fields</p>", text("Create")],
  },
  {
    name: "InlineForm",
    element: () =>
      createElement(ui.InlineForm, {
        actions: createElement(ui.Button, { ...tid("items-counter-restock-button"), children: "Restock" }),
        children: createElement(ui.TextField, { ...tid("items-counter-restock-input"), id: "items-counter-restock-input", label: "Amount", value: "1", onChange: noop, type: "number", step: 1 }),
      }),
    expect: [tag("input", 'id="items-counter-restock-input"', 'data-testid="items-counter-restock-input"', 'type="number"'), tag("button", 'data-testid="items-counter-restock-button"'), text("Restock")],
  },
  {
    name: "TextField",
    element: () => createElement(ui.TextField, { ...tid("teams-field-name"), id: "teams-field-name", label: "Name", error: "name must not be blank", value: "", onChange: noop, type: "text" }),
    expect: [tag("input", 'id="teams-field-name"', 'data-testid="teams-field-name"', 'aria-invalid="true"', 'aria-describedby="teams-field-name-error"'), text("Name"), /id="teams-field-name-error"[^>]*>(<[^>]+>)*name must not be blank/],
  },
  {
    name: "TextArea",
    element: () => createElement(ui.TextArea, { ...tid("teams-field-notes"), id: "teams-field-notes", label: "Notes", value: "long", onChange: noop }),
    expect: [tag("textarea", 'id="teams-field-notes"', 'data-testid="teams-field-notes"'), text("Notes"), ">long</textarea>"],
  },
  {
    name: "Checkbox",
    element: () => createElement(ui.Checkbox, { ...tid("teams-field-active"), id: "teams-field-active", label: "Active", checked: true, onChange: noop, error: "active must be true or false" }),
    expect: [tag("input", 'type="checkbox"', 'id="teams-field-active"', 'data-testid="teams-field-active"', 'aria-invalid="true"'), text("Active"), 'id="teams-field-active-error"'],
  },
  {
    name: "SelectField",
    element: () =>
      createElement(ui.SelectField, { ...tid("players-field-teamId"), id: "players-field-teamId", label: "Team", "aria-label": "Team", value: "t1", onChange: noop, children: [createElement("option", { key: "", value: "" }, "Choose…"), createElement("option", { key: "t1", value: "t1" }, "Rovers")] }),
    expect: [tag("select", 'id="players-field-teamId"', 'data-testid="players-field-teamId"'), text("Team"), '<option value="t1" selected="">Rovers</option>'],
  },
  {
    name: "DescriptionList",
    element: () => createElement(ui.DescriptionList, { ...tid("teams-detail"), items: [{ label: "Id", value: "t1" }, { label: "Name", value: "Rovers" }] }),
    expect: [tag("dl", 'data-testid="teams-detail"'), /<dt\\b[^>]*>Id<\\/dt><dd\\b[^>]*>t1<\\/dd>/, /<dt\\b[^>]*>Name<\\/dt><dd\\b[^>]*>Rovers<\\/dd>/],
  },
  {
    name: "ConfirmDialog",
    element: () =>
      createElement(ui.ConfirmDialog, { open: true, onOpenChange: noop, onConfirm: noop, confirmDisabled: false, confirmLabel: "Delete", confirmTestId: "teams-confirm-delete", description: "This cannot be undone.", title: "Delete this team?" }),
    expect: ['role="alertdialog"', text("Delete this team?"), "This cannot be undone.", text("Cancel"), tag("button", 'data-testid="teams-confirm-delete"'), text("Delete")],
  },
];

for (const c of UI_COMPONENTS) {
  test(\`${options.kit}: \${c.name} renders the contract's labels, ids and data-testid values\`, () => {
    const html = renderToStaticMarkup(c.element());
    for (const part of c.expect) {
      if (typeof part === "string") assert.ok(html.includes(part), \`\${c.name}: expected \${JSON.stringify(part)} in:\\n\${html}\`);
      else assert.match(html, part, \`\${c.name}: expected \${part} in:\\n\${html}\`);
    }
  });
}

test(${q(`${options.kit}: the kit is "${options.kit}" and exports every contract component`)}, () => {
  assert.equal(ui.kit.name, ${q(options.kit)});
  for (const k of ["UiProvider", "Shell", "ModeControl", "PageTransition", "PageHeader", "Button", "Table", "Badge", "Skeleton", "EmptyState", "Alert", "FilterBar", "Pagination", "Form", "InlineForm", "TextField", "TextArea", "Checkbox", "SelectField", "DescriptionList", "ConfirmDialog"])
    assert.equal(typeof ui[k], "function", k);
});

test("the built index.html applies the stored light/dark choice inline, before paint", () => {
  const html = readFileSync(new URL("../dist/web/index.html", import.meta.url), "utf8");
  const at = html.indexOf("panel-frame-theme");
  assert.ok(at > 0 && at < html.indexOf("</head>"), "index.html's <head> should read localStorage panel-frame-theme");
  assert.ok(html.includes("dataset.theme"), "and set <html data-theme>");
});
`;
}

/**
 * Every file a `--ui <name>` app adds to renderBackend(model) or replaces there. Paths are relative to the app. A
 * spec's `checks` go to the stepper site as workflows; the judge's and the driver's reference sites never pass any.
 */
export function renderWeb(model: ApiModel, name: string, checks: Check[] = [], ui?: Partial<UiOptions>): Map<string, string> {
  const options = uiOptions(ui);
  const files = new Map<string, string>();
  files.set("package.json", json(packageUi(options)));
  files.set("tsconfig.json", json({ ...TSCONFIG, exclude: ["src/web"] }));
  files.set("tsconfig.web.json", json(TSCONFIG_WEB));
  files.set("vite.config.ts", viteConfig(options, HEADER));
  files.set("src/server/app.ts", renderApp(model, { ui: true }));
  files.set("test/app.test.ts", renderTests(model, { ui: true }));
  files.set("src/web/index.html", indexHtml(name));
  files.set("src/web/main.tsx", mainTsx(name, model.auth?.roles));
  files.set("src/web/routes.tsx", renderRoutes(model));
  for (const r of model.resources) files.set(`src/web/${kebab(r.name)}.tsx`, renderResourcePage(r, model));
  files.set("ui-pages.json", json(uiPages(model)));
  files.set("test/ui-components.test.ts", componentTest(model, name, options));
  for (const [path, text] of kitFiles(options.kit)) files.set(path, text);
  files.set("src/web/ui/theme.ts", themeTs(options));
  files.set("src/web/ui/theme.css", themeCss(themeById(options.theme)!));
  for (const [path, text] of renderStepperSite(model, name, checks)) files.set(path, text);
  for (const [from, to] of RUNTIME_FOLDERS) {
    for (const f of readdirSync(join(RUNTIME_DIR, from)).filter((n) => n.endsWith(".ts") || n.endsWith(".tsx") || n.endsWith(".css")).sort()) {
      const path = `${to}/${f}`;
      if (files.has(path)) throw new Error(`web-runtime/${from}/${f} would overwrite the generated ${path}`);
      files.set(path, readFileSync(join(RUNTIME_DIR, from, f), "utf8"));
    }
  }
  return files;
}
