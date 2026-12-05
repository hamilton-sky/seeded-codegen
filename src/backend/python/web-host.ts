// The Python backend's web host: what a --ui app adds to, or replaces in, the Python app's files to serve the UI from
// FastAPI. package.json gets the Python `start`, the UI's packages and the packages its type sources need;
// pyproject.toml leaves stepper-site/ to the stepper; server/web.py serves dist/web and tests/test_web.py tests that;
// and the zod and drizzle files the pages import their schemas and row types from are rendered as the TypeScript app
// has them (python-backend spec.md § Decisions, "The UI keeps its TypeScript type sources"). The UI's own files are
// renderUi's (src/web/render.ts).
import { readFileSync } from "node:fs";
import { hasWorkspaces, type ApiModel } from "../../model/api-model";
import { join } from "node:path";
import { repoAsset } from "../../shared/assets";
import type { WebHost } from "../../web/host";
import { kebab } from "../names";
import { PACKAGE as TS_PACKAGE } from "../render";
import { usesRuntimeKinds } from "../../model/field-kinds";
import { renderDrizzle } from "../render-drizzle";
import { renderZod } from "../render-zod";
import { renderPytestWeb } from "./render-pytest";

const RUNTIME_DIR = repoAsset("python-runtime");
/** The TypeScript backend's runtime: its columns.ts is the UI's src/db/columns.ts, which the drizzle schemas import. */
const BACKEND_RUNTIME_DIR = repoAsset("backend-runtime");

const json = (value: unknown): string => `${JSON.stringify(value, null, 2)}\n`;
const sorted = (o: Record<string, string>): Record<string, string> => Object.fromEntries(Object.entries(o).sort(([a], [b]) => a.localeCompare(b)));
const pick = (o: Record<string, string>, names: readonly string[]): Record<string, string> =>
  Object.fromEntries(
    names.map((n) => {
      const version = o[n];
      if (version === undefined) throw new Error(`the TypeScript app's package.json has no ${n} to give the Python UI's type sources`);
      return [n, version];
    }),
  );

/**
 * What the type sources and the web typecheck need besides the UI's own packages, at the TypeScript app's versions:
 * zod and drizzle-orm (the pages' schemas and row types), TypeScript and Node's types (tsc -p tsconfig.web.json).
 */
const TYPE_SOURCE_PACKAGES = {
  dependencies: pick(TS_PACKAGE.dependencies, ["drizzle-orm", "zod"]),
  devDependencies: pick(TS_PACKAGE.devDependencies, ["@types/node", "typescript"]),
};

/** The Python app's own files a --ui app replaces: its package.json and its pyproject.toml. */
export const PYTHON_HOST_REPLACES: ReadonlySet<string> = new Set(["package.json", "pyproject.toml"]);

/** What the host is given of the Python app it adds to: python/render.ts's package.json and pyproject.toml. */
export type PythonApp = { package: { name: string; private: boolean; scripts: Record<string, string> }; pyproject: (model: ApiModel) => string };

/**
 * The Python host for `app`. Its compose returns the two files it replaces (PYTHON_HOST_REPLACES) and the ones it adds;
 * an added file that would overwrite another of its own or one of renderUi's throws, as renderPythonBackend's guards
 * did. Whoever merges it into the Python app's files refuses an added file the app already has.
 */
export function pythonWebHost(app: PythonApp): WebHost {
  return {
    compose(model, { files: ui, packages }) {
      const files = new Map<string, string>();
      files.set(
        "package.json",
        json({
          name: app.package.name,
          private: app.package.private,
          type: TS_PACKAGE.type,
          scripts: { ...app.package.scripts, ...packages.scripts },
          dependencies: sorted({ ...TYPE_SOURCE_PACKAGES.dependencies, ...packages.dependencies }),
          devDependencies: sorted({ ...TYPE_SOURCE_PACKAGES.devDependencies, ...packages.devDependencies }),
        }),
      );
      // stepper-site/ is the stepper's code, installed into a stepper checkout and checked there, as in the TypeScript app.
      const exclude = `extend-exclude = ["migrations/versions"]`;
      const pyproject = app.pyproject(model);
      if (!pyproject.includes(exclude)) throw new Error(`the Python app's pyproject.toml has no ${exclude} line to add stepper-site to`);
      files.set("pyproject.toml", pyproject.replace(exclude, `extend-exclude = ["migrations/versions", "stepper-site"]`));
      const add = (path: string, text: string, from: string): void => {
        if (files.has(path) || ui.has(path)) throw new Error(`${from} would overwrite the generated ${path}`);
        files.set(path, text);
      };
      add("server/web.py", readFileSync(join(RUNTIME_DIR, "optional", "web.py"), "utf8"), "python-runtime/optional/web.py");
      add("tests/test_web.py", renderPytestWeb(model), "the UI's serving tests");
      for (const r of model.resources) {
        add(`src/shared/${kebab(r.name)}.ts`, renderZod(r, model), "renderZod");
        add(`src/db/${kebab(r.name)}-schema.ts`, renderDrizzle(r, model), "renderDrizzle");
      }
      add("src/db/columns.ts", readFileSync(join(BACKEND_RUNTIME_DIR, "columns.ts"), "utf8"), "backend-runtime/columns.ts");
      // With workspaces each drizzle schema refers to the workspace table, which refers to the user and session tables.
      if (hasWorkspaces(model)) {
        add("src/db/auth-schema.ts", readFileSync(join(BACKEND_RUNTIME_DIR, "optional", "auth-schema.ts"), "utf8"), "backend-runtime/optional/auth-schema.ts");
        add("src/db/workspace-schema.ts", readFileSync(join(BACKEND_RUNTIME_DIR, "optional", "workspace-schema.ts"), "utf8"), "backend-runtime/optional/workspace-schema.ts");
      }
      // The zod schemas and the drizzle row types of the kinds beyond text, number and date import these two.
      if (usesRuntimeKinds(model)) {
        add("src/shared/kinds.ts", readFileSync(join(BACKEND_RUNTIME_DIR, "optional", "kinds.ts"), "utf8"), "backend-runtime/optional/kinds.ts");
        add("src/db/column-types.ts", readFileSync(join(BACKEND_RUNTIME_DIR, "optional", "column-types.ts"), "utf8"), "backend-runtime/optional/column-types.ts");
      }
      return files;
    },
  };
}
