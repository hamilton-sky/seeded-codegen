// Makes the generated TypeScript tests hook-aware (WP1.5). Run over the resource tests of test/app.test.ts, it
//  - lists in HOOK_TOLERANT the tests whose request a before-hook may refuse (a create, or any step that expects a
//    2xx, on a resource with a before-hook or a parent that has one) and runs them through `hooked()`, so a 4xx
//    answer carrying { error } is reported as "skipped: hook refused" through t.skip, never hidden and never a pass;
//  - skips a state-machine test whose starting state a hook has already changed.
// A spec without hooks passes through unchanged, so its output is byte-identical.
import type { ApiModel, ModelResource } from "../model/api-model";
import { hookMaySet, mayBeRefused } from "../model/hook-sets";

const q = (s: string): string => JSON.stringify(s);
const HEAD = /^test\(("(?:[^"\\]|\\.)*"), async \(\) => \{$/;

const stateField = (r: ModelResource) => r.serverFields.find((f) => f.server === "state");

/** Whether a test body relies on the row being in the state machine's initial state. */
function usesStart(r: ModelResource, body: string[]): boolean {
  const text = body.join("\n");
  const f = r.sm?.field;
  return f !== undefined && (text.includes(`row.${f}`) || text.includes(`?.${f}`) || text.includes(`as Row).${f}`) || text.includes(`{ ${f}:`) || r.sm!.transitions.some((t) => text.includes(`/${t.name}\``) || text.includes(`/${t.name}"`)));
}

/** The statement a test makes of a status it expects, going through accepted() so a hook's refusal is reported. */
function acceptStatuses(line: string): string {
  // A refusal a test expects (a 4xx and the message or field it names) is as open to an earlier hook's refusal as a 201 is.
  const a = /^(\s*)assert\.equal\(r\.status, (20[014]|4\d\d), JSON\.stringify\(r\.body\)\);$/.exec(line);
  if (a) return `${a[1]}accepted(r, ${a[2]});`;
  const m = /^(\s*)assert\.equal\(\(r\.body as \{ (error|field)\?: (?:unknown|string) \}\)\.(?:error|field), (.*)\);$/.exec(line);
  if (m) return `${m[1]}refusedWith(r, ${q(m[2]!)}, ${m[3]});`;
  const b = /^(\s*)assert\.equal\(\(await (call\(.*\))\)\.status, (20[014])(?:, ("(?:[^"\\]|\\.)*"))?\);$/.exec(line);
  if (b) return `${b[1]}accepted(await ${b[2]}, ${b[3]}${b[4] ? `, ${b[4]}` : ""});`;
  return line;
}

export function hookAwareTs(lines: string[], model: ApiModel): { lines: string[]; tolerant: string[] } {
  const out: string[] = [];
  const tolerant: string[] = [];
  for (let i = 0; i < lines.length; i++) {
    const head = HEAD.exec(lines[i]!);
    if (!head) {
      out.push(lines[i]!);
      continue;
    }
    let end = i + 1;
    while (end < lines.length && lines[end] !== "});") end++;
    const title = JSON.parse(head[1]!) as string;
    let body = lines.slice(i + 1, end);
    const r = model.resources.find((x) => title.startsWith(`${x.name}: `));
    const tol = r !== undefined && mayBeRefused(model, r) && body.some((l) => /await (make|input)|post\(|\.status, 20[014]/.test(l));
    const sf = r && stateField(r);
    const at = r === undefined ? -1 : body.findIndex((l) => l.trim() === `const row = await make${r.name}();`);
    const premise = r !== undefined && sf !== undefined && hookMaySet(r, sf) && at >= 0 && usesStart(r, body);
    if (r === undefined || (!tol && !premise)) {
      out.push(...lines.slice(i, end + 1));
      i = end;
      continue;
    }
    if (tol) body = body.map((l) => acceptStatuses(l));
    if (premise) {
      body.splice(at + 1, 0,
          `  if (row.${sf!.name} !== ${q(r.sm!.initial)}) {`,
          `    t.skip(\`a hook set ${sf!.name} to \${String(row.${sf!.name})}, so this test's starting state does not hold\`);`,
          `    return;`,
          `  }`);
    }
    if (tol) tolerant.push(title);
    out.push(`${tol ? "hooked" : "test"}(${q(title)}, async (${premise ? "t" : ""}) => {`, ...body, "});");
    i = end;
  }
  return { lines: out, tolerant };
}

/** The helpers the tolerant tests call, written after post(): `hooked`, `accepted` and the HOOK_TOLERANT set. */
export function hookHelpersTs(tolerant: string[]): string[] {
  return [
    ``,
    `/** The tests a before-hook may legitimately refuse: with a 4xx { error } answer they report "skipped", they do not fail. */`,
    `const HOOK_TOLERANT = new Set<string>([`,
    ...tolerant.map((t) => `  ${q(t)},`),
    `]);`,
    `let current = "";`,
    ``,
    `class HookRefused extends Error {}`,
    ``,
    `/** A test of HOOK_TOLERANT: a refusal by a hook is reported through t.skip. */`,
    `function hooked(name: string, fn: (t: TestContext) => Promise<void>): void {`,
    `  test(name, async (t) => {`,
    `    current = name;`,
    `    try {`,
    `      await fn(t);`,
    `    } catch (e) {`,
    `      if (!(e instanceof HookRefused)) throw e;`,
    `      t.skip(\`hook refused: \${e.message}\`);`,
    `    } finally {`,
    `      current = "";`,
    `    }`,
    `  });`,
    `}`,
    ``,
    `/** The answer must be \`want\`; in a tolerant test a before-hook may instead refuse with a 4xx and { error }. */`,
    `function accepted(r: { status: number; body: unknown }, want: number, why?: string): void {`,
    `  const error = (r.body as { error?: unknown } | undefined)?.error;`,
    `  if (r.status !== want && HOOK_TOLERANT.has(current) && r.status >= 400 && r.status < 500 && typeof error === "string") throw new HookRefused(error);`,
    `  assert.equal(r.status, want, why === undefined ? JSON.stringify(r.body) : \`\${why}: \${JSON.stringify(r.body)}\`);`,
    `}`,
    ``,
    `/** The refusal's \`error\` or \`field\` must be \`want\`; in a tolerant test a before-hook may have refused first, with its own words. */`,
    `function refusedWith(r: { status: number; body: unknown }, key: "error" | "field", want: unknown): void {`,
    `  const body = (r.body ?? {}) as { error?: unknown; field?: unknown };`,
    `  if (body[key] !== want && HOOK_TOLERANT.has(current) && r.status >= 400 && r.status < 500 && typeof body.error === "string") throw new HookRefused(body.error);`,
    `  assert.equal(body[key], want);`,
    `}`,
  ];
}
