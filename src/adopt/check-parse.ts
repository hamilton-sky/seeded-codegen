// Reads the simple CHECK constraints (both what Postgres prints through pg_get_constraintdef and what a person wrote in
// a SQLite CREATE TABLE) into the bounds and value lists the spec has. Anything else comes back as text for the report.
// A small tokenizer and recursive-descent parser, not a regex per form: Postgres wraps everything in parentheses and
// casts (`((x)::text = ANY ((ARRAY['a'::character varying, 'b'::character varying])::text[]))`).

type Tok = { k: "num" | "str" | "id" | "op" | "(" | ")" | "[" | "]" | ","; v: string; s: number; e: number };

function tokenize(src: string): Tok[] | null {
  const out: Tok[] = [];
  let i = 0;
  while (i < src.length) {
    const c = src[i]!;
    if (/\s/.test(c)) {
      i++;
      continue;
    }
    const s = i;
    if (c === "'") {
      let v = "";
      i++;
      for (;;) {
        if (i >= src.length) return null;
        if (src[i] === "'") {
          if (src[i + 1] === "'") {
            v += "'";
            i += 2;
            continue;
          }
          i++;
          break;
        }
        v += src[i++];
      }
      out.push({ k: "str", v, s, e: i });
    } else if (c === '"' || c === "`" || c === "[" && /^\[[A-Za-z_][^\]]*\]/.test(src.slice(i)) && out.at(-1)?.v !== "ARRAY") {
      const close = c === "[" ? "]" : c;
      const end = src.indexOf(close, i + 1);
      if (end < 0) return null;
      out.push({ k: "id", v: src.slice(i + 1, end), s, e: end + 1 });
      i = end + 1;
    } else if (/[0-9]/.test(c) || (c === "." && /[0-9]/.test(src[i + 1] ?? ""))) {
      const m = /^(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?/.exec(src.slice(i))!;
      out.push({ k: "num", v: m[0], s, e: i + m[0].length });
      i += m[0].length;
    } else if (/[A-Za-z_]/.test(c)) {
      const m = /^[A-Za-z_][A-Za-z0-9_$]*/.exec(src.slice(i))!;
      out.push({ k: "id", v: m[0], s, e: i + m[0].length });
      i += m[0].length;
    } else if (c === "(" || c === ")" || c === "[" || c === "]" || c === ",") {
      out.push({ k: c, v: c, s, e: i + 1 });
      i++;
    } else if (c === ":" && src[i + 1] === ":") {
      out.push({ k: "op", v: "::", s, e: i + 2 });
      i += 2;
    } else if (c === "." ) {
      out.push({ k: "op", v: ".", s, e: i + 1 });
      i++;
    } else {
      const m = /^(?:>=|<=|<>|!=|==|\|\||[=<>+\-*\/%])/.exec(src.slice(i));
      if (!m) return null;
      out.push({ k: "op", v: m[0], s, e: i + m[0].length });
      i += m[0].length;
    }
  }
  return out;
}

type Node =
  | { t: "and" | "or"; l: Node; r: Node; s: number; e: number }
  | { t: "not"; x: Node; s: number; e: number }
  | { t: "cmp"; op: string; l: Node; r: Node; s: number; e: number }
  | { t: "in"; l: Node; list: Node[]; neg: boolean; s: number; e: number }
  | { t: "between"; x: Node; lo: Node; hi: Node; s: number; e: number }
  | { t: "isnull"; x: Node; neg: boolean; s: number; e: number }
  | { t: "col"; name: string; s: number; e: number }
  | { t: "num"; v: number; s: number; e: number }
  | { t: "str"; v: string; s: number; e: number }
  | { t: "call"; fn: string; args: Node[]; s: number; e: number }
  | { t: "array"; list: Node[]; s: number; e: number }
  | { t: "other"; s: number; e: number };

const TYPE_WORDS = new Set(["character", "varying", "double", "precision", "timestamp", "with", "without", "time", "zone"]);

