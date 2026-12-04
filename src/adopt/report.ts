// adopt-report.md: every table, column, route and constraint, mapped or not, with the reason. The five sections that
// need a person's eyes come first; the plain mapping is last.
import type { ApiSpec } from "../http/spec";
import type { ReportEntry, ReportLevel } from "./types";

const SECTIONS: { level: ReportLevel; title: string; lead: string }[] = [
  { level: "refused", title: "Refused", lead: "Left out entirely. Nothing was made from these." },
  { level: "unmapped", title: "Not adopted", lead: "Left out of the spec. The source keeps them; the generator will not know about them." },
  { level: "guess", title: "Guesses to confirm", lead: "Mapped, but from a name, a default or a type that may not mean what it looks like. Read each one." },
  { level: "pending", title: "Held back until the generator supports them", lead: "Mapped correctly, but the spec key does not exist yet, so spec.json leaves it out and spec.extended.json keeps it." },
  { level: "info", title: "Notes", lead: "Nothing is lost; listed so nothing is silent." },
  { level: "mapped", title: "Mapped", lead: "Adopted as written." },
];

export function renderReport(report: ReportEntry[], source: string, spec: ApiSpec, errors: string[]): string {
  const count = (l: ReportLevel): number => report.filter((r) => r.level === l).length;
  const out: string[] = [`# Adoption report`, ``, `Source: \`${source}\``, ``];
  out.push(
    `${spec.resources.length} resource${spec.resources.length === 1 ? "" : "s"} adopted (${spec.resources.map((r) => r.name).join(", ") || "none"}).`,
    `Refused ${count("refused")}, not adopted ${count("unmapped")}, to confirm ${count("guess")}, held back ${count("pending")}.`,
    ``,
  );
  if (errors.length) {
    out.push(`## The spec does not validate`, ``, `spec.json was not written as a build input: the generator's own validators refuse it.`, ``, ...errors.map((e) => `- ${e}`), ``);
  }
  for (const s of SECTIONS) {
    const rows = report.filter((r) => r.level === s.level);
    if (rows.length === 0) continue;
    out.push(`## ${s.title} (${rows.length})`, ``, s.lead, ``);
    for (const r of rows) out.push(`- \`${r.where}\`: ${r.message}`);
    out.push(``);
  }
  return `${out.join("\n")}\n`;
}
