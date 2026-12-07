// The one-page map a scaffold build writes next to the app (`build --scaffold`): what the generator made, how to run
// the app and its tests, and the one rule that changes in scaffold mode: from here the code is the model's own.
// Deterministic (a function of the model and the file list), so two renders agree.
import type { ApiModel } from "../model/api-model";

export const SCAFFOLD_FILE = "SCAFFOLD.md";

type Run = { start: string; test: string; check: string };
const RUN: Record<string, Run> = {
  typescript: { start: "npm start", test: "npm test", check: "npm run typecheck" },
  python: { start: "see the \"Run\" lines in README or pyproject; usually `.venv/bin/python -m uvicorn server.main:app`", test: ".venv/bin/python -m pytest -q", check: ".venv/bin/python -m mypy && .venv/bin/python -m ruff check ." },
};

/** Files worth naming first, by what they hold: [label, matcher]. */
const GROUPS: [string, (path: string) => boolean][] = [
  ["Routes and rules", (p) => /(^|\/)(server|routers?)\//.test(p) && !/test/.test(p) && !p.startsWith("web") && !p.startsWith("src/web")],
  ["Database", (p) => /(^|\/)(db|migrations|drizzle)\//.test(p)],
  ["Web UI", (p) => /(^|\/)(web|stepper-site)\//.test(p)],
  ["Generated tests", (p) => /(^|\/)(test|tests)\//.test(p)],
];

/** The map: markdown, under a page long. */
export function scaffoldMap(model: ApiModel, backend: string, files: ReadonlyMap<string, string>, ui?: string): string {
  const run = RUN[backend] ?? RUN.typescript!;
  const paths = [...files.keys()].filter((p) => p !== SCAFFOLD_FILE).sort();
  const lines: string[] = [
    "# This app was scaffolded; the code is yours now",
    "",
    "The generator made the structure below from a spec, ran its own tests once, and stopped. **From here you own every file.**",
    "Edit any of them, add files, change the tests. Do not run the generator again: it would refuse, because the files differ from what it wrote.",
    "Lint and type errors are warnings in this mode; what counts is that the app starts and the tests pass.",
    "",
    "## Run",
    `- start: \`${run.start}\``,
    `- tests: \`${run.test}\``,
    `- types and style (optional, warnings only): \`${run.check}\``,
    "",
    "## What it already does",
    `Resources: ${model.resources.map((r) => `${r.name} (\`${r.path}\`)`).join(", ")}.`,
    "Each has list (filters, search, paging, sort), create, read, update and delete as the spec said, field limits and references",
    "checked with 400s, JSON errors under `error`, and sign-in from the `x-user-id` and `x-user-role` headers where the spec has `auth`.",
    "",
    "## What it does not do",
    "Business rules the spec could not say (overlaps, budgets, who may do what beyond roles, CSV, uploads) are yours to add.",
    "Write each as plain code in the router or a new file, then add a test for it and run the tests.",
    "",
    "## Where things are",
  ];
  for (const [label, match] of GROUPS) {
    const hit = paths.filter(match);
    if (hit.length) lines.push(`- ${label}: ${hit.slice(0, 12).map((p) => `\`${p}\``).join(", ")}${hit.length > 12 ? `, and ${hit.length - 12} more` : ""}`);
  }
  const stubs = paths.filter((p) => /\.custom\.(ts|py)$|_custom\.py$/.test(p));
  if (stubs.length) lines.push(`- Hook stubs the spec asked for: ${stubs.map((p) => `\`${p}\``).join(", ")} (plain files now; rewrite them freely)`);
  if (ui !== undefined) lines.push(`- The UI is built with panel-frame-ui (\`vendor/\`): reuse its components in new pages so the look stays one piece.`);
  lines.push("");
  return lines.join("\n");
}
