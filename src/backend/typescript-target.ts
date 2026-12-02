// The TypeScript backend as a target: Express + Drizzle + zod (render.ts), with --ui the UI merged over it
// (src/web/render.ts renderWeb), *.custom.ts custom files and the npm / drizzle-kit / tsc / node --test gate.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { SPEC_FEATURES } from "../model/features";
import { renderWeb } from "../web/render";
import { renderBackend } from "./render";
import { customExportProblems, renderCustomStubs } from "./render-custom";
import { type BackendTarget, type GateContext, gateFailure, gateStep } from "./target";

/**
 * The gate (spec.md § Story 4 keeps today's steps and order): a custom file exporting a function the spec never calls
 * is refused first (a rule that never runs), then npm install, drizzle-kit, strict tsc, with --ui tsc for the web code
 * and vite build, and the generated tests on an in-memory database.
 */
function gate({ outDir, ui, model, run }: GateContext): ReturnType<BackendTarget["gate"]> {
  const mismatches = customExportProblems(model, (path) => {
    try {
      return readFileSync(join(outDir, path), "utf8");
    } catch {
      return null; // not written (yet): nothing to check
    }
  });
  if (mismatches.length) return gateFailure("custom exports", mismatches.map((m) => `- ${m}`).join("\n"));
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
  for (const [step, command, args, env] of steps) {
    const failed = gateStep(run, outDir, step, command, args, env);
    if (failed) return failed;
  }
  const n = model.resources.length;
  return {
    ok: true,
    value: {
      okLine:
        ui !== undefined
          ? `ok: ${n} resources, UI "${ui}" built, strict tsc clean (server and web), generated tests passed -> ${outDir}`
          : `ok: ${n} resources, strict tsc clean, generated tests passed -> ${outDir}`,
    },
  };
}

export const TYPESCRIPT_TARGET: BackendTarget = {
  id: "typescript",
  label: "TypeScript",
  supports: new Set(SPEC_FEATURES),
  render(model, { ui, checks, uiOptions }) {
    const files = renderBackend(model);
    if (ui !== undefined) for (const [path, text] of renderWeb(model, ui, checks, uiOptions)) files.set(path, text);
    return files;
  },
  stubs: (model) => renderCustomStubs(model),
  isCustomFile: (path) => path.endsWith(".custom.ts"),
  customPattern: "*.custom.ts",
  sourceExtensions: [".ts"],
  customDirs: ["src/server"],
  ignored: { dirs: ["node_modules", "dist", "drizzle", ".git"], paths: [], files: ["package-lock.json"], anyDepthDirs: [], suffixes: [".tsbuildinfo"] },
  gate,
};
