// The finish gate's contracts (implementation-plan WP2.0): what a run of the finished app is reported as.
// A Failure says who can fix it. `spec` is the only owner the spec agent is sent back to: the generator's own bugs
// and a person's custom code are reported and recorded, never retried by an agent that cannot change them.

/** Where the failure came from: a spec `checks` workflow, the generated smoke workflow, a layout probe, an accessibility probe, or the gate not getting to look. */
export type FailureKind = "check" | "workflow" | "probe" | "a11y" | "boot";

/** Who can fix it: a change to the spec, a change to the generator (a bug), or a person's custom code. */
export type FailureOwner = "spec" | "generator" | "custom";

export interface Failure {
  kind: FailureKind;
  owner: FailureOwner;
  /** The page it was seen on, for example `projects-list`. */
  page?: string;
  /** The cell it was seen in, for example `panel-frame-ui/default phone dark`. */
  cell?: string;
  /** The failing step of a workflow: `<n> "<description>" (<action>)`. */
  step?: string;
  message: string;
  /** What to change, for a failure a spec change can fix. */
  hint?: string;
  /** The book chapter that says how (`codegen book <id>`), with a hint. */
  chapter?: string;
  /** The PNG that shows it (an absolute path). */
  screenshot?: string;
}

export interface FinishReport {
  ok: boolean;
  /** The number of the gate run this report is (1 for the first, 2 after the first fix round, ...). */
  rounds: number;
  failures: Failure[];
}

export const OWNERS: readonly FailureOwner[] = ["spec", "generator", "custom"];

/** How many failures each owner has. */
export function countByOwner(failures: readonly Failure[]): Record<FailureOwner, number> {
  const n: Record<FailureOwner, number> = { spec: 0, generator: 0, custom: 0 };
  for (const f of failures) n[f.owner]++;
  return n;
}

/** The failures the spec agent can be sent back to fix: nothing else is ever sent. */
export const specOwned = (report: Pick<FinishReport, "failures">): Failure[] => report.failures.filter((f) => f.owner === "spec");

/** The report as terminal lines: a verdict, then one line per failure, spec-owned first. */
export function reportLines(report: FinishReport): string[] {
  const n = countByOwner(report.failures);
  const head = report.ok
    ? "finish gate: ok"
    : `finish gate: ${report.failures.length} failure(s): ${n.spec} spec, ${n.generator} generator, ${n.custom} custom`;
  const order = (f: Failure): number => OWNERS.indexOf(f.owner);
  const lines = [...report.failures].sort((a, b) => order(a) - order(b)).flatMap((f) => {
    const where = [f.page, f.cell, f.step].filter(Boolean).join(" | ");
    const head = `- [${f.owner}/${f.kind}]${where ? ` ${where}:` : ""} ${f.message}`;
    return f.hint ? [head, `    fix: ${f.hint}${f.chapter ? ` (book ${f.chapter})` : ""}`] : [head];
  });
  return [head, ...lines];
}