class Parser {
  i = 0;
  constructor(readonly toks: Tok[]) {}
  peek = (o = 0): Tok | undefined => this.toks[this.i + o];
  isKw = (kw: string, o = 0): boolean => this.peek(o)?.k === "id" && this.peek(o)!.v.toUpperCase() === kw;
  fail(): never {
    throw new Error("unparsable");
  }
  expect(k: Tok["k"], v?: string): Tok {
    const t = this.peek();
    if (!t || t.k !== k || (v !== undefined && t.v !== v)) this.fail();
    this.i++;
    return t!;
  }
  endOf = (): number => this.toks[this.i - 1]!.e;

  parseOr(): Node {
    let l = this.parseAnd();
    while (this.isKw("OR")) {
      this.i++;
      const r = this.parseAnd();
      l = { t: "or", l, r, s: l.s, e: r.e };
    }
    return l;
  }
  parseAnd(): Node {
    let l = this.parseNot();
    while (this.isKw("AND")) {
      this.i++;
      const r = this.parseNot();
      l = { t: "and", l, r, s: l.s, e: r.e };
    }
    return l;
  }
  parseNot(): Node {
    if (this.isKw("NOT")) {
      const s = this.peek()!.s;
      this.i++;
      const x = this.parseNot();
      return { t: "not", x, s, e: x.e };
    }
    return this.parseCmp();
  }
  parseCmp(): Node {
    const l = this.parseSum();
    const t = this.peek();
    if (t?.k === "op" && [">=", "<=", ">", "<", "=", "==", "<>", "!="].includes(t.v)) {
      this.i++;
      // `x = ANY (ARRAY[...])` is a value list.
      if ((t.v === "=" || t.v === "==") && (this.isKw("ANY") || this.isKw("SOME"))) {
        this.i++;
        const arr = this.parseSum();
        const list = arr.t === "array" ? arr.list : arr.t === "call" ? arr.args : null;
        if (!list) return { t: "other", s: l.s, e: this.endOf() };
        return { t: "in", l, list, neg: false, s: l.s, e: this.endOf() };
      }
      const r = this.parseSum();
      return { t: "cmp", op: t.v, l, r, s: l.s, e: r.e };
    }
    if (this.isKw("NOT") && this.isKw("IN", 1)) {
      this.i += 2;
      return { ...this.parseInList(l), neg: true };
    }
    if (this.isKw("IN")) {
      this.i++;
      return this.parseInList(l);
    }
    if (this.isKw("BETWEEN")) {
      this.i++;
      const lo = this.parseSum();
      if (!this.isKw("AND")) this.fail();
      this.i++;
      const hi = this.parseSum();
      return { t: "between", x: l, lo, hi, s: l.s, e: hi.e };
    }
    if (this.isKw("IS")) {
      this.i++;
      const neg = this.isKw("NOT");
      if (neg) this.i++;
      if (!this.isKw("NULL")) this.fail();
      this.i++;
      return { t: "isnull", x: l, neg, s: l.s, e: this.endOf() };
    }
    return l;
  }
  parseInList(l: Node): Extract<Node, { t: "in" }> {
    this.expect("(");
    const list: Node[] = [this.parseSum()];
    while (this.peek()?.k === ",") {
      this.i++;
      list.push(this.parseSum());
    }
    this.expect(")");
    return { t: "in", l, list, neg: false, s: l.s, e: this.endOf() };
  }
  // + - * / are read only so that an expression we do not understand still parses as one operand.
  parseSum(): Node {
    let l = this.parseUnary();
    while (this.peek()?.k === "op" && ["+", "-", "*", "/", "%", "||"].includes(this.peek()!.v)) {
      this.i++;
      const r = this.parseUnary();
      l = { t: "other", s: l.s, e: r.e };
    }
    return l;
  }
  parseUnary(): Node {
    const t = this.peek();
    if (t?.k === "op" && (t.v === "-" || t.v === "+") && this.peek(1)?.k === "num") {
      this.i += 2;
      const n = this.toks[this.i - 1]!;
      return { t: "num", v: (t.v === "-" ? -1 : 1) * Number(n.v), s: t.s, e: n.e };
    }
    return this.parsePostfix(this.parsePrimary());
  }
  /** Drops `::type`, `::type(n)` and `::type[]` after an operand. */
  parsePostfix(n: Node): Node {
    while (this.peek()?.k === "op" && this.peek()!.v === "::") {
      this.i++;
      this.expect("id");
      while (this.peek()?.k === "id" && TYPE_WORDS.has(this.peek()!.v.toLowerCase())) this.i++;
      if (this.peek()?.k === "(") {
        // type modifiers, e.g. numeric(10,2)
        let depth = 0;
        do {
          if (this.peek()?.k === "(") depth++;
          if (this.peek()?.k === ")") depth--;
          this.i++;
        } while (depth > 0 && this.peek());
      }
      while (this.peek()?.k === "[" && this.peek(1)?.k === "]") this.i += 2;
      n = { ...n, e: this.endOf() };
    }
    return n;
  }
  parsePrimary(): Node {
    const t = this.peek();
    if (!t) this.fail();
    if (t.k === "(") {
      this.i++;
      const inner = this.parseOr();
      this.expect(")");
      return { ...inner, s: t.s, e: this.endOf() };
    }
    if (t.k === "num") {
      this.i++;
      return { t: "num", v: Number(t.v), s: t.s, e: t.e };
    }
    if (t.k === "str") {
      this.i++;
      return { t: "str", v: t.v, s: t.s, e: t.e };
    }
    if (t.k === "id") {
      if (t.v.toUpperCase() === "ARRAY" && this.peek(1)?.k === "[") {
        this.i += 2;
        const list: Node[] = [];
        if (this.peek()?.k !== "]") {
          list.push(this.parseSum());
          while (this.peek()?.k === ",") {
            this.i++;
            list.push(this.parseSum());
          }
        }
        this.expect("]");
        return { t: "array", list, s: t.s, e: this.endOf() };
      }
      this.i++;
      // `table.column`, `schema.table.column`
      let name = t.v;
      while (this.peek()?.k === "op" && this.peek()!.v === "." && this.peek(1)?.k === "id") {
        this.i += 2;
        name = this.toks[this.i - 1]!.v;
      }
      if (this.peek()?.k === "(") {
        this.i++;
        const args: Node[] = [];
        if (this.peek()?.k !== ")") {
          args.push(this.parseOr());
          while (this.peek()?.k === ",") {
            this.i++;
            args.push(this.parseOr());
          }
        }
        this.expect(")");
        return { t: "call", fn: name.toLowerCase(), args, s: t.s, e: this.endOf() };
      }
      if (/^(true|false|null)$/i.test(name) && name === t.v) return { t: "other", s: t.s, e: t.e };
      return { t: "col", name, s: t.s, e: this.endOf() };
    }
    return this.fail();
  }
}

