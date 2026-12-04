// renderBackend(model): every file of a generated house-stack app (Express + zod + drizzle on PGlite), except
// drizzle/ (written by drizzle-kit in the app) and node_modules/. Paths are relative to the app folder.
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { ApiModel } from "../model/api-model";
import { usesRuntimeKinds } from "../model/field-kinds";
import { numberRule } from "../model/rules";
import { repoAsset } from "../shared/assets";
import { usesFiles } from "../model/files";
import { kebab } from "./names";
import { renderDbMessages, renderDrizzle, renderSchemaIndex } from "./render-drizzle";
import { renderApp, renderRouter } from "./render-express";
import { renderJobs, renderMain, renderWebhooks } from "./render-jobs";
import { renderTests } from "./render-tests";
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

export function renderBackend(model: ApiModel): Map<string, string> {
  const files = new Map<string, string>();
  files.set("package.json", json(PACKAGE));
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
