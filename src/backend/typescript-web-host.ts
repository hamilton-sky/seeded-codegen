// The TypeScript backend's web host: what a --ui app adds to, or replaces in, renderBackend(model) to serve the UI from
// Express. package.json gets the UI's packages and the two-step typecheck, tsconfig.json leaves the web code to
// tsconfig.web.json, app.ts and the app test are their `ui` variants, and the Express static serving and its test are
// copied from web-runtime/ as is. The UI's own files are renderUi's (src/web/render.ts).
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { repoAsset } from "../shared/assets";
import type { WebHost } from "../web/host";
import { packageFor, TSCONFIG } from "./render";
import { renderApp } from "./render-express";
import { renderTests } from "./render-tests";

/** web-runtime/'s Express serving and its test: [from, to], copied as is. */
const RUNTIME_DIR = repoAsset("web-runtime");
const RUNTIME_FILES: [string, string][] = [
  ["server/web.ts", "src/server/web.ts"],
  ["test/web-serve.test.ts", "test/web-serve.test.ts"],
];

/** An app with real sign-in needs its environment to start: the copied test starts it with the tests' (test/support/env.ts). */
function withTestEnv(text: string, login: boolean): string {
  if (!login) return text;
  const importLine = `import { createApp } from "../src/server/app.ts";\n`;
  if (!text.includes(importLine) || !text.includes("createApp(db)")) throw new Error("web-runtime/test/web-serve.test.ts no longer starts the app as typescript-web-host.ts's withTestEnv expects");
  return text.replace(importLine, `${importLine}import { testEnv } from "./support/env.ts";\n`).replaceAll("createApp(db)", "createApp(db, testEnv())");
}

const json = (value: unknown): string => `${JSON.stringify(value, null, 2)}\n`;
const sorted = (o: Record<string, string>): Record<string, string> => Object.fromEntries(Object.entries(o).sort(([a], [b]) => a.localeCompare(b)));

export const TYPESCRIPT_WEB_HOST: WebHost = {
  compose(model, { files: ui, packages }) {
    const files = new Map<string, string>();
    const PACKAGE = packageFor(model);
    files.set(
      "package.json",
      json({
        ...PACKAGE,
        scripts: { ...PACKAGE.scripts, ...packages.scripts, typecheck: "tsc -p tsconfig.json && tsc -p tsconfig.web.json" },
        dependencies: sorted({ ...PACKAGE.dependencies, ...packages.dependencies }),
        devDependencies: sorted({ ...PACKAGE.devDependencies, ...packages.devDependencies }),
      }),
    );
    files.set("tsconfig.json", json({ ...TSCONFIG, exclude: ["src/web"] }));
    files.set("src/server/app.ts", renderApp(model, { ui: true }));
    files.set("test/app.test.ts", renderTests(model, { ui: true }));
    for (const [from, to] of RUNTIME_FILES) {
      if (files.has(to) || ui.has(to)) throw new Error(`web-runtime/${from} would overwrite the generated ${to}`);
      files.set(to, withTestEnv(readFileSync(join(RUNTIME_DIR, from), "utf8"), model.auth?.providers !== undefined && to === "test/web-serve.test.ts"));
    }
    return files;
  },
};
