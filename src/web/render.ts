// renderUi(model, name): the UI's own files, from the model and the UI options alone: the web build
// (tsconfig.web.json, vite.config.ts), the app shell (src/web/index.html, src/web/main.tsx), one page file per
// resource and src/web/routes.tsx, ui-pages.json, the web runtime (web-runtime/, copied as is), the kit and theme, the
// component test and the stepper site (stepper-site/, render-stepper.ts). How a backend serves them is its target's
// WebHost (host.ts). renderWeb(model, name) is renderUi composed with the TypeScript backend's host, kept for its
// callers: the files a TypeScript `--ui <name>` app adds to, or replaces in, renderBackend(model).
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { hasWorkspaces, type ApiModel } from "../model/api-model";
import type { Check } from "../http/spec";
import { TYPESCRIPT_WEB_HOST } from "../backend/typescript-web-host";
import { repoAsset } from "../shared/assets";
import { TS_WEB_HEADER as HEADER } from "../shared/headers";
import { kebab, label } from "../shared/naming";

/** The name shown at the top of the navigation: the --ui name as words (`volunteer-rota` -> `Volunteer rota`). */
export const brandOf = (name: string): string => label(name);
import { RESERVED_PAGE_FILES, renderResourcePage, renderRoutes, titleOf } from "./render-pages";
import { renderStepperSite } from "./render-stepper";
import { uiPages } from "./samples";
import { iconNamesOf, iconsTs } from "./icons";
import { kitFiles, resolveUi, themeTs, themeCss, uiOptions, viteConfig, type ResolvedUi, type UiOptions } from "./kits";
import { uiPackages } from "./packages";
import { themeById } from "./themes";

/**
 * The hand-written web runtime, copied as is: web-runtime/<folder>/ to the app's folder beside it here. web-runtime/server/
 * and test/web-serve.test.ts (Express static serving and its test) are the TypeScript backend's host's, not the UI's.
 */
const RUNTIME_DIR = repoAsset("web-runtime");
const RUNTIME_FOLDERS: [string, string][] = [
  ["test", "test"],
  ["web", "src/web/runtime"],
];
const HOSTED_RUNTIME_FILES: readonly string[] = ["test/web-serve.test.ts"];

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
    ...(hasWorkspaces(model) ? model.resources.filter((r) => r.path === "workspaces").map((r) => `${r.name}: path "workspaces" is where --ui serves the Workspaces page; choose another path.`) : []),
    ...model.resources
      .filter((r) => RESERVED_PAGE_FILES.includes(kebab(r.name)))
      .map((r) => `${r.name}: its UI page file would be src/web/${kebab(r.name)}.tsx, which --ui writes itself; choose another resource name.`),
  ];
}

