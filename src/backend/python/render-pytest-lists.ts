// The contract tests of a list's query string (search, ranges, contains, any, sort) and of many-to-many links, as lines of
// tests/test_app.py. What each resource gets and the titles come from src/model/list-tests.ts, shared with the TypeScript
// app's tests (render-tests-lists.ts), so both backends are held to the same list of tests.
import type { ApiModel, ModelResource } from "../../model/api-model";
import { type ListCase, listCases } from "../../model/list-tests";
import { moduleName, pyStr } from "./names";

/** `pyTest` of render-pytest.ts, passed in so this file does not import it back. */
export type PyTest = (title: string, fixtures: string[], body: string[], used: Set<string>) => string[];

/** Whether any resource has a test from here (the test file then imports urlencode). */
export const hasListTests = (model: ApiModel): boolean => model.resources.some((r) => listCases(r, model).length > 0);

function caseLines(c: ListCase, r: ModelResource, model: ApiModel): string[] {
  const T = r.name;
  const m = moduleName(r);
  const path = `/${r.path}`;
  const P = pyStr(path);
  const at = (row: string): string => `${pyStr(`${path}/`)} + ${row}["id"]`;
  const ids = `ids_${m}`;
  const f = c.field!;
  const j = c.join;
  const target = j ? model.resources.find((x) => x.name === j.target)! : undefined;
  const tm = target ? moduleName(target) : "";
  const ops = new Set(r.operations);
  const dropImmutable = r.allFields.filter((x) => x.immutable).map((x) => `del b[${pyStr(x.name)}]`);
  const q = (name: string, value: string): string => `[(${pyStr(name)}, ${value})]`;
  switch (c.kind) {
    case "search-find":
      return [
        `a = make_${m}(client)`,
        `make_${m}(client)`,
        `for field in ${pyList(c.fields!)}:`,
        `    word = str(a[field])`,
        `    for text in (word, word.upper(), word.lower()):`,
        `        assert a["id"] in ${ids}(client, ${q("q", "text")}), f"?q={text} finds the row by {field}"`,
      ];
    case "search-words":
      return [
        `a = make_${m}(client)`,
        `word = str(a[${pyStr(f)}])`,
        `assert a["id"] in ${ids}(client, ${q("q", "word")})`,
        `assert a["id"] not in ${ids}(client, ${q("q", 'word + " zzqx-no-such-word"')}), "a word that is nowhere makes the row not match"`,
        ...(c.fields!.length > 1
          ? [`other = str(a[${pyStr(c.fields![1]!)}])`, `assert a["id"] in ${ids}(client, ${q("q", "other")}), "a word of another search field finds it too"`]
          : []),
      ];
    case "search-escape":
      return [
        `a = make_${m}(client)`,
        `b = make_${m}(client)`,
        `text = "\\n".join(str(x[field]) for x in (a, b) for field in ${pyList(c.fields!)})`,
        `word = max(str(a[${pyStr(f)}]).split(), key=len)`,
        `for ch in ("%", "_", "\\\\"):`,
        `    if ch in text:`,
        `        continue`,
        `    assert ${ids}(client, ${q("q", "ch")}) == [], f"{ch} is a plain character"`,
        `    if len(word) >= 2:`,
        `        assert a["id"] not in ${ids}(client, ${q("q", "word[0] + ch + word[2:]")}), f"{ch} in a word is not a wildcard"`,
      ];
    case "range": {
      const key = c.range === "number" || c.range === "integer" || c.range === "money" ? `float(x[${pyStr(f)}])` : `str(x[${pyStr(f)}])`;
      return [
        `a = make_${m}(client)`,
        `b = make_${m}(client)`,
        ``,
        `def key(x: Row) -> typing.Any:`,
        `    return ${key}`,
        ``,
        `lo, hi = (a, b) if key(a) <= key(b) else (b, a)`,
        `both = ${ids}(client, [(${pyStr(`${f}Min`)}, str(lo[${pyStr(f)}])), (${pyStr(`${f}Max`)}, str(hi[${pyStr(f)}]))])`,
        `assert a["id"] in both and b["id"] in both, "both ends are inclusive"`,
        `assert hi["id"] in ${ids}(client, [(${pyStr(`${f}Min`)}, str(hi[${pyStr(f)}])), (${pyStr(`${f}Max`)}, str(hi[${pyStr(f)}]))]), "one value is a range of its own"`,
        `above = ${ids}(client, ${q(`${f}Min`, `str(hi[${pyStr(f)}])`)})`,
        `assert hi["id"] in above`,
        `below = ${ids}(client, ${q(`${f}Max`, `str(lo[${pyStr(f)}])`)})`,
        `assert lo["id"] in below`,
        `if key(lo) < key(hi):`,
        `    assert lo["id"] not in above, "a row under the lower end is out"`,
        `    assert hi["id"] not in below, "a row over the upper end is out"`,
        `open_ = ${ids}(client, [(${pyStr(`${f}Min`)}, ""), (${pyStr(`${f}Max`)}, "")])`,
        `assert a["id"] in open_ and b["id"] in open_, "an empty end is no bound"`,
      ];
    }
    case "range-bad": {
      const bad = c.range === "number" || c.range === "integer" || c.range === "money" ? "abc" : "not-a-date";
      return [
        `for name in (${pyStr(`${f}Min`)}, ${pyStr(`${f}Max`)}):`,
        `    r = call(client, "GET", ${P} + "?" + name + "=${bad}")`,
        `    assert r.status == 400, r.body`,
        `    assert r.body["field"] == name`,
      ];
    }
    case "contains":
      return [
        `a = make_${m}(client)`,
        `make_${m}(client)`,
        `value = str(a[${pyStr(f)}])`,
        `part = value[1:-1] if len(value) > 2 else value`,
        `for text in (value, part, part.upper()):`,
        `    assert a["id"] in ${ids}(client, ${q(`${f}Contains`, "text")}), f"${f}Contains={text}"`,
        `for ch in ("%", "_", "\\\\"):`,
        `    if ch not in value:`,
        `        assert ${ids}(client, ${q(`${f}Contains`, "ch")}) == [], f"{ch} is a plain character"`,
      ];
    case "any":
      return [
        `a = post(client, ${P}, {**input_${m}(client), ${pyStr(f)}: ${pyStr(c.values![0]!)}})`,
        `b = post(client, ${P}, {**input_${m}(client), ${pyStr(f)}: ${pyStr(c.values![1]!)}})`,
        `both = ${ids}(client, [(${pyStr(f)}, ${pyStr(c.values![0]!)}), (${pyStr(f)}, ${pyStr(c.values![1]!)})])`,
        `assert a["id"] in both and b["id"] in both, "either value matches"`,
        `one = ${ids}(client, ${q(f, pyStr(c.values![0]!))})`,
        `assert a["id"] in one and b["id"] not in one, "one value matches only its rows"`,
      ];
    case "sort": {
      const key = c.text ? `str(x[${pyStr(f)}]).lower()` : `x[${pyStr(f)}]`;
      return [
        `a = make_${m}(client)`,
        `b = make_${m}(client)`,
        ``,
        `def key(x: Row) -> typing.Any:`,
        `    return ${key}`,
        ``,
        `def of(sort: str) -> list[str]:`,
        `    return [i for i in ${ids}(client, ${q("sort", "sort")}) if i in (a["id"], b["id"])]`,
        ``,
        `if key(a) == key(b):`,
        `    assert len(of(${pyStr(f)})) == 2`,
        `else:`,
        `    lo, hi = (a, b) if key(a) < key(b) else (b, a)`,
        `    assert of(${pyStr(f)}) == [lo["id"], hi["id"]]`,
        `    assert of(${pyStr(`-${f}`)}) == [hi["id"], lo["id"]]`,
      ];
    }
    case "sort-bad":
      return [
        `for bad in ("nope", "-nope", "id"):`,
        `    if bad in ${pyList(r.sortFields)}:`,
        `        continue`,
        `    r = call(client, "GET", ${P} + "?sort=" + bad)`,
        `    assert r.status == 400, r.body`,
        `    assert r.body["field"] == "sort"`,
      ];
    case "link-create": {
      const F = pyStr(j!.field);
      return [
        `t1 = make_${tm}(client)`,
        `t2 = make_${tm}(client)`,
        `created = post(client, ${P}, {**input_${m}(client), ${F}: [t2["id"], t1["id"], t1["id"]]})`,
        `want = sorted([t1["id"], t2["id"]])`,
        `assert created[${F}] == want, "sorted, and a repeated id counts once"`,
        ...(ops.has("get") ? [`assert call(client, "GET", ${at("created")}).body[${F}] == want`] : []),
        `plain = make_${m}(client)`,
        `assert plain[${F}] == [], "a row made without ids has none"`,
      ];
    }
    case "link-unknown": {
      const F = pyStr(j!.field);
      return [
        `t1 = make_${tm}(client)`,
        `before = len(${ids}(client, []))`,
        `for bad in ([t1["id"], "no-such-id"], "not-an-array", [1]):`,
        `    r = call(client, "POST", ${P}, {**input_${m}(client), ${F}: bad})`,
        `    assert r.status == 400, r.body`,
        `    assert r.body["field"] == ${F}`,
        `assert len(${ids}(client, [])) == before, "nothing was stored"`,
      ];
    }
    case "link-patch": {
      const F = pyStr(j!.field);
      return [
        `t1 = make_${tm}(client)`,
        `t2 = make_${tm}(client)`,
        `row = post(client, ${P}, {**input_${m}(client), ${F}: [t1["id"], t2["id"]]})`,
        ``,
        `def patch(body: Row) -> typing.Any:`,
        `    r = call(client, "PATCH", ${at("row")}, body)`,
        `    assert r.status == 200, r.body`,
        `    return r.body[${F}]`,
        ``,
        `assert patch({${F}: [t2["id"]]}) == [t2["id"]], "the set is replaced"`,
        ...(c.keep ? [`assert patch({${pyStr(c.keep)}: row[${pyStr(c.keep)}]}) == [t2["id"]], "left out, it stays"`] : []),
        `bad = call(client, "PATCH", ${at("row")}, {${F}: [t1["id"], "no-such-id"]})`,
        `assert bad.status == 400, bad.body`,
        `assert bad.body["field"] == ${F}`,
        ...(ops.has("get") ? [`assert call(client, "GET", ${at("row")}).body[${F}] == [t2["id"]], "a refused change leaves the set as it was"`] : []),
        `assert patch({${F}: []}) == [], "an empty list empties the set"`,
      ];
    }
    case "link-put": {
      const F = pyStr(j!.field);
      return [
        `t1 = make_${tm}(client)`,
        `row = make_${m}(client)`,
        ``,
        `def put(with_ids: bool) -> typing.Any:`,
        `    b = input_${m}(client)`,
        ...dropImmutable.map((l) => `    ${l}`),
        `    if with_ids:`,
        `        b[${F}] = [t1["id"]]`,
        `    r = call(client, "PUT", ${at("row")}, b)`,
        `    assert r.status == 200, r.body`,
        `    return r.body[${F}]`,
        ``,
        `assert put(True) == [t1["id"]]`,
        `assert put(False) == [], "a PUT without the ids empties the set"`,
      ];
    }
    case "link-filter": {
      const F = pyStr(j!.field);
      return [
        `t1 = make_${tm}(client)`,
        `t2 = make_${tm}(client)`,
        `a = post(client, ${P}, {**input_${m}(client), ${F}: [t1["id"]]})`,
        `b = post(client, ${P}, {**input_${m}(client), ${F}: [t2["id"]]})`,
        `c = make_${m}(client)`,
        `one = ${ids}(client, [(${F}, t1["id"])])`,
        `assert a["id"] in one and b["id"] not in one and c["id"] not in one, "the rows linked to one id"`,
        `either = ${ids}(client, [(${F}, t1["id"]), (${F}, t2["id"])])`,
        `assert a["id"] in either and b["id"] in either and c["id"] not in either, "a repeated id means any of them"`,
        `assert ${ids}(client, [(${F}, "no-such-id")]) == []`,
        `nested = call(client, "GET", ${pyStr(`${path}/`)} + a["id"] + ${pyStr(`/${target!.path}`)})`,
        `assert nested.status == 200, nested.body`,
        `assert [x["id"] for x in nested.body] == [t1["id"]], "the ${target!.name} rows of one ${T}"`,
        `assert call(client, "GET", ${pyStr(`${path}/missing/${target!.path}`)}).status == 404`,
      ];
    }
    case "link-delete": {
      const F = pyStr(j!.field);
      const tOps = new Set(target!.operations);
      return [
        `t1 = make_${tm}(client)`,
        `t2 = make_${tm}(client)`,
        `row = post(client, ${P}, {**input_${m}(client), ${F}: [t1["id"], t2["id"]]})`,
        ...(tOps.has("delete")
          ? [
              `assert call(client, "DELETE", ${pyStr(`/${target!.path}/`)} + t1["id"]).status == 204`,
              `assert call(client, "GET", ${at("row")}).body[${F}] == [t2["id"]], "the deleted one is off the row"`,
            ]
          : []),
        ...(ops.has("delete") && tOps.has("get")
          ? [`assert call(client, "DELETE", ${at("row")}).status == 204`, `assert call(client, "GET", ${pyStr(`/${target!.path}/`)} + t2["id"]).status == 200, "the other side stays"`]
          : []),
      ];
    }
  }
}

const pyList = (items: string[]): string => `(${items.map(pyStr).join(", ")}${items.length === 1 ? "," : ""})`;

/** The ids helper of a resource's list, and every list or link test it has. */
export function listTests(r: ModelResource, model: ApiModel, used: Set<string>, pyTest: PyTest): string[] {
  const cases = listCases(r, model);
  if (!cases.length) return [];
  const m = moduleName(r);
  return [
    ``,
    ``,
    `def ids_${m}(client: TestClient, params: list[tuple[str, str]]) -> list[str]:`,
    `    """The ids of the ${r.name} rows a list query answers, in the order it answers them."""`,
    `    r = call(client, "GET", ${pyStr(`/${r.path}`)} + ("?" + urlencode(params) if params else ""))`,
    `    assert r.status == 200, r.body`,
    `    rows = r.body["items"] if isinstance(r.body, dict) else r.body`,
    `    return [x["id"] for x in rows]`,
    ...cases.flatMap((c) => pyTest(c.title, ["client"], caseLines(c, r, model), used)),
  ];
}