export type ParsedCheck =
  | { column: string; kind: "min" | "exclusiveMin" | "max" | "exclusiveMax" | "minLength" | "maxLength"; value: number }
  | { column: string; kind: "values"; value: string[] };

export type CheckReading = { parsed: ParsedCheck[]; /** The conjuncts that were not understood, as written. */ leftovers: string[] };

/** The SQL inside `CHECK (...)`, or the text as is when it is already the bare expression. */
export function checkBody(text: string): string {
  let t = text.trim().replace(/\s+NOT VALID\s*$/i, "").replace(/\s+NO INHERIT\s*$/i, "").trim();
  const m = /^CHECK\s*\(([\s\S]*)\)$/i.exec(t);
  if (m) t = m[1]!;
  return t.trim();
}

const num = (n: Node): number | undefined => (n.t === "num" ? n.v : n.t === "str" && /^-?\d+(\.\d+)?$/.test(n.v) ? Number(n.v) : undefined);
const FLIP: Record<string, string> = { ">=": "<=", ">": "<", "<=": ">=", "<": ">", "=": "=" };

function conjuncts(n: Node, out: Node[] = []): Node[] {
  if (n.t === "and") {
    conjuncts(n.l, out);
    conjuncts(n.r, out);
  } else out.push(n);
  return out;
}
function orTerms(n: Node, out: Node[] = []): Node[] {
  if (n.t === "or") {
    orTerms(n.l, out);
    orTerms(n.r, out);
  } else out.push(n);
  return out;
}

