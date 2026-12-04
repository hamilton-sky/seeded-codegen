// renderBackend(model): every file of a generated house-stack app (Express + zod + drizzle on PGlite), except
// drizzle/ (written by drizzle-kit in the app) and node_modules/. Paths are relative to the app folder.
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { hasWorkspaces, type ApiModel } from "../model/api-model";
import { usesRuntimeKinds } from "../model/field-kinds";
import { numberRule } from "../model/rules";
import { repoAsset } from "../shared/assets";
import { usesFiles } from "../model/files";
import { kebab } from "./names";
import { renderDbMessages, renderDrizzle, renderSchemaIndex } from "./render-drizzle";
import { renderApp, renderRouter } from "./render-express";
import { renderJobs, renderMain, renderWebhooks } from "./render-jobs";
import { renderLoginTests, renderTestEnv } from "./render-login-tests";
import { renderTests } from "./render-tests";
import { renderAuditTests, renderScopeGuardTest, renderWorkspaceTests } from "./render-workspace-tests";
import { renderZod } from "./render-zod";

/** The hand-written runtime, copied as is: backend-runtime/ beside dist/ and src/. */
const RUNTIME_DIR = repoAsset("backend-runtime");

/** Runtime files that belong to the database layer; every other runtime file goes to src/server/. */
const DB_RUNTIME = new Set(["columns.ts", "client.ts"]);

export const PACKAGE = {
  name: "generated-backend",
  private: true,
  type: "module",
  scripts: {
    start: "node src/server/main.ts",
    test: 'node --test "test/**/*.test.ts"',
    typecheck: "tsc -p tsconfig.json",
    "db:generate": "drizzle-kit generate",
  },
  dependencies: { "@electric-sql/pglite": "0.6.1", "drizzle-orm": "0.45.4", express: "5.3.0", zod: "4.6.7" },
  devDependencies: { "@types/express": "5.0.6", "@types/node": "24.19.4", "drizzle-kit": "0.31.11", typescript: "5.9.3" },
};

export const TSCONFIG = {
  compilerOptions: {
    strict: true,
    noUncheckedIndexedAccess: true,
    target: "ES2022",
    module: "nodenext",
    moduleResolution: "nodenext",
    allowImportingTsExtensions: true,
    erasableSyntaxOnly: true,
    verbatimModuleSyntax: true,
    noEmit: true,
    skipLibCheck: true,
    types: ["node"],
  },
  include: ["src", "test", "drizzle.config.ts"],
};

const DRIZZLE_CONFIG = `import { defineConfig } from "drizzle-kit";

export default defineConfig({
  dialect: "postgresql",
  schema: "./src/db/schema.ts",
  out: "./drizzle",
});
`;

const json = (value: unknown): string => `${JSON.stringify(value, null, 2)}\n`;

/** What `auth.providers` adds to the app: Better Auth. */
export const LOGIN_DEPENDENCIES = { "better-auth": "1.7.29" };

/** The app's package.json: PACKAGE, with Better Auth when the spec has real sign-in. */
export function packageFor(model: ApiModel): typeof PACKAGE {
  if (!model.auth?.providers) return PACKAGE;
  return { ...PACKAGE, dependencies: Object.fromEntries(Object.entries({ ...PACKAGE.dependencies, ...LOGIN_DEPENDENCIES }).sort(([a], [b]) => a.localeCompare(b))) as typeof PACKAGE.dependencies };
}

/** main.ts for an app with real sign-in: a sign-in setup problem is a message and exit 1, not a stack trace. */
function loginMain(runtimeMain: string): string {
  const from = `const server = createApp(db).listen(port, () =>`;
  if (!runtimeMain.includes(from)) throw new Error("backend-runtime/main.ts no longer starts the server as render.ts's loginMain expects");
  const wrapped = runtimeMain.replace(
    from,
    `let app: ReturnType<typeof createApp>;\ntry {\n  app = createApp(db);\n} catch (e) {\n  console.error(\`cannot start: \${(e as Error).message}\`);\n  process.exit(1);\n}\nconst server = app.listen(port, () =>`,
  );
  return wrapped;
}

/** src/db/client.ts for an app with an audit log: after the migrations, the trigger that keeps the log append-only. */
function auditClient(runtimeClient: string): string {
  const from = `    await migrate(db, { migrationsFolder });\n`;
  const importFrom = `import { migrate } from "drizzle-orm/pglite/migrator";\n`;
  if (!runtimeClient.includes(from) || !runtimeClient.includes(importFrom)) throw new Error("backend-runtime/client.ts no longer migrates as render.ts's auditClient expects");
  return runtimeClient.replace(importFrom, `${importFrom}import { AUDIT_GUARD_SQL } from "./audit-schema.ts";\n`).replace(from, `${from}    await client.exec(AUDIT_GUARD_SQL);\n`);
}

