// What a target is built with, for both arms of the phase 4 trial: its backend (target.json "backend", TypeScript when
// it names none), its UI kit (the reference spec's `ui.kit`, panel-frame-ui when it names none), the house-stack brief
// for that backend, and, for a kit other than panel-frame-ui, a note that swaps it in for the brief's panel-frame-ui.
// The judge reads the same two facts (judge.mjs readTarget), so both arms are told what they are judged on.
// Needs `npm run build` (the kit's packages come from the compiled dist/web/kits.js).
import { existsSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const REPO = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");
const HOUSE = { typescript: "HOUSE-STACK.md", python: "HOUSE-STACK-PYTHON.md" };

/** { backend, kit, houseFile, house, kitNote } for targets/<target>/; kitNote is "" for panel-frame-ui. */
export function targetStack(target) {
  const dir = join(REPO, "targets", target);
  const t = JSON.parse(readFileSync(join(dir, "target.json"), "utf8"));
  const backend = t.backend ?? "typescript";
  if (!Object.hasOwn(HOUSE, backend)) throw new Error(`targets/${target}/target.json: "backend" must be "typescript" or "python"`);
  const specFile = existsSync(join(dir, "spec.json")) ? join(dir, "spec.json") : join(REPO, t.spec);
  const kit = JSON.parse(readFileSync(specFile, "utf8"))?.ui?.kit ?? "panel-frame-ui";
  const houseFile = HOUSE[backend];
  return { backend, kit, houseFile, house: readFileSync(join(REPO, "trial", "phase4", houseFile), "utf8"), kitNote: kitNote(kit) };
}

/** For a kit other than panel-frame-ui: which packages replace it, at which versions, and what stays the same. */
export function kitNote(kit) {
  if (kit === "panel-frame-ui") return "";
  const { KITS } = createRequire(import.meta.url)(join(REPO, "dist", "web", "kits.js"));
  const k = KITS[kit];
  if (!k) throw new Error(`unknown UI kit ${JSON.stringify(kit)}`);
  const list = (deps) => Object.entries(deps).map(([n, v]) => `\`${n}\` ${v}`).join(", ");
  const name = kit === "mui" ? "Material UI (MUI)" : "shadcn-style components on Tailwind CSS";
  return [
    `## The UI kit of this app`,
    ``,
    `This app's UI uses ${name} instead of panel-frame-ui. Wherever the brief above says panel-frame-ui, use it instead:`,
    `add ${list(k.dependencies)}${Object.keys(k.devDependencies).length ? ` and, as dev dependencies, ${list(k.devDependencies)}` : ""}`,
    `at exactly these versions, and leave out panel-frame-ui and its tarball. The judge checks that \`package.json\``,
    `names ${kit === "mui" ? "`@mui/material`" : "`tailwindcss`"}. Everything else stays as the brief and the UI contract say: the`,
    `same pages, routes, \`data-testid\`s, labels and light and dark themes.`,
  ].join("\n");
}
