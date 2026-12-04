// The contract tests of a list's query string (search, ranges, contains, any, sort) and of many-to-many links, as lines of
// test/app.test.ts. What each resource gets and the titles come from src/model/list-tests.ts, shared with the Python app's
// tests (python/render-pytest-lists.ts), so both backends are held to the same list of tests.
import type { ApiModel, ModelResource } from "../model/api-model";
import { type ListCase, listCases } from "../model/list-tests";

const q = (s: string): string => JSON.stringify(s);

function block(title: string, body: string[]): string[] {
  return [``, `test(${q(title)}, async () => {`, ...body.map((l) => `  ${l}`), `});`];
}

const enc = (expr: string): string => `\${encodeURIComponent(String(${expr}))}`;

/** The test of one case, in TypeScript. */
function caseLines(c: ListCase, r: ModelResource, model: ApiModel): string[] {
  const T = r.name;
  const path = `/${r.path}`;
  const at = (id: string): string => `\`${path}/\${${id}}\``;
  const ids = `ids${T}`;
  const f = c.field!;
  const j = c.join;
  const target = j ? model.resources.find((x) => x.name === j.target)! : undefined;
  const dropImmutable = r.allFields.filter((x) => x.immutable).map((x) => `delete b.${x.name};`);
  switch (c.kind) {
    case "search-find":
      return block(c.title, [
        `const a = await make${T}();`,
        `await make${T}();`,
        `for (const field of ${JSON.stringify(c.fields)}) {`,
        `  const word = String(a[field]);`,
        `  for (const text of [word, word.toUpperCase(), word.toLowerCase()]) assert.ok((await ${ids}(\`q=${enc("text")}\`)).includes(a.id), \`?q=\${text} finds the row by \${field}\`);`,
        `}`,
      ]);
    case "search-words":
      return block(c.title, [
        `const a = await make${T}();`,
        `const word = String(a.${f});`,
        `assert.ok((await ${ids}(\`q=${enc("word")}\`)).includes(a.id));`,
        `assert.ok(!(await ${ids}(\`q=${enc('`${word} zzqx-no-such-word`')}\`)).includes(a.id), "a word that is nowhere makes the row not match");`,
        ...(c.fields!.length > 1
          ? [`const other = String(a.${c.fields![1]});`, `assert.ok((await ${ids}(\`q=${enc("other")}\`)).includes(a.id), "a word of another search field finds it too");`]
          : []),
      ]);
    case "search-escape":
      return block(c.title, [
        `const a = await make${T}();`,
        `const b = await make${T}();`,
        `const text = [a, b].flatMap((x) => ${JSON.stringify(c.fields)}.map((field) => String(x[field]))).join("\\n");`,
        `const word = String(a.${f}).split(/\\s+/).sort((x, y) => y.length - x.length)[0]!;`,
        `for (const ch of ["%", "_", "\\\\"]) {`,
        `  if (text.includes(ch)) continue;`,
        `  assert.deepEqual(await ${ids}(\`q=${enc("ch")}\`), [], \`\${ch} is a plain character\`);`,
        `  if (word.length >= 2) assert.ok(!(await ${ids}(\`q=${enc("word[0] + ch + word.slice(2)")}\`)).includes(a.id), \`\${ch} in a word is not a wildcard\`);`,
        `}`,
      ]);
    case "range": {
      const key = c.range === "number" || c.range === "integer" || c.range === "money" ? "Number(x[" + q(f) + "])" : "String(x[" + q(f) + "])";
      return block(c.title, [
        `const a = await make${T}();`,
        `const b = await make${T}();`,
        `const key = (x: Row) => ${key};`,
        `const [lo, hi] = key(a) <= key(b) ? [a, b] : [b, a];`,
        `const both = await ${ids}(\`${f}Min=${enc(`lo.${f}`)}&${f}Max=${enc(`hi.${f}`)}\`);`,
        `assert.ok(both.includes(a.id) && both.includes(b.id), "both ends are inclusive");`,
        `assert.ok((await ${ids}(\`${f}Min=${enc(`hi.${f}`)}&${f}Max=${enc(`hi.${f}`)}\`)).includes(hi.id), "one value is a range of its own");`,
        `const above = await ${ids}(\`${f}Min=${enc(`hi.${f}`)}\`);`,
        `assert.ok(above.includes(hi.id));`,
        `const below = await ${ids}(\`${f}Max=${enc(`lo.${f}`)}\`);`,
        `assert.ok(below.includes(lo.id));`,
        `if (key(lo) < key(hi)) {`,
        `  assert.ok(!above.includes(lo.id), "a row under the lower end is out");`,
        `  assert.ok(!below.includes(hi.id), "a row over the upper end is out");`,
        `}`,
        `const open = await ${ids}(\`${f}Min=&${f}Max=\`);`,
        `assert.ok(open.includes(a.id) && open.includes(b.id), "an empty end is no bound");`,
      ]);
    }
    case "range-bad": {
      const bad = c.range === "number" || c.range === "integer" || c.range === "money" ? "abc" : "not-a-date";
      return block(c.title, [
        `for (const name of [${q(`${f}Min`)}, ${q(`${f}Max`)}]) {`,
        `  const r = await call("GET", \`${path}?\${name}=${bad}\`);`,
        `  assert.equal(r.status, 400, JSON.stringify(r.body));`,
        `  assert.equal((r.body as { field?: string }).field, name);`,
        `}`,
      ]);
    }
    case "contains":
      return block(c.title, [
        `const a = await make${T}();`,
        `await make${T}();`,
        `const value = String(a.${f});`,
        `const part = value.length > 2 ? value.slice(1, -1) : value;`,
        `for (const text of [value, part, part.toUpperCase()]) assert.ok((await ${ids}(\`${f}Contains=${enc("text")}\`)).includes(a.id), \`${f}Contains=\${text}\`);`,
        `for (const ch of ["%", "_", "\\\\"]) if (!value.includes(ch)) assert.deepEqual(await ${ids}(\`${f}Contains=${enc("ch")}\`), [], \`\${ch} is a plain character\`);`,
      ]);
    case "any":
      return block(c.title, [
        `const a = await post(${q(path)}, { ...(await input${T}()), ${f}: ${q(c.values![0]!)} });`,
        `const b = await post(${q(path)}, { ...(await input${T}()), ${f}: ${q(c.values![1]!)} });`,
        `const both = await ${ids}(\`${f}=${encodeURIComponent(c.values![0]!)}&${f}=${encodeURIComponent(c.values![1]!)}\`);`,
        `assert.ok(both.includes(a.id) && both.includes(b.id), "either value matches");`,
        `const one = await ${ids}(\`${f}=${encodeURIComponent(c.values![0]!)}\`);`,
        `assert.ok(one.includes(a.id) && !one.includes(b.id), "one value matches only its rows");`,
      ]);
    case "sort": {
      const key = c.text ? `String(x[${q(f)}]).toLowerCase()` : `x[${q(f)}] as number | string`;
      return block(c.title, [
        `const a = await make${T}();`,
        `const b = await make${T}();`,
        `const key = (x: Row) => ${key};`,
        `const of = async (sort: string) => (await ${ids}(\`sort=\${sort}\`)).filter((id) => id === a.id || id === b.id);`,
        `if (key(a) === key(b)) {`,
        `  assert.equal((await of(${q(f)})).length, 2);`,
        `} else {`,
        `  const [lo, hi] = key(a) < key(b) ? [a, b] : [b, a];`,
        `  assert.deepEqual(await of(${q(f)}), [lo.id, hi.id]);`,
        `  assert.deepEqual(await of(${q(`-${f}`)}), [hi.id, lo.id]);`,
        `}`,
      ]);
    }
    case "sort-bad":
      return block(c.title, [
        `for (const bad of ["nope", "-nope", "id"]) {`,
        `  if (${JSON.stringify(r.sortFields)}.includes(bad)) continue;`,
        `  const r = await call("GET", \`${path}?sort=\${bad}\`);`,
        `  assert.equal(r.status, 400, JSON.stringify(r.body));`,
        `  assert.equal((r.body as { field?: string }).field, "sort");`,
        `}`,
      ]);
    case "link-create": {
      const F = j!.field;
      return block(c.title, [
        `const t1 = await make${target!.name}();`,
        `const t2 = await make${target!.name}();`,
        `const created = await post(${q(path)}, { ...(await input${T}()), ${F}: [t2.id, t1.id, t1.id] });`,
        `const want = [t1.id, t2.id].sort();`,
        `assert.deepEqual(created.${F}, want, "sorted, and a repeated id counts once");`,
        `assert.deepEqual(((await call("GET", ${at("created.id")})).body as Row).${F}, want);`,
        `const plain = await make${T}();`,
        `assert.deepEqual(plain.${F}, [], "a row made without ids has none");`,
      ].filter((l) => ops(r).has("get") || !l.includes('call("GET"')));
    }
    case "link-unknown": {
      const F = j!.field;
      return block(c.title, [
        `const t1 = await make${target!.name}();`,
        `const before = (await ${ids}("")).length;`,
        `for (const bad of [[t1.id, "no-such-id"], "not-an-array", [1]]) {`,
        `  const r = await call("POST", ${q(path)}, { ...(await input${T}()), ${F}: bad });`,
        `  assert.equal(r.status, 400, JSON.stringify(r.body));`,
        `  assert.equal((r.body as { field?: string }).field, ${q(F)});`,
        `}`,
        `assert.equal((await ${ids}("")).length, before, "nothing was stored");`,
      ]);
    }
    case "link-patch": {
      const F = j!.field;
      return block(c.title, [
        `const t1 = await make${target!.name}();`,
        `const t2 = await make${target!.name}();`,
        `const row = await post(${q(path)}, { ...(await input${T}()), ${F}: [t1.id, t2.id] });`,
        `const patch = async (body: Record<string, unknown>) => {`,
        `  const r = await call("PATCH", ${at("row.id")}, body);`,
        `  assert.equal(r.status, 200, JSON.stringify(r.body));`,
        `  return (r.body as Row).${F};`,
        `};`,
        `assert.deepEqual(await patch({ ${F}: [t2.id] }), [t2.id], "the set is replaced");`,
        ...(c.keep ? [`assert.deepEqual(await patch({ ${c.keep}: row.${c.keep} }), [t2.id], "left out, it stays");`] : []),
        `const bad = await call("PATCH", ${at("row.id")}, { ${F}: [t1.id, "no-such-id"] });`,
        `assert.equal(bad.status, 400, JSON.stringify(bad.body));`,
        `assert.equal((bad.body as { field?: string }).field, ${q(F)});`,
        ...(ops(r).has("get") ? [`assert.deepEqual(((await call("GET", ${at("row.id")})).body as Row).${F}, [t2.id], "a refused change leaves the set as it was");`] : []),
        `assert.deepEqual(await patch({ ${F}: [] }), [], "an empty list empties the set");`,
      ]);
    }
    case "link-put": {
      const F = j!.field;
      return block(c.title, [
        `const t1 = await make${target!.name}();`,
        `const row = await make${T}();`,
        `const put = async (withIds: boolean) => {`,
        `  const b = await input${T}();`,
        `  ${dropImmutable.join(" ")}`,
        `  if (withIds) b.${F} = [t1.id];`,
        `  const r = await call("PUT", ${at("row.id")}, b);`,
        `  assert.equal(r.status, 200, JSON.stringify(r.body));`,
        `  return (r.body as Row).${F};`,
        `};`,
        `assert.deepEqual(await put(true), [t1.id]);`,
        `assert.deepEqual(await put(false), [], "a PUT without the ids empties the set");`,
      ]);
    }
    case "link-filter": {
      const F = j!.field;
      return block(c.title, [
        `const t1 = await make${target!.name}();`,
        `const t2 = await make${target!.name}();`,
        `const a = await post(${q(path)}, { ...(await input${T}()), ${F}: [t1.id] });`,
        `const b = await post(${q(path)}, { ...(await input${T}()), ${F}: [t2.id] });`,
        `const c = await make${T}();`,
        `const one = await ${ids}(\`${F}=\${t1.id}\`);`,
        `assert.ok(one.includes(a.id) && !one.includes(b.id) && !one.includes(c.id), "the rows linked to one id");`,
        `const either = await ${ids}(\`${F}=\${t1.id}&${F}=\${t2.id}\`);`,
        `assert.ok(either.includes(a.id) && either.includes(b.id) && !either.includes(c.id), "a repeated id means any of them");`,
        `assert.deepEqual(await ${ids}(\`${F}=no-such-id\`), []);`,
        `const nested = await call("GET", \`${path}/\${a.id}/${target!.path}\`);`,
        `assert.equal(nested.status, 200, JSON.stringify(nested.body));`,
        `assert.deepEqual((nested.body as Row[]).map((x) => x.id), [t1.id], "the ${target!.name} rows of one ${T}");`,
        status404(path, target!.path),
      ]);
    }
    case "link-delete": {
      const F = j!.field;
      const tOps = new Set(target!.operations);
      return block(c.title, [
        `const t1 = await make${target!.name}();`,
        `const t2 = await make${target!.name}();`,
        `const row = await post(${q(path)}, { ...(await input${T}()), ${F}: [t1.id, t2.id] });`,
        ...(tOps.has("delete")
          ? [
              `assert.equal((await call("DELETE", \`/${target!.path}/\${t1.id}\`)).status, 204);`,
              `assert.deepEqual(((await call("GET", ${at("row.id")})).body as Row).${F}, [t2.id], "the deleted one is off the row");`,
            ]
          : []),
        ...(ops(r).has("delete") && tOps.has("get")
          ? [`assert.equal((await call("DELETE", ${at("row.id")})).status, 204);`, `assert.equal((await call("GET", \`/${target!.path}/\${t2.id}\`)).status, 200, "the other side stays");`]
          : []),
      ]);
    }
  }
}

const ops = (r: ModelResource): Set<string> => new Set(r.operations);
const status404 = (path: string, nested: string): string => `assert.equal((await call("GET", ${q(`${path}/missing/${nested}`)})).status, 404);`;

/** The ids helper of a resource's list, and every list or link test it has. */
export function listTests(r: ModelResource, model: ApiModel): string[] {
  const cases = listCases(r, model);
  if (!cases.length) return [];
  const T = r.name;
  const path = `/${r.path}`;
  return [
    ``,
    `/** The ids of the ${T} rows a list query answers, in the order it answers them. */`,
    `async function ids${T}(query: string): Promise<string[]> {`,
    `  const r = await call("GET", \`${path}?\${query}\`);`,
    `  assert.equal(r.status, 200, JSON.stringify(r.body));`,
    `  const body = r.body as Row[] | { items: Row[] };`,
    `  return (Array.isArray(body) ? body : body.items).map((x) => x.id);`,
    `}`,
    ...cases.flatMap((c) => caseLines(c, r, model)),
  ];
}