/** One conjunct as a parsed constraint, or null. */
function interpret(n: Node): ParsedCheck[] | null {
  if (n.t === "cmp") {
    let { op, l, r } = n;
    if (!["<=", "<", ">=", ">", "=", "=="].includes(op)) return null;
    if (op === "==") op = "=";
    // 0 <= x
    if (l.t !== "col" && l.t !== "call" && (r.t === "col" || r.t === "call")) {
      [l, r] = [r, l];
      op = FLIP[op] ?? op;
    }
    const v = num(r);
    if (v === undefined) return null;
    if (l.t === "col") {
      const kind = op === ">=" ? "min" : op === ">" ? "exclusiveMin" : op === "<=" ? "max" : op === "<" ? "exclusiveMax" : null;
      return kind ? [{ column: l.name, kind, value: v }] : null;
    }
    if (l.t === "call" && ["length", "char_length", "character_length"].includes(l.fn) && l.args.length === 1 && l.args[0]!.t === "col") {
      const column = l.args[0]!.name;
      if (op === "<=") return [{ column, kind: "maxLength", value: v }];
      if (op === "<") return [{ column, kind: "maxLength", value: v - 1 }];
      if (op === ">=") return [{ column, kind: "minLength", value: v }];
      if (op === ">") return [{ column, kind: "minLength", value: v + 1 }];
    }
    return null;
  }
  if (n.t === "between" && n.x.t === "col") {
    const lo = num(n.lo);
    const hi = num(n.hi);
    if (lo === undefined || hi === undefined) return null;
    return [{ column: n.x.name, kind: "min", value: lo }, { column: n.x.name, kind: "max", value: hi }];
  }
  if (n.t === "in" && !n.neg && n.l.t === "col") {
    const vals = n.list.map((x) => (x.t === "str" ? x.v : undefined));
    return vals.every((v) => v !== undefined) ? [{ column: n.l.name, kind: "values", value: vals as string[] }] : null;
  }
  if (n.t === "or") {
    // x = 'a' OR x = 'b'
    const terms = orTerms(n);
    let column: string | undefined;
    const vals: string[] = [];
    for (const t of terms) {
      if (t.t !== "cmp" || t.op !== "=" || t.l.t !== "col" || t.r.t !== "str") return null;
      if (column !== undefined && column !== t.l.name) return null;
      column = t.l.name;
      vals.push(t.r.v);
    }
    return column ? [{ column, kind: "values", value: vals }] : null;
  }
  if (n.t === "isnull" && n.neg && n.x.t === "col") return []; // NOT NULL spelled as a CHECK: nothing to carry
  return null;
}

export function readCheck(text: string): CheckReading {
  const body = checkBody(text);
  const toks = tokenize(body);
  if (!toks || toks.length === 0) return { parsed: [], leftovers: [text.trim()] };
  let ast: Node;
  try {
    const p = new Parser(toks);
    ast = p.parseOr();
    if (p.i !== toks.length) throw new Error("trailing");
  } catch {
    return { parsed: [], leftovers: [body] };
  }
  const parsed: ParsedCheck[] = [];
  const leftovers: string[] = [];
  for (const c of conjuncts(ast)) {
    const r = interpret(c);
    if (r) parsed.push(...r);
    else leftovers.push(body.slice(c.s, c.e).trim());
  }
  return { parsed, leftovers };
}
