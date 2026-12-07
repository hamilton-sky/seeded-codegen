// The TypeScript backend as a target: Express + Drizzle + zod (render.ts), with --ui the UI's files (src/web/render.ts
// renderUi) and its web host's (typescript-web-host.ts) merged over it, *.custom.ts custom files and the npm /
// drizzle-kit / tsc / node --test gate.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { SPEC_FEATURES } from "../model/features";
import { uiPackages } from "../web/packages";
import { renderUi } from "../web/render";
import { writeMigrations } from "../migrate/drizzle";
import { renderBackend } from "./render";
import { customExportProblems, renderCustomStubs } from "./render-custom";
import { type BackendTarget, type GateContext, gateFailure, gateStepOrWarn } from "./target";
import { TYPESCRIPT_WEB_HOST } from "./typescript-web-host";

/**
 * The gate (spec.md § Story 4 keeps today's steps and order): a custom file exporting a function the spec never calls
 * is refused first (a rule that never runs), then npm install, drizzle-kit, strict tsc, with --ui tsc for the web code
 * and vite build, and the generated tests on an in-memory database.
 */
function gate({ outDir, ui, model, run, lenient = false }: GateContext): ReturnType<BackendTarget["gate"]> {
  const mismatches = customExportProblems(model, (path) => {
    try {
      return readFileSync(join(outDir, path), "utf8");
    } catch {
      return null; // not written (yet): nothing to check
    }
  });
  if (mismatches.length && !lenient) return gateFailure("custom exports", mismatches.map((m) => `- ${m}`).join("\n"));
  const tsc = join(outDir, "node_modules", ".bin", "tsc");
  const { PGLITE_DATA_DIR: _dataDir, ...testEnv } = process.env; // the generated tests always use an in-memory database
  const steps: [string, string, string[], NodeJS.ProcessEnv?][] = [
    ["npm install", "npm", ["install", "--no-audit", "--no-fund"]],
    ["drizzle-kit", "npm", ["run", "db:generate"]],
    ["tsc", tsc, ["-p", "tsconfig.json"]],
    ...(ui !== undefined
      ? ([
          ["tsc (web)", tsc, ["-p", "tsconfig.web.json"]],
          ["vite build", "npm", ["run", "build"]],
        ] as [string, string, string[]][])
      : []),
    ["generated tests", process.execPath, ["--test", "test/**/*.test.ts"], testEnv],
  ];
  const warnings: string[] = lenient ? mismatches.map((m) => `warning (custom exports): ${m}`) : [];
  for (const [step, command, args, env] of steps) {
    const failed = gateStepOrWarn(lenient, warnings, run, outDir, step, command, args, env);
    if (failed) return failed;
  }
  const n = model.resources.length;
  return {
    ok: true,
    value: {
      okLine: lenient
        ? `ok (scaffold): ${n} resources, ${ui !== undefined ? `UI "${ui}" built, ` : ""}generated tests passed, ${warnings.length} warning(s) -> ${outDir}`
        : ui !== undefined
          ? `ok: ${n} resources, UI "${ui}" built, strict tsc clean (server and web), generated tests passed -> ${outDir}`
          : `ok: ${n} resources, strict tsc clean, generated tests passed -> ${outDir}`,
      ...(warnings.length ? { warnings } : {}),
    },
  };
}

export const TYPESCRIPT_TARGET: BackendTarget = {
  id: "typescript",
  label: "TypeScript",
  supports: new Set(SPEC_FEATURES),
  render(model, { ui, checks, uiOptions }) {
    const files = renderBackend(model);
    if (ui === undefined) return files;
    const web = renderUi(model, ui, checks, uiOptions);
    for (const [path, text] of web) files.set(path, text);
    for (const [path, text] of TYPESCRIPT_WEB_HOST.compose(model, { name: ui, files: web, packages: uiPackages(uiOptions) })) files.set(path, text);
    return files;
  },
  stubs: (model) => renderCustomStubs(model),
  isCustomFile: (path) => path.endsWith(".custom.ts") || path.endsWith(".custom.test.ts"),
  customPattern: "*.custom.ts",
  sourceExtensions: [".ts"],
  customDirs: ["src/server"],
  ignored: { dirs: ["node_modules", "dist", "drizzle", ".git", ".codegen"], paths: [], files: ["package-lock.json"], anyDepthDirs: [], suffixes: [".tsbuildinfo"] },
  gate,
  writeMigrations,
  migrationHistory: true,
  webHost: TYPESCRIPT_WEB_HOST,
};