const q = (s: string): string => JSON.stringify(s);
const json = (value: unknown): string => `${JSON.stringify(value, null, 2)}\n`;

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
  useEffect(() => {
    document.querySelector('#sign-in-user, input[data-testid="sign-in-user"], [data-testid="sign-in-user"] input')?.setAttribute("placeholder", "User name");
  }, []);
  const apply = () => {
    if (id.trim()) localStorage.setItem(USER_KEYS.id, id.trim());
    else localStorage.removeItem(USER_KEYS.id);
    if (role) localStorage.setItem(USER_KEYS.role, role);
    else localStorage.removeItem(USER_KEYS.role);
    window.location.reload();
  };
  return (
    <div className="cg-signin" data-testid="sign-in">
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

function mainTsx(name: string, roles?: string[], login = false, workspaces = false): string {
  const auth = roles !== undefined && !login;
  return `${HEADER}
import { ${auth ? "useEffect, useState, " : ""}StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { QueryClientProvider } from "@tanstack/react-query";
import { RESOURCES } from "./routes.tsx";${auth ? `\nimport { USER_KEYS } from "./runtime/api.ts";` : ""}
import { createQueryClient } from "./runtime/cache.ts";
import { homeUrl } from "./runtime/config.ts";
import { Link, useLocation } from "./runtime/navigation.tsx";
import { HOME_PATH, Pages, useCurrentPath } from "./runtime/pages.tsx";
import { ToastHost } from "./runtime/toast.tsx";
import { ${auth ? "Button, InlineForm, " : ""}ModeControl, PageTransition, ${auth ? "SelectField, " : ""}Shell, ${auth ? "TextField, " : ""}UiProvider } from "./ui/index.tsx";${login ? `\nimport { SignInPage, UserMenu } from "./runtime/sign-in-page.tsx";\nimport { SIGN_IN_PATH } from "./runtime/session.ts";` : ""}${workspaces ? `\nimport { WorkspacesPage, WorkspaceSwitcher } from "./runtime/workspaces-page.tsx";\nimport { WORKSPACES_PATH } from "./runtime/workspaces.ts";` : ""}
import { HOME, LAYOUT } from "./ui/theme.ts";
${auth ? signInTsx(roles) : ""}${login ? `\nconst ROLES: string[] = ${JSON.stringify(roles)};\n` : ""}
function App() {
  const current = useCurrentPath(RESOURCES, HOME);
  const { pathname } = useLocation();
  return (
    <Shell
      brand=${q(brandOf(name))}
      layout={LAYOUT}
      LinkComponent={Link}
      nav={{
        items: [
          ...(HOME === "dashboard" ? [{ current: current === HOME_PATH, href: "/ui/", icon: "layout-dashboard", label: "Overview", testId: "nav-home" }] : []),
          ...RESOURCES.filter((r) => r.list).map((r) => ({ current: r.path === current, href: homeUrl(r), icon: r.icon, label: r.title, testId: \`nav-\${r.path}\` })),${workspaces ? `\n          { current: pathname === WORKSPACES_PATH, href: WORKSPACES_PATH, icon: "building-2", label: "Workspaces", testId: "nav-workspaces" },` : ""}
        ],
      }}
      toolbar={${auth ? "<>\n          <SignIn />\n          <ModeControl />\n        </>" : login ? `<>\n          ${workspaces ? "<WorkspaceSwitcher />\n          " : ""}<UserMenu />\n          <ModeControl />\n        </>` : "<ModeControl />"}}
    >
      <PageTransition transitionKey={pathname}>
        ${login ? (workspaces ? "{pathname === SIGN_IN_PATH ? <SignInPage roles={ROLES} /> : pathname === WORKSPACES_PATH ? <WorkspacesPage roles={ROLES} /> : <Pages home={HOME} resources={RESOURCES} />}" : "{pathname === SIGN_IN_PATH ? <SignInPage roles={ROLES} /> : <Pages home={HOME} resources={RESOURCES} />}") : "<Pages home={HOME} resources={RESOURCES} />"}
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
        <ToastHost />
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
          layout: "sidebar",
          nav: { items: RESOURCES.map((r, i) => ({ current: i === 0, href: r.href, label: r.label, testId: \`nav-\${r.path}\` })) },
          toolbar: createElement(ui.ModeControl),
          children: createElement(ui.PageTransition, { transitionKey: "/ui/", children: createElement("p", null, "the pages") }),
        }),
      }),
    expect: [
      text(${q(name)}),
      ...RESOURCES.flatMap((r) => [tag("a", \`data-testid="nav-\${r.path}"\`, \`href="\${r.href}"\`), text(r.label)]),
      // The kit draws the navigation: one Main landmark, the current page marked, the menu button and the collapse
      // toggle with their aria state, and the page in a <main>.
      tag("nav", 'aria-label="Main"'),
      tag("a", \`data-testid="nav-\${RESOURCES[0]!.path}"\`, 'aria-current="page"'),
      tag("button", 'data-testid="nav-menu-button"', "aria-expanded", "aria-controls"),
      tag("button", 'data-testid="nav-collapse-toggle"', "aria-expanded", "aria-controls"),
      /<main\\b/,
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
    expect: ['data-testid="teams-table"', "<table", /<caption\\b[^>]*>Teams<\\/caption>/, /<thead\\b/, /<th\\b[^>]*>(<[^>]+>)*Name/, /<tbody\\b/, '<a href="/ui/teams/t1">Rovers</a>', tag("div", 'role="region"', 'aria-label="Teams"', 'tabindex="0"')],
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
${model.auth?.providers !== undefined ? `  {
    name: "TextField (password)",
    element: () => createElement(ui.TextField, { ...tid("sign-in-password"), id: "sign-in-password", label: "Password", value: "", onChange: noop, type: "password", autoComplete: "current-password" }),
    expect: [tag("input", 'id="sign-in-password"', 'data-testid="sign-in-password"', 'type="password"', 'autoComplete="current-password"'), text("Password")],
  },
` : ""}  {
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
    name: "MultiSelect",
    element: () =>
      createElement(ui.MultiSelect, { ...tid("books-field-tagIds"), id: "books-field-tagIds", label: "Tags", "aria-label": "Tags", value: ["t1"], onChange: noop, children: [createElement("option", { key: "t1", value: "t1" }, "Classic"), createElement("option", { key: "t2", value: "t2" }, "Poetry")] }),
    expect: [tag("select", 'id="books-field-tagIds"', 'data-testid="books-field-tagIds"', "multiple"), text("Tags"), '<option value="t1" selected="">Classic</option>', ">Poetry</option>"],
  },
  {
    name: "FilterBar with a search box",
    element: () =>
      createElement(ui.FilterBar, {
        label: "Filter books",
        search: true,
        onSubmit: noop,
        actions: createElement(ui.Button, { type: "submit", variant: "secondary", children: "Apply" }),
        children: createElement(ui.TextField, { ...tid("books-search"), id: "books-search", label: "Search", value: "", onChange: noop, type: "search" }),
      }),
    expect: ['role="search"', tag("input", 'id="books-search"', 'data-testid="books-search"', 'type="search"'), text("Search")],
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
  {
    name: "Breadcrumbs",
    element: () => createElement(ui.Breadcrumbs, { items: [{ label: "Teams", href: "/ui/teams" }, { label: "Rovers" }] }),
    expect: [tag("nav", 'aria-label="Breadcrumb"'), "<ol", tag("a", 'href="/ui/teams"'), text("Teams"), tag("span", 'aria-current="page"'), text("Rovers")],
  },
  {
    name: "Sheet",
    element: () =>
      createElement(ui.Sheet, {
        open: true,
        onOpenChange: noop,
        title: "Rovers",
        footer: createElement(ui.Button, { ...tid("teams-edit"), variant: "secondary", children: "Edit" }),
        children: createElement("p", null, "the row"),
        ...tid("teams-sheet"),
      }),
    expect: [/<(dialog|div)\\b[^>]*role="dialog"/, 'data-testid="teams-sheet"', /<h2\\b[^>]*>(<[^>]+>)*Rovers/, "<p>the row</p>", tag("button", 'data-testid="sheet-close"'), tag("button", 'data-testid="teams-edit"')],
  },
  {
    name: "Tabs",
    element: () =>
      createElement(ui.Tabs, {
        ...tid("teams-tabs"),
        label: "Rovers sections",
        value: "details",
        onChange: noop,
        tabs: [
          { id: "details", label: "Details", testId: "teams-tab-details", panel: createElement("p", null, "the values") },
          { id: "players", label: "Players", count: 3, testId: "teams-tab-players", panel: createElement("p", null, "the players") },
        ],
      }),
    expect: [tag("div", 'role="tablist"', 'aria-label="Rovers sections"'), tag("button", 'role="tab"', 'data-testid="teams-tab-details"', 'aria-selected="true"'), tag("button", 'role="tab"', 'data-testid="teams-tab-players"', 'aria-selected="false"'), text("Players"), tag("div", 'role="tabpanel"', "hidden"), "<p>the values</p>"],
  },
  {
    name: "Board + BoardCard",
    element: () =>
      createElement(ui.Board, {
        ...tid("teams-board"),
        label: "Teams by status",
        columns: [
          { id: "open", label: "open", tone: "info", count: 1, testId: "teams-column-open", children: createElement(ui.BoardCard, { ...tid("teams-card-t1"), title: "Rovers", href: "/ui/teams/t1", meta: "Coach: Ann", actions: createElement(ui.Button, { ...tid("teams-move-t1-close"), children: "Move to closed" }) }) },
          { id: "closed", label: "closed", tone: "success", count: 0, testId: "teams-column-closed", empty: "No teams here", children: null },
        ],
      }),
    expect: ['data-testid="teams-board"', /<section\\b[^>]*data-testid="teams-column-open"/, /<h2\\b[^>]*>(<[^>]+>)*open/, tag("article", 'data-testid="teams-card-t1"'), '<a href="/ui/teams/t1"', text("Rovers"), tag("button", 'data-testid="teams-move-t1-close"'), text("Move to closed"), text("No teams here")],
  },
  {
    name: "StatGrid + StatCard",
    element: () =>
      createElement(ui.StatGrid, {
        ...tid("home-counts"),
        label: "Row counts",
        children: createElement(ui.StatCard, { ...tid("home-count-teams"), label: "Teams", href: "/ui/teams", value: createElement("span", tid("home-count-teams-value"), 4), children: createElement(ui.Badge, { tone: "info", children: "open 4" }) }),
      }),
    expect: ['data-testid="home-counts"', 'data-testid="home-count-teams"', tag("a", 'href="/ui/teams"'), text("Teams"), '<span data-testid="home-count-teams-value">4</span>', text("open 4")],
  },
  {
    name: "Toaster",
    element: () => createElement(ui.Toaster, { onDismiss: noop, toasts: [{ id: "t1", tone: "success", message: "Team “Rovers” created." }] }),
    expect: [tag("div", 'role="status"'), 'aria-live="polite"', 'data-testid="toast"', "Team “Rovers” created.", tag("button", 'data-testid="toast-dismiss"')],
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
  for (const k of ["UiProvider", "Shell", "ModeControl", "PageTransition", "PageHeader", "Button", "Table", "Badge", "Skeleton", "EmptyState", "Alert", "FilterBar", "Pagination", "Form", "InlineForm", "TextField", "TextArea", "Checkbox", "SelectField", "DescriptionList", "ConfirmDialog", "Breadcrumbs", "Sheet", "Tabs", "Board", "BoardCard", "StatGrid", "StatCard", "Toaster"])
    assert.equal(typeof ui[k], "function", k);
});

test(${q(`${options.kit}: the Shell has exactly one Main landmark, links that keep their names, and the phone drawer's menu button`)}, () => {
  const html = renderToStaticMarkup(
    createElement(ui.UiProvider, {
      children: createElement(ui.Shell, {
        brand: ${q(name)},
        layout: "sidebar",
        nav: { items: RESOURCES.map((r, i) => ({ current: i === 0, href: r.href, label: r.label, testId: \`nav-\${r.path}\` })) },
        toolbar: null,
        children: createElement("p", null, "page"),
      }),
    }),
  );
  assert.equal(html.match(/<nav\\b[^>]*aria-label="Main"/g)?.length, 1, html);
  assert.equal(html.match(/<nav\\b/g)?.length, 1, "no other <nav> in the shell");
  assert.equal(html.match(/<a\\b[^>]*aria-current="page"/g)?.length, 1, "one current link");
  assert.equal(html.match(/data-testid="nav-menu-button"/g)?.length, 1, "one menu button");
  // A link's accessible name is its label in every state: the label is text inside the link, never display:none inline.
  for (const r of RESOURCES) assert.match(html, new RegExp(\`<a\\\\b[^>]*data-testid="nav-\${r.path}"[^>]*>(?:(?!</a>).)*\${r.label}\`), r.path);
  assert.ok(!/<a\\b[^>]*style="[^"]*display:\\s*none/.test(html), "no link is hidden inline");
});

test(${q(`${options.kit}: the top bar layout has one Main landmark across the top, no collapse toggle, and the same menu button and links`)}, () => {
  const html = renderToStaticMarkup(
    createElement(ui.UiProvider, {
      children: createElement(ui.Shell, {
        brand: ${q(name)},
        layout: "topbar",
        nav: { items: RESOURCES.map((r, i) => ({ current: i === 0, href: r.href, label: r.label, testId: \`nav-\${r.path}\` })) },
        toolbar: createElement(ui.ModeControl),
        children: createElement("p", null, "page"),
      }),
    }),
  );
  assert.equal(html.match(/<nav\\b[^>]*aria-label="Main"/g)?.length, 1, html);
  assert.equal(html.match(/<nav\\b/g)?.length, 1, "no other <nav> in the shell");
  assert.equal(html.match(/<a\\b[^>]*aria-current="page"/g)?.length, 1, "one current link");
  assert.ok(!html.includes("nav-collapse-toggle"), "a top bar has no side panel to fold");
  assert.equal(html.match(/data-testid="nav-menu-button"/g)?.length, 1, "one menu button, for the phone");
  assert.match(html, /<main\\b/);
  for (const r of RESOURCES) assert.match(html, new RegExp(\`<a\\\\b[^>]*data-testid="nav-\${r.path}"[^>]*>(?:(?!</a>).)*\${r.label}\`), r.path);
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
 * The UI's own files, whatever backend hosts them: no package.json, tsconfig.json or anything under src/server/ (the
 * host's, WebHost in host.ts). Paths are relative to the app. A spec's `checks` go to the stepper site as workflows;
 * the judge's and the driver's reference sites never pass any.
 */
export function renderUi(model: ApiModel, name: string, checks: Check[] = [], ui?: Partial<UiOptions>): Map<string, string> {
  const options = uiOptions(ui);
  const resolved = resolveUi(options, model);
  const files = new Map<string, string>();
  files.set("tsconfig.web.json", json(TSCONFIG_WEB));
  files.set("vite.config.ts", viteConfig(options, HEADER));
  files.set("src/web/index.html", indexHtml(name));
  files.set("src/web/main.tsx", mainTsx(name, model.auth?.roles, model.auth?.providers !== undefined, hasWorkspaces(model)));
  files.set("src/web/routes.tsx", renderRoutes(model));
  for (const r of model.resources) files.set(`src/web/${kebab(r.name)}.tsx`, renderResourcePage(r, model));
  files.set("ui-pages.json", json(uiPages(model, resolved.home)));
  files.set("test/ui-components.test.ts", componentTest(model, name, options));
  for (const [path, text] of kitFiles(options.kit)) files.set(path, text);
  files.set("src/web/ui/theme.ts", themeTs(options, resolved));
  files.set("src/web/ui/icons.ts", iconsTs(iconNamesOf(model)));
  files.set("src/web/ui/theme.css", themeCss(themeById(options.theme)!));
  for (const [path, text] of renderStepperSite(model, name, checks, resolved)) files.set(path, text);
  for (const [from, to] of RUNTIME_FOLDERS) {
    for (const f of readdirSync(join(RUNTIME_DIR, from)).filter((n) => n.endsWith(".ts") || n.endsWith(".tsx") || n.endsWith(".css")).sort()) {
      if (HOSTED_RUNTIME_FILES.includes(`${from}/${f}`)) continue;
      const path = `${to}/${f}`;
      if (files.has(path)) throw new Error(`web-runtime/${from}/${f} would overwrite the generated ${path}`);
      files.set(path, readFileSync(join(RUNTIME_DIR, from, f), "utf8"));
    }
  }
  if (model.auth?.providers !== undefined)
    for (const f of ["session.ts", "sign-in-page.tsx"]) files.set(`src/web/runtime/${f}`, readFileSync(join(RUNTIME_DIR, "optional", f), "utf8"));
  const extra = [...(hasWorkspaces(model) ? ["workspaces-page.tsx"] : []), ...(hasWorkspaces(model) || model.audit ? ["workspaces.ts"] : []), ...(model.audit ? ["history.tsx"] : [])];
  for (const f of extra) files.set(`src/web/runtime/${f}`, readFileSync(join(RUNTIME_DIR, "optional", f), "utf8"));
  return files;
}

/**
 * Every file a TypeScript `--ui <name>` app adds to renderBackend(model) or replaces there: renderUi's files with the
 * TypeScript backend's host composed over them. The one place src/web/ reaches into src/backend/ (ticket 07's A).
 */
export function renderWeb(model: ApiModel, name: string, checks: Check[] = [], ui?: Partial<UiOptions>): Map<string, string> {
  const files = renderUi(model, name, checks, ui);
  for (const [path, text] of TYPESCRIPT_WEB_HOST.compose(model, { name, files, packages: uiPackages(ui) })) files.set(path, text);
  return files;
}