export function renderBackend(model: ApiModel): Map<string, string> {
  const files = new Map<string, string>();
  files.set("package.json", json(packageFor(model)));
  files.set("tsconfig.json", json(TSCONFIG));
  files.set("drizzle.config.ts", DRIZZLE_CONFIG);
  for (const r of model.resources) {
    files.set(`src/shared/${kebab(r.name)}.ts`, renderZod(r, model));
    files.set(`src/db/${kebab(r.name)}-schema.ts`, renderDrizzle(r, model));
    files.set(`src/server/${kebab(r.name)}-router.ts`, renderRouter(r, model));
  }
  files.set("src/db/schema.ts", renderSchemaIndex(model));
  files.set("src/db/messages.ts", renderDbMessages(model));
  files.set("src/server/app.ts", renderApp(model));
  files.set("test/app.test.ts", renderTests(model));
  for (const f of readdirSync(RUNTIME_DIR).filter((n) => n.endsWith(".ts")).sort()) {
    const path = `${DB_RUNTIME.has(f) ? "src/db" : "src/server"}/${f}`;
    if (files.has(path)) throw new Error(`backend-runtime/${f} would overwrite the generated ${path}`);
    files.set(path, readFileSync(join(RUNTIME_DIR, f), "utf8"));
  }
  // Each optional runtime file only when something uses it, so an app without hooks, actions or business rules is what
  // it was before.
  const optional = (name: string, path: string): void => {
    if (files.has(path)) throw new Error(`backend-runtime/optional/${name} would overwrite the generated ${path}`);
    files.set(path, readFileSync(join(RUNTIME_DIR, "optional", name), "utf8"));
  };
  const routers = [...files].filter(([path]) => path.endsWith("-router.ts")).map(([, text]) => text);
  const webhooks = model.webhooks.length > 0;
  const jobs = model.jobs.length > 0 || webhooks;
  if (webhooks || routers.some((t) => t.includes(`from "./hooks.ts"`))) optional("hooks.ts", "src/server/hooks.ts");
  if (model.auth) optional("auth.ts", "src/server/auth.ts");
  // The value rules and the drizzle column types of the kinds beyond text, number and date, only for an app that has one.
  if (usesRuntimeKinds(model)) {
    optional("kinds.ts", "src/shared/kinds.ts");
    optional("column-types.ts", "src/db/column-types.ts");
  }
  if (usesFiles(model)) optional("files.ts", "src/server/files.ts");
  if (model.resources.some((r) => r.csv !== undefined)) optional("csv.ts", "src/server/csv.ts");
  // The data rules' runtime: the helpers a router imports, and the record numbers' counter table.
  if (routers.some((t) => t.includes(`from "./rules.ts"`))) optional("rules.ts", "src/server/rules.ts");
  if (model.resources.some((r) => numberRule(r))) {
    optional("numbers.ts", "src/server/numbers.ts");
    optional("number-sequences-schema.ts", "src/db/number-sequences-schema.ts");
  }
  if (model.auth?.providers) {
    optional("login.ts", "src/server/login.ts");
    optional("auth-schema.ts", "src/db/auth-schema.ts");
    optional("fake-oidc.ts", "test/support/fake-oidc.ts");
    files.set("test/support/env.ts", renderTestEnv(model));
    files.set("test/login.test.ts", renderLoginTests(model));
    files.set("src/server/main.ts", loginMain(files.get("src/server/main.ts")!));
  }
  if (hasWorkspaces(model)) {
    optional("workspace-schema.ts", "src/db/workspace-schema.ts");
    optional("workspaces.ts", "src/server/workspaces.ts");
    files.set("test/workspaces.test.ts", renderWorkspaceTests(model));
    files.set("test/workspace-scope.test.ts", renderScopeGuardTest(model));
  }
  if (model.audit) {
    optional("audit-schema.ts", "src/db/audit-schema.ts");
    optional("audit.ts", "src/server/audit.ts");
    files.set("src/db/client.ts", auditClient(files.get("src/db/client.ts")!));
    files.set("test/audit.test.ts", renderAuditTests(model));
  }
  if (webhooks) {
    optional("events.ts", "src/server/events.ts");
    optional("webhook-outbox-schema.ts", "src/db/webhook-outbox-schema.ts");
    files.set("src/server/webhooks.ts", renderWebhooks(model));
  }
  if (jobs) {
    optional("scheduler.ts", "src/server/scheduler.ts");
    files.set("src/server/jobs.ts", renderJobs(model));
    files.set("src/server/main.ts", renderMain(files.get("src/server/main.ts")!));
  }
  return files;
}
