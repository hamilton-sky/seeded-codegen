// Makes the generated Python tests hook-aware (WP1.5), as ../hook-tests.ts does for the TypeScript ones: the tests
// whose request a before-hook may refuse go through accepted(), which reports a 4xx { error } answer with
// pytest.skip("hook refused: ..."), and a state-machine test whose starting state a hook has changed is skipped.
// A spec without hooks passes through unchanged.
import type { ApiModel, ModelResource } from "../../model/api-model";
import { hookMaySet, mayBeRefused } from "../../model/hook-sets";
import { pyStr } from "./names";

const DEF = /^def (test_\w+)\(/;
const stateField = (r: ModelResource) => r.serverFields.find((f) => f.server === "state");

function usesStart(r: ModelResource, body: string[]): boolean {
  const text = body.join("\n");
  return r.sm !== undefined && (text.includes(`[${pyStr(r.sm.field)}]`) || r.sm.transitions.some((t) => text.includes(`/${t.name}"`) || text.includes(`/${t.name}'`)));
}

function acceptStatuses(line: string): string {
  // A refusal a test expects (a 4xx and the message or field it names) is as open to an earlier hook's refusal as a 201 is.
  const a = /^(\s*)assert r\.status == (20[014]|4\d\d), r\.body$/.exec(line);
  if (a) return `${a[1]}accepted(r, ${a[2]})`;
  const m = /^(\s*)assert r\.body(?:\[("error"|"field")\]|\.get\(("error"|"field")\)) == (.*)$/.exec(line);
  if (m) return `${m[1]}refused_with(r, ${m[2] ?? m[3]}, ${m[4]})`;
  const b = /^(\s*)assert (call\(.*\))\.status == (20[014])$/.exec(line);
  if (b) return `${b[1]}accepted(${b[2]}, ${b[3]})`;
  return line;
}

/** `lines` are the resource tests, each `def test_…`, then its docstring (the title) and its body at four spaces. */
export function hookAwarePy(lines: string[], model: ApiModel): { lines: string[]; tolerant: string[] } {
  const out: string[] = [];
  const tolerant: string[] = [];
  for (let i = 0; i < lines.length; i++) {
    const def = DEF.exec(lines[i]!);
    if (!def) {
      out.push(lines[i]!);
      continue;
    }
    let end = i + 1;
    while (end < lines.length && !DEF.test(lines[end]!)) end++;
    // The blank lines before the next test belong to no body.
    let last = end;
    while (last > i + 1 && lines[last - 1] === "") last--;
    const title = JSON.parse(lines[i + 1]!.trim()) as string;
    const body = lines.slice(i + 2, last);
    const r = model.resources.find((x) => title.startsWith(`${x.name}: `));
    const tol = r !== undefined && mayBeRefused(model, r) && body.some((l) => /= (make|input)_|post\(|\.status == 20[014]/.test(l));
    const sf = r && stateField(r);
    const premise = r !== undefined && sf !== undefined && hookMaySet(r, sf) && usesStart(r, body);
    if (r === undefined || (!tol && !premise)) {
      out.push(...lines.slice(i, end));
      i = end - 1;
      continue;
    }
    let next = tol ? body.map((l) => acceptStatuses(l)) : [...body];
    if (premise) {
      const at = next.findIndex((l) => /^\s*row = make_\w+\(client\)$/.test(l));
      if (at >= 0) {
        const f = sf!.name;
        next = [
          ...next.slice(0, at + 1),
          `    if row[${pyStr(f)}] != ${pyStr(r.sm!.initial)}:`,
          `        pytest.skip(f"a hook set ${f} to {row[${pyStr(f)}]}, so this test's starting state does not hold")`,
          ...next.slice(at + 1),
        ];
      }
    }
    if (tol) tolerant.push(def[1]!);
    out.push(...lines.slice(i, i + 2), ...next, ...lines.slice(last, end));
    i = end - 1;
  }
  return { lines: out, tolerant };
}

/** The helpers the tolerant tests call: the HOOK_TOLERANT set (test function names) and accepted(). */
export function hookHelpersPy(tolerant: string[]): string[] {
  return [
    ``,
    ``,
    `#: The tests a before-hook may legitimately refuse: with a 4xx {error} answer they report "skipped", they do not fail.`,
    `HOOK_TOLERANT = {`,
    ...tolerant.map((t) => `    ${pyStr(t)},`),
    `}`,
    ``,
    ``,
    `def accepted(r: Reply, want: int) -> None:`,
    `    """The answer must be \`want\`; in a tolerant test a before-hook may instead refuse with a 4xx and {error}."""`,
    `    current = os.environ.get("PYTEST_CURRENT_TEST", "").split("::")[-1].split(" ")[0]`,
    `    error = r.body.get("error") if isinstance(r.body, dict) else None`,
    `    if r.status != want and current in HOOK_TOLERANT and 400 <= r.status < 500 and isinstance(error, str):`,
    `        pytest.skip(f"hook refused: {error}")`,
    `    assert r.status == want, r.body`,
    ``,
    ``,
    `def refused_with(r: Reply, key: str, want: object) -> None:`,
    `    """The refusal's \`error\` or \`field\` must be \`want\`; in a tolerant test a before-hook may have refused first, with its own words."""`,
    `    current = os.environ.get("PYTEST_CURRENT_TEST", "").split("::")[-1].split(" ")[0]`,
    `    body = r.body if isinstance(r.body, dict) else {}`,
    `    error = body.get("error")`,
    `    if body.get(key) != want and current in HOOK_TOLERANT and 400 <= r.status < 500 and isinstance(error, str):`,
    `        pytest.skip(f"hook refused: {error}")`,
    `    assert body.get(key) == want, r.body`,
  ];
}
