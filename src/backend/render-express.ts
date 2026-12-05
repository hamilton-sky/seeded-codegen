// Renders src/server/<kebab>-router.ts (one Express router per resource, v2's HTTP contract on drizzle) and
// src/server/app.ts: createApp(db) with JSON bodies, every router, and the runtime's 404 and error handlers.
import { hasWorkspaces, isAudited, type ApiModel, type ModelResource } from "../model/api-model";
import { compareRules } from "../model/compare";
import { archiveMessages, archivedParentMessage, hasWriteChecks, numberRule, userFields } from "../model/rules";
import { msg } from "../model/field-kinds";
import { appAccept, appMaxBytes, csvColumnsOf, fileChecks, uploadRule, usesFiles } from "../model/files";
import { singular } from "../model/messages";
import { exportName } from "../http/business";
import { actionExportName, type HookName, type Rule } from "../http/spec";
import { scaleOf } from "../model/formats";
import { INT_MAX, INT_MIN } from "../shared/constants";
import { TS_BACKEND_HEADER as HEADER } from "../shared/headers";
import { idKindOf, kebab, tableConst } from "./names";
import { checkFunction, type Needs } from "./render-constraints";
import { declaresCustom } from "./render-custom";
import { decorates, joinTable, linkHelpers, listQuery, setLinkName, tableOfResource } from "./render-lists";
import { actionRule, columnOf, emits, needsUser, ruleFor, strings, tableOf, usesTx, whereCode, whereWords, whileParentRefs, type WriteOp } from "./render-rules";

const q = (s: string): string => JSON.stringify(s);

const routerName = (r: ModelResource): string => `${tableConst(r.path)}Router`;
const csvRouterName = (r: ModelResource): string => `${tableConst(r.path)}CsvRouter`;

/** One handler: `router.<method>("<path>", async (req, res) => { ...body });` */
function handler(method: string, path: string, body: string[]): string[] {
  return [``, `  router.${method}(${q(path)}, async (req, res) => {`, ...body.map((l) => `    ${l}`), `  });`];
}

/**
 * A hook route's body: `lines` (which read and write through `tx`) run in one transaction whose handle is the hooks'
 * `ctx.db`, and `answer` is sent only once it has committed. With `returns`, the callback's value is `result`.
 */
function transaction(lines: string[], answer: string, returns = true, workspaces = false): string[] {
  return [
    `${returns ? "const result = " : ""}await db.transaction(async (tx) => {`,
    `  const ctx: HookContext = { db: tx${workspaces ? ", workspaceId: ws" : ""} };`,
    ...lines.map((l) => `  ${l}`),
    `});`,
    answer,
  ];
}

export function renderRouter(r: ModelResource, model: ApiModel): string {
  const T = r.name;
  const table = `schema.${tableConst(r.path)}`;
  const col = (field: string): string => `${table}.${field}`;
  const ops = new Set(r.operations);
  const nested = r.children
    .filter(({ ref }) => ref.nestedList)
    .map(({ child, ref }) => ({ child: model.resources.find((c) => c.name === child)!, ref }));
  const load = `load${T}`;
  // Hooks and actions (src/server/<kebab>.custom.ts): a resource without them renders exactly as before.
  const custom = declaresCustom(r);
  // The business rules (spec.ts: stateMachine, whileParent, permissions, owner, aggregates, webhooks): a resource
  // without them renders exactly as before too.
  const txRuntime = usesTx(model, r) || r.joins.length > 0;
  const sm = r.sm;
  const owner = r.owner;
  const user = needsUser(r);
  const aggs = r.aggs;
  const joins = r.joins;
  // Aggregates and link ids are added to every row the routes answer (present, below).
  const decorated = decorates(r);
  // The data rules (src/model/rules.ts): record numbers, archive, rules that look at other rows, user fields.
  const numbered = numberRule(r);
  const archive = r.archive === true;
  const checked = hasWriteChecks(r);
  const users = userFields(r);
  const archived = archiveMessages(r);
  const hook = (h: HookName): boolean => r.hooks?.includes(h) ?? false;
  // A hook is called through a local bound to its full § Interfaces type: a hand-written hook with fewer parameters
  // is assignable to that type (so it is still checked), but a direct call with every argument would not compile.
  const bind = (h: HookName, type: string): string => `const ${h}: ${type} = custom.${h};`;
  const actions = r.actions ?? [];
  const transitions = sm?.transitions ?? [];
  const needsLoad =
    ops.has("get") ||
    ops.has("replace") ||
    ops.has("update") ||
    r.counters.length > 0 ||
    nested.length > 0 ||
    joins.length > 0 ||
    hook("beforeDelete") ||
    actions.length > 0 ||
    transitions.length > 0 ||
    archive ||
    (ops.has("delete") && (user || whileParentRefs(r, "delete").length > 0 || emits(model, r, "deleted")));
  const byId = (id: string, w = "ws"): string => cond(table, w, [`eq(${col("id")}, ${id})`]);
  const order = (t: string): string => `asc(${t}.createdAt), asc(${t}.id)`;

  const drizzle = new Set<string>();
  const http = new Set<string>(["validate", ...(r.deprecatedFields.length ? ["hideFields"] : [])]);
  const list = new Set<string>();
  const body: string[] = [];
  /** Module-level code above the router factory: the transitions and the move check. */
  const top: string[] = [];
  /** Whether an aggregate answers money, which needs the decimal helpers of src/shared/kinds.ts. */
  let moneyKinds = false;
  const hooks = new Set<string>();
  const auth = new Set<string>();
  /** What the data rules import from ./rules.ts and ./numbers.ts. */
  const rules = new Set<string>();
  const numbers = new Set<string>();
  let enqueue = false;
  const needs: Needs = { drizzle, rules, http };

  // ---- the business rules' code, each returning lines ----
  /** The caller's user, at the top of a handler that checks a rule. */
  // With workspaces every handler works in the caller's open workspace `ws`; with audit a write also needs the caller.
  const W = hasWorkspaces(model);
  const audited = isAudited(model, r);
  const wsUse = new Set<string>();
  const fileUse = new Set<string>();
  const auditUse = new Set<string>();
  const wsLine = W ? (wsUse.add("workspaceOf"), [`const ws = workspaceOf(res);`]) : [];
  const userPart = (writes: boolean): string[] => (user || (audited && writes) ? [`const user = userOf(res);`] : []);
  const userLine = [...userPart(false), ...wsLine];
  const writeLine = [...userPart(true), ...wsLine];
  if (audited) auditUse.add("audit").add("actorOf");
  /** A condition on `t`'s rows: with workspaces in workspace `w`, through scoped(). */
  const cond = (t: string, w: string, conds: string[]): string => {
    if (W) {
      wsUse.add("scoped");
      return `scoped(${t}, ${w}, ${conds.join(", ")})`;
    }
    if (conds.length === 1) return conds[0]!;
    drizzle.add("and");
    return `and(${conds.join(", ")})`;
  };
  /** The load call: `loadX(id)`, `loadX(ws, id, tx)` with workspaces. */
  const loadCall = (id: string, q?: string): string => `${load}(${W ? "ws, " : ""}${id}${q ? `, ${q}` : ""})`;
  /** The audit line of a change made through `d`'s transaction. */
  const auditLine = (action: string, before: string, after: string): string[] =>
    audited ? [`await audit(tx, actorOf(user), { resource: ${q(T)}, action: ${q(action)}, before: ${before}, after: ${after} });`] : [];
  /** The references a body sets must be rows of the open workspace: a row of another is "no such row" (400). */
  const refCheck = (d: string, bodyVar: string): string[] => {
    const refs = r.allFields.filter((f) => f.isRef);
    const files = fileChecks(r);
    if (!W || (refs.length === 0 && files.length === 0)) return [];
    const out: string[] = [];
    if (refs.length) {
      wsUse.add("assertRefs");
      out.push(
        `await assertRefs(${d}, ws, [`,
        ...refs.map((f) => `  { table: ${tableOf(model, f.isRef!.resource)}, id: ${bodyVar}.${f.name}, field: ${q(f.name)}, message: ${q(msg.noParent(model.resources.find((p) => p.name === f.isRef!.resource)!))} },`),
        `]);`,
      );
    }
    // A file named by a row is an upload of this workspace (see checkFilesIn).
    if (files.length) {
      fileUse.add("checkFilesIn");
      out.push(`checkFilesIn(ws, FILE_FIELDS, ${bodyVar});`);
    }
    return out;
  };
  const ownerOf = (row: string): string => (owner ? `${row}.${owner}` : "null");
  /** A row the caller may not read is the resource's 404. */
  const readCheck = (row: string): string[] => {
    const rule = ruleFor(r, "read");
    if (!rule) return [];
    auth.add("canRead");
    http.add("HttpError");
    return [`if (!canRead(user, ${strings(rule)}, ${ownerOf(row)})) throw new HttpError(404, ${q(`${T} not found`)});`];
  };
  /** 401 without a user where the rule needs one, 403 for a user it does not allow. */
  const allow = (rule: Rule | undefined, row: string | null): string[] => {
    if (!rule) return [];
    auth.add("allow");
    return [`allow(user, ${strings(rule)}${row === null ? "" : `, ${ownerOf(row)}`});`];
  };
  /** The whileParent checks of `op` for the parent id `parentId(ref)`; `what` is what the 409 says the write was. */
  const parentChecks = (op: WriteOp, parentId: (field: string) => string, d: string, onlyChanged?: (field: string) => string): string[] => {
    const out: string[] = [];
    for (const ref of whileParentRefs(r, op)) {
      const parent = model.resources.find((p) => p.name === ref.resource)!;
      const pt = tableOf(model, parent.name);
      const states = ref.whileParent!.states;
      const verb = op === "create" ? "added to" : op === "delete" ? "deleted from" : "changed in";
      const message = `\`the ${parent.name.toLowerCase()} is \${parent.state}; ${r.path.replace(/-/g, " ")} can only be ${verb} ${article(parent.name.toLowerCase())} ${parent.name.toLowerCase()} that is ${states.join(" or ")}\``;
      drizzle.add("eq");
      http.add("HttpError");
      const lines = [
        `const [parent] = await ${d}.select({ state: ${pt}.${parent.sm!.field} }).from(${pt}).where(${cond(pt, "ws", [`eq(${pt}.id, ${parentId(ref.field)})`])});`,
        `if (parent && !${strings(states)}.includes(parent.state)) throw new HttpError(409, ${message});`,
      ];
      out.push(onlyChanged ? `if (${onlyChanged(ref.field)}) {` : `{`, ...lines.map((l) => `  ${l}`), `}`);
    }
    return out;
  };
  /** A row that is archived refuses every write: 409, naming the way back. */
  const archivedGuard = (row: string): string[] => {
    if (!archive) return [];
    http.add("HttpError");
    return [`if (${row}.archivedAt) throw new HttpError(409, ${q(archived.archived)});`];
  };
  /** A child is not added to an archived parent (create, or an update that moves it to another parent). */
  const archivedParents = (parentId: (field: string) => string, d: string, onlyChanged?: (field: string) => string): string[] => {
    const out: string[] = [];
    for (const ref of r.refs) {
      const parent = model.resources.find((p) => p.name === ref.resource)!;
      if (!parent.archive) continue;
      const pt = tableOf(model, parent.name);
      drizzle.add("eq");
      http.add("HttpError");
      const lines = [
        `const [holder] = await ${d}.select({ archivedAt: ${pt}.archivedAt }).from(${pt}).where(${cond(pt, "ws", [`eq(${pt}.id, ${parentId(ref.field)})`])});`,
        `if (holder?.archivedAt) throw new HttpError(409, ${q(archivedParentMessage(parent, r))}, ${q(ref.field)});`,
      ];
      out.push(onlyChanged ? `if (${onlyChanged(ref.field)}) {` : `{`, ...lines.map((l) => `  ${l}`), `}`);
    }
    return out;
  };
  /** The check of the rules that look at other rows, on a stored row, inside the transaction `tx`. */
  const checkRules = (row: string): string[] => {
    if (!checked) return [];
    http.add("found");
    return [`await check${T}Rules(tx, ${row});`];
  };
  /** Queues the event for every webhook that listens to it, in the write's transaction. */
  const emit = (event: string, row: string, d: string): string[] => {
    if (!emits(model, r, event)) return [];
    enqueue = true;
    return [`await enqueue(${d}, ${q(`${T}.${event}`)}, ${q(T)}, ${row});`];
  };
  /** The row as answered: with its aggregates when it has any. */
  const show = (row: string): string => (decorated ? `await present(db, ${W ? "ws, " : ""}${row})` : row);
  const showAll = (rows: string): string => (decorated ? `await presentAll(db, ${W ? "ws, " : ""}${rows})` : rows);

  const hasId = needsLoad || ops.has("delete");
  if (hasId) {
    http.add("idParam");
    body.push(`  router.param("id", idParam(${q(T)}${idKindOf(r) === "text" ? "" : `, ${q(idKindOf(r))}`}));`);
  }
  if (needsLoad) {
    drizzle.add("eq");
    http.add("found");
    // A hook route loads through its transaction (a query on db inside it would wait for the transaction's own lock).
    if (txRuntime || audited) hooks.add("type Tx");
    const params = `${W ? "ws: string, " : ""}${txRuntime || audited ? "id: string, q: Db | Tx = db" : "id: string"}`;
    body.push(`  const ${load} = async (${params}) => found((await ${txRuntime || audited ? "q" : "db"}.select().from(${table}).where(${byId("id")}))[0], ${q(T)});`);
  }

  if (r.hooks?.length) {
    hooks.add("type HookContext");
    if (hook("beforeUpdate")) hooks.add("type Change");
  }

  // ---- create ----
  const createParents = [...parentChecks("create", (f) => `body.${f}`, "tx"), ...archivedParents((f) => `body.${f}`, "tx")];
  const createTx = hook("beforeCreate") || hook("afterCreate") || createParents.length > 0 || emits(model, r, "created") || joins.length > 0 || checked || numbered !== undefined || audited;
  /** Each link field's ids from the body (a 400 for a bad array), read right after the body is checked; and their writes after the row is stored. */
  const readLinks = joins.map((j) => `const ${j.field} = linkIds(req.body, ${q(j.field)});`);
  const writeLinks = (row: string, d: string, orEmpty = false): string[] =>
    joins.flatMap((j) => {
      const ids = orEmpty ? `${j.field} ?? []` : j.field;
      const call = `${setLinkName(r, j.field)}(${d}, ${W ? "ws, " : ""}${row}, ${ids})`;
      if (!audited) return [`${orEmpty ? "" : `if (${j.field} !== undefined) `}await ${call};`];
      // A link change is an entry of its own: the ids before and after, sorted (the row's own entry does not carry them).
      return [
        orEmpty ? `{` : `if (${j.field} !== undefined) {`,
        `  const was = await ${call};`,
        `  await audit(${d}, actorOf(user), { resource: ${q(T)}, action: "update", before: { id: ${row}, ${j.field}: was }, after: { id: ${row}, ${j.field}: [...new Set(${ids})].sort() } });`,
        `}`,
      ];
    });
  if (joins.length) {
    list.add("linkIds");
    drizzle.add("eq").add("inArray");
    http.add("HttpError");
  }
  // An owned row needs a user to own it, whatever the create rule says.
  const createRule = ruleFor(r, "create") ?? (owner ? ["user"] : undefined);
  const insertValues = (v: string): string => {
    const extra = [...(owner ? [`${owner}: user!.id`] : []), ...(W ? [`workspaceId: ws`] : []), ...(numbered ? [numbered.field.name] : [])];
    return extra.length ? `{ ...${v}, ${extra.join(", ")} }` : v;
  };
  /**
   * What creating one row does, in a transaction `tx` (and its hook context `ctx`): the body checked, the parents'
   * states, beforeCreate, the insert, afterCreate, the event; the lines end by returning the stored row. POST / runs
   * it once, a CSV import once per line.
   */
  const createCore = (src: string, links = src === "req.body"): string[] => [
    `const body = validate(create${T}Schema, ${src});`,
    ...refCheck("tx", "body"),
    ...(links ? readLinks : []),
    ...createParents,
    ...(hook("beforeCreate")
      ? [bind("beforeCreate", "(input: typeof body, ctx: HookContext) => Promise<typeof body>"), `const input = await beforeCreate(body, ctx);`]
      : []),
    ...(numbered
      ? (numbers.add("recordNumber"), [`const ${numbered.field.name} = await recordNumber(tx, ${W ? `\`\${ws}:${numbered.key}\`` : q(numbered.key)}, ${q(numbered.pattern)}, ${numbered.yearly});`])
      : []),
    `const [row] = await tx.insert(${table}).values(${insertValues(hook("beforeCreate") ? "input" : "body")}).returning();`,
    ...(links && joins.length ? (http.add("found"), writeLinks(`found(row, ${q(T)}).id`, "tx")) : []),
    ...checkRules(`found(row, ${q(T)})`),
    ...(hook("afterCreate")
      ? (drizzle.add("eq"),
        [
          bind("afterCreate", "(current: NonNullable<typeof row>, ctx: HookContext) => Promise<void>"),
          `await afterCreate(found(row, ${q(T)}), ctx);`,
          `// The hook may have changed the row (a server-set field it settles): answer with what is stored now.`,
          `const [stored] = await tx.select().from(${table}).where(${byId(`found(row, ${q(T)}).id`)});`,
        ])
      : []),
    ...(audited ? (http.add("found"), auditLine("create", "null", `found(${hook("afterCreate") ? "stored" : "row"}, ${q(T)})`)) : []),
    ...(emits(model, r, "created") ? (http.add("found"), emit("created", `found(${hook("afterCreate") ? "stored" : "row"}, ${q(T)})`, "tx")) : []),
    `return ${hook("afterCreate") ? "stored" : "row"};`,
  ];
  if (createTx) {
    if (hook("afterCreate")) http.add("found");
    body.push(
      ...handler("post", "/", [
        ...writeLine,
        ...allow(createRule, null),
        ...transaction(createCore("req.body"), decorated ? `res.status(201).json(${show(`found(result, ${q(T)})`)});` : `res.status(201).json(result);`, true, W),
      ]),
    );
    if (decorated) http.add("found");
  } else {
    if (decorated) http.add("found");
    body.push(
      ...handler("post", "/", [
        ...writeLine,
        ...allow(createRule, null),
        ...(refCheck("db", `validate(create${T}Schema, req.body)`).length ? [`const input = validate(create${T}Schema, req.body);`, ...refCheck("db", "input")] : []),
        `const [row] = await db.insert(${table}).values(${insertValues(refCheck("db", "x").length ? "input" : `validate(create${T}Schema, req.body)`)}).returning();`,
        `res.status(201).json(${decorated ? show(`found(row, ${q(T)})`) : "row"});`,
      ]),
    );
  }

  // ---- list ----
  /**
   * The lines that work out which rows a list holds (the caller, the filters in the query, the read scope) and the name
   * of the condition they leave (empty: every row). The CSV export is the same list, so it reads them the same way;
   * `scoped: false` leaves out the read rule's scope (an export with a rule of its own).
   */
  const listWhere = (scoped: boolean): { lines: string[]; where: string; sorted: boolean } => {
    drizzle.add("asc");
    const lines: string[] = [...userLine];
    const readRule = scoped ? ruleFor(r, "read") : undefined;
    // `?assignee=me` and the like: a user field's "me" is the caller's id.
    let queryExpr = "req.query";
    if (users.length) {
      rules.add("meQuery");
      queryExpr = `meQuery(req.query, user, ${strings(users.map((f) => f.name))})`;
    }
    const query = listQuery(r, model, queryExpr);
    for (const name of query.drizzle) drizzle.add(name);
    for (const name of query.list) list.add(name);
    lines.push(...query.lines);
    let where = query.where;
    if (readRule) {
      // A user who may read only their own rows lists only those (scope: their id); otherwise every row (null).
      auth.add("readScope");
      lines.push(`const scope = readScope(user, ${strings(readRule)});`);
      if (owner) {
        drizzle.add("and").add("eq");
        lines.push(`const visible = ${where ? `and(${where}, scope === null ? undefined : eq(${col(owner)}, scope))` : `scope === null ? undefined : eq(${col(owner)}, scope)`};`);
        where = "visible";
      }
    }
    if (archive) {
      // Archived rows are left out unless asked for: ?archived=true lists only them, ?archived=all both.
      rules.add("archivedWhere");
      drizzle.add("and");
      lines.push(`const listed = and(${where ? `${where}, ` : ""}archivedWhere(req.query, ${col("archivedAt")}, ${q(archived.filter)}));`);
      where = "listed";
    }
    if (W) {
      // Every row the list holds is in the open workspace; the filters, the search, the archive and the read scope narrow it further.
      wsUse.add("scoped");
      lines.push(`const inWorkspace = scoped(${table}, ws${where ? `, ${where}` : ""});`);
      where = "inWorkspace";
    }
    return { lines, where, sorted: query.sorted };
  };
  if (ops.has("list")) {
    const { lines, where, sorted } = listWhere(true);
    const keys = [order(table)];
    if (r.sort) {
      if (r.sort.caseInsensitive) drizzle.add("sql");
      keys.unshift(r.sort.caseInsensitive ? `sql\`lower(\${${col(r.sort.field)}})\`` : `asc(${col(r.sort.field)})`);
    }
    // `?sort=` goes first: the default order breaks its ties.
    if (sorted) keys.unshift("...sorted");
    const select = `db.select().from(${table})${where ? `.where(${where})` : ""}.orderBy(${keys.join(", ")})`;
    if (r.paginate) {
      list.add("pageParams");
      lines.push(
        `const { limit, offset } = pageParams(req.query, ${r.paginate.defaultLimit}, ${r.paginate.maxLimit});`,
        `const items = await ${select}.limit(limit).offset(offset);`,
        `res.json({ ${decorated ? `items: ${showAll("items")}` : "items"}, total: await db.$count(${table}${where ? `, ${where}` : ""}) });`,
      );
    } else {
      lines.push(decorated ? `res.json(${showAll(`await ${select}`)});` : `res.json(await ${select});`);
    }
    body.push(...handler("get", "/", lines));
  }

  // ---- CSV: the list as a spreadsheet, and rows from one ----
  const csv = r.csv;
  const csvUsed = new Set<string>();
  /** The second router of the file: GET /<path>.csv, mounted by app.ts beside the resource's own. */
  const csvTop: string[] = [];
  if (csv?.export) {
    const exportScoped = csv.exportRule === undefined;
    const { lines, where, sorted } = listWhere(exportScoped);
    if (csv.exportRule) {
      // Its own rule: checked first, before the query is read.
      auth.add("allow").add("userOf");
      if (!user) lines.unshift(`const user = userOf(res);`);
      lines.splice(1, 0, `allow(user, ${strings(csv.exportRule)});`);
    }
    const keys = [order(table)];
    if (r.sort) {
      if (r.sort.caseInsensitive) drizzle.add("sql");
      keys.unshift(r.sort.caseInsensitive ? `sql\`lower(\${${col(r.sort.field)}})\`` : `asc(${col(r.sort.field)})`);
    }
    if (sorted) keys.unshift("...sorted");
    const columns = csvColumnsOf(r, model);
    csvTop.push(``, `/** The CSV columns of ${T}: the export's header and what each cell is written as. */`, `const CSV_EXPORT = [${columns.map((c) => `[${q(c.name)}, ${q(c.type)}]`).join(", ")}] as const;`);
    lines.push(
      `const rows = await db.select().from(${table})${where ? `.where(${where})` : ""}.orderBy(${keys.join(", ")});`,
      `res.set({ "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": ${q(`attachment; filename="${r.path}.csv"`)} });`,
      `res.send(formatCsv([CSV_EXPORT.map(([name]) => name), ...rows.map((row) => CSV_EXPORT.map(([name, type]) => csvCell((row as Record<string, unknown>)[name], type)))]));`,
    );
    csvTop.push(``, `/** GET /${r.path}.csv: the rows of the list (its filters, its read scope) as CSV, a header line first. */`, `export function ${csvRouterName(r)}(db: Db): express.Router {`, `  const router = express.Router();`, ...handler("get", "/", lines), ``, `  return router;`, `}`);
    csvUsed.add("csvCell").add("formatCsv");
  }
  if (csv?.import) {
    const importRule = csv.importRule ?? createRule;
    const columns = csvColumnsOf(r, model).filter((c) => c.import);
    const refParents = r.allFields.filter((f) => f.isRef).map((f) => ({ f, parent: model.resources.find((p) => p.name === f.isRef!.resource)! }));
    const needUser = user || csv.importRule !== undefined || audited;
    const withHooks = hook("beforeCreate") || hook("afterCreate");
    top.push(
      ``,
      `/** The columns a CSV import reads for ${T}; the header may also name a ref by its parent's title field. */`,
      `const CSV_MAX_BYTES = 10 * 1024 * 1024;`,
      `const CSV_IMPORT: CsvColumn[] = [${columns.map((c) => `{ name: ${q(c.name)}, type: ${q(c.type)}, required: ${c.required}${c.aliases.length ? `, aliases: ${strings(c.aliases)}` : ""} }`).join(", ")}];`,
      `/** The columns of an export that an import leaves alone. */`,
      `const CSV_IGNORED = ${strings(csvColumnsOf(r, model).filter((c) => !c.import).map((c) => c.name))};`,
    );
    csvUsed.add("atLine").add("csvRows").add("parseCsv").add("readCsv").add("type CsvColumn");
    http.add("clientError");
    const refLines = refParents.flatMap(({ f, parent }) => {
      const pt = tableOf(model, parent.name);
      const title = parent.titleFields.length === 1 ? `${pt}.${parent.titleFields[0]}` : "null";
      csvUsed.add("resolveRef");
      if (W) wsUse.add("scoped");
      return [`if (typeof cells.${f.name} === "string") cells.${f.name} = await resolveRef(tx, { table: ${pt}, id: ${pt}.id, title: ${title}, what: ${q(singular(parent))}${W ? `, scope: scoped(${pt}, ws)` : ""} }, cells.${f.name}, ${q(f.name)});`];
    });
    const importLines = [
      ...(needUser ? (auth.add("userOf"), [`const user = userOf(res);`]) : []),
      ...wsLine,
      ...allow(importRule, null),
      `const rows = csvRows(parseCsv(await readCsv(req, CSV_MAX_BYTES)), CSV_IMPORT, CSV_IGNORED);`,
      `const imported = await db.transaction(async (tx) => {`,
      ...(withHooks ? [`  const ctx: HookContext = { db: tx };`] : []),
      `  const create = async (input: unknown) => {`,
      ...createCore("input").map((l) => `    ${l}`),
      `  };`,
      `  for (const { line, body: cells } of rows) {`,
      `    try {`,
      ...refLines.map((l) => `      ${l}`),
      `      await create(cells);`,
      `    } catch (e) {`,
      `      throw atLine(line, e, clientError);`,
      `    }`,
      `  }`,
      `  return rows.length;`,
      `});`,
      `res.status(201).json({ imported });`,
    ];
    if (withHooks) hooks.add("type HookContext");
    // /import is one segment, so no :id route takes it.
    body.push(...handler("post", "/import", importLines));
  }

  // ---- update hooks and rules shared by PUT, PATCH and counters ----
  const editableState = sm?.editable === true;
  const moved = (f: string): string => `body.${f} !== undefined && body.${f} !== row.${f}`;
  const archivedMoves = archivedParents((f) => `body.${f}!`, "tx", moved);
  const updateParents = (d: string): string[] => [
    ...parentChecks("update", (f) => `row.${f}`, d),
    // A row moved to another parent is added to that parent.
    ...parentChecks("create", (f) => `body.${f}!`, d, moved),
    ...(d === "tx" ? archivedMoves : []),
  ];
  const moveCheck = editableState ? [`if (body.${sm!.field} !== undefined && body.${sm!.field} !== row.${sm!.field}) await check${T}Move(tx, row, body.${sm!.field});`] : [];
  /** beforeUpdate, when declared, with the current row `row` and the change (`input`: the change's input type). */
  const beforeUpdate = (change: string, input: string): string[] =>
    hook("beforeUpdate")
      ? [bind("beforeUpdate", `(current: typeof row, change: Change<${input}>, ctx: HookContext) => Promise<void>`), `await beforeUpdate(row, ${change}, ctx);`]
      : [];
  const afterUpdate = (stored: string): string[] =>
    hook("afterUpdate") ? [bind("afterUpdate", "(current: typeof row, before: typeof row, ctx: HookContext) => Promise<void>"), `await afterUpdate(${stored}, row, ctx);`] : [];
  const updateHooks = hook("beforeUpdate") || hook("afterUpdate");
  const updateTx =
    updateHooks || whileParentRefs(r, "update").length > 0 || whileParentRefs(r, "create").length > 0 || editableState || emits(model, r, "updated") || joins.length > 0 || checked || archivedMoves.length > 0 || audited;
  /** The update rule's checks on the loaded `row`: read (404), then update (401/403), then not archived (409). */
  const updatePerms = [...readCheck("row"), ...allow(ruleFor(r, "update"), "row"), ...archivedGuard("row")];
  const updatedEvent = (stored: string): string[] => emit("updated", stored, "tx");
  /**
   * afterUpdate, when declared, with the stored row and the row before; then the response, or in a transaction the
   * transaction's value.
   */
  const answerUpdate = (stored: string): string[] =>
    hook("afterUpdate") || emits(model, r, "updated") || checked || audited
      ? [`const stored = found(${stored}, ${q(T)});`, ...checkRules("stored"), ...afterUpdate("stored"), ...auditLine("update", "row", "stored"), ...updatedEvent("stored"), `return stored;`]
      : [updateTx ? `return found(${stored}, ${q(T)});` : `res.json(${show(`found(${stored}, ${q(T)})`)});`];

  if (ops.has("get"))
    body.push(
      ...handler(
        "get",
        "/:id",
        ruleFor(r, "read") ? [...userLine, `const row = await ${loadCall("req.params.id")};`, ...readCheck("row"), `res.json(${show("row")});`] : [...wsLine, `res.json(${show(`await ${loadCall("req.params.id")}`)});`],
      ),
    );

  // ---- PUT ----
  if (ops.has("replace")) {
    // Optional fields left out are cleared; an immutable one keeps its value.
    const cleared = r.allFields.filter((f) => f.optional && !f.immutable).map((f) => `${f.name}: null`);
    const rules = [...updatePerms];
    const lines = updateTx
      ? [
          ...writeLine,
          ...transaction(
            [
              `const row = await ${loadCall("req.params.id", "tx")};`,
              ...rules,
              `const body = validate(replace${T}Schema, req.body);`,
              ...refCheck("tx", "body"),
              ...readLinks,
              ...updateParents("tx"),
              ...moveCheck,
              ...beforeUpdate(`{ op: "replace", input: body }`, "typeof body"),
              // PUT replaces the whole row: a link field left out is emptied, as an optional field left out is cleared.
              ...writeLinks("row.id", "tx", true),
              ...(cleared.length ? [] : [`if (Object.keys(body).length === 0) {`, `  return row;`, `}`]),
              `const [replaced] = await tx.update(${table}).set(${cleared.length ? `{ ${cleared.join(", ")}, ...body }` : "body"}).where(${byId("row.id")}).returning();`,
              ...answerUpdate("replaced"),
            ],
            `res.json(${show("result")});`,
            true,
            W,
          ),
        ]
      : rules.length
        ? [
            ...userLine,
            `const row = await ${loadCall("req.params.id")};`,
            ...rules,
            `const body = validate(replace${T}Schema, req.body);`,
            ...refCheck("db", "body"),
            ...(cleared.length ? [] : [`if (Object.keys(body).length === 0) {`, `  res.json(${show("row")});`, `  return;`, `}`]),
            `const [replaced] = await db.update(${table}).set(${cleared.length ? `{ ${cleared.join(", ")}, ...body }` : "body"}).where(${byId("row.id")}).returning();`,
            `res.json(${show(`found(replaced, ${q(T)})`)});`,
          ]
        : cleared.length
          ? [
              ...wsLine,
              `await ${loadCall("req.params.id")};`,
              `const body = validate(replace${T}Schema, req.body);`,
              ...refCheck("db", "body"),
              `const [row] = await db.update(${table}).set({ ${cleared.join(", ")}, ...body }).where(${byId("req.params.id")}).returning();`,
              `res.json(${show(`found(row, ${q(T)})`)});`,
            ]
          : [
              ...wsLine,
              `const row = await ${loadCall("req.params.id")};`,
              `const body = validate(replace${T}Schema, req.body);`,
              ...refCheck("db", "body"),
              `if (Object.keys(body).length === 0) {`,
              `  res.json(${show("row")});`,
              `  return;`,
              `}`,
              `const [replaced] = await db.update(${table}).set(body).where(${byId("row.id")}).returning();`,
              `res.json(${show(`found(replaced, ${q(T)})`)});`,
            ];
    body.push(...handler("put", "/:id", lines));
  }

  // ---- PATCH ----
  // A rule between two fields is checked against the row as it will be stored: a PATCH that sends only one side is
  // compared with the other as it is now (the schema alone cannot see the stored row).
  const compareLines = ops.has("update") && compareRules(r).length
    ? (http.add("HttpError"), [`const crossed = crossed${T}Rules({ ...row, ...body });`, `if (crossed) throw new HttpError(400, crossed.error, crossed.field);`])
    : [];
  if (ops.has("update")) {
    const lines = [
      `const row = await ${loadCall("req.params.id", updateTx ? "tx" : undefined)};`,
      ...updatePerms,
      `const body = validate(update${T}Schema, req.body);`,
      ...refCheck(updateTx ? "tx" : "db", "body"),
      ...readLinks,
      ...compareLines,
      ...(updateTx ? updateParents("tx") : []),
      ...moveCheck,
      ...beforeUpdate(`{ op: "update", input: body }`, "typeof body"),
      // PATCH changes only what is sent: a link field sent replaces its whole set.
      ...writeLinks("row.id", "tx"),
      `if (Object.keys(body).length === 0) {`,
      ...(updateTx ? [`  return row;`] : [`  res.json(${show("row")});`, `  return;`]),
      `}`,
      `const [updated] = await ${updateTx ? "tx" : "db"}.update(${table}).set(body).where(${byId("row.id")}).returning();`,
      ...answerUpdate("updated"),
    ];
    body.push(...handler("patch", "/:id", updateTx ? [...writeLine, ...transaction(lines, `res.json(${show("result")});`, true, W)] : [...userLine, ...lines]));
  }

  // ---- DELETE ----
  if (ops.has("delete")) {
    drizzle.add("eq");
    http.add("found");
    // Restrict children are checked before the delete, as v2 does: a child that also reaches this row through a
    // cascade ref would otherwise be deleted by the cascade, and Postgres would answer 204 instead of 409.
    // With beforeDelete they run inside its transaction, through tx.
    const deleteParents = parentChecks("delete", (f) => `row.${f}`, "tx");
    const deleted = emits(model, r, "deleted");
    const inTx = hook("beforeDelete") || deleteParents.length > 0 || deleted || audited;
    const d = inTx ? "tx" : "db";
    const perms = [...readCheck("row"), ...allow(ruleFor(r, "delete"), "row")];
    const guards = r.children
      .filter(({ ref }) => ref.onDelete === "restrict")
      .map(({ child, ref }) => {
        const c = model.resources.find((x) => x.name === child)!;
        const t = `schema.${tableConst(c.path)}`;
        return `if ((await ${d}.select({ id: ${t}.id }).from(${t}).where(${cond(t, "ws", [`eq(${t}.${ref.field}, req.params.id)`])}).limit(1)).length > 0) throw new HttpError(409, ${q(msg.hasChildren(r, c))});`;
      });
    if (guards.length) http.add("HttpError");
    const loadRow = inTx ? [`const row = await ${loadCall("req.params.id", "tx")};`] : perms.length ? [`const row = await ${loadCall("req.params.id")};`] : [];
    const lines = [
      ...loadRow,
      ...perms,
      ...deleteParents,
      ...guards,
      ...(hook("beforeDelete") ? [bind("beforeDelete", "(current: typeof row, ctx: HookContext) => Promise<void>"), `await beforeDelete(row, ctx);`] : []),
      deleted
        ? `const gone = found((await ${d}.delete(${table}).where(${byId("req.params.id")}).returning())[0], ${q(T)});`
        : `found((await ${d}.delete(${table}).where(${byId("req.params.id")}).returning({ id: ${col("id")} }))[0], ${q(T)});`,
      ...auditLine("delete", "row", "null"),
      ...(deleted ? emit("deleted", "gone", d) : []),
    ];
    body.push(...handler("delete", "/:id", inTx ? [...writeLine, ...transaction(lines, `res.status(204).end();`, false, W)] : [...userLine, ...lines, `res.status(204).end();`]));
  }

  // ---- nested lists ----
  for (const { child, ref } of nested) {
    drizzle.add("asc");
    const c = `schema.${tableConst(child.path)}`;
    const childRead = ruleFor(child, "read");
    const lines = [...(user || needsUser(child) ? [`const user = userOf(res);`] : []), ...wsLine];
    if (ruleFor(r, "read")) lines.push(`const row = await ${loadCall("req.params.id")};`, ...readCheck("row"));
    else lines.push(`await ${loadCall("req.params.id")};`);
    const wheres = [`eq(${c}.${ref.field}, req.params.id)`];
    if (childRead) {
      auth.add("readScope");
      lines.push(`const scope = readScope(user, ${strings(childRead)});`);
      if (child.owner) wheres.push(`scope === null ? undefined : eq(${c}.${child.owner}, scope)`);
    }
    if (child.archive) {
      drizzle.add("isNull");
      wheres.push(`isNull(${c}.archivedAt)`);
    }
    const where = cond(c, "ws", wheres);
    if (user || needsUser(child)) auth.add("userOf");
    lines.push(`res.json(await db.select().from(${c}).where(${where}).orderBy(${order(c)}));`);
    body.push(...handler("get", `/:id/${child.path}`, lines));
  }

  // ---- linked rows: GET /<path>/:id/<other path> ----
  for (const j of joins) {
    const target = model.resources.find((x) => x.name === j.target)!;
    const t = tableOfResource(target);
    const jt = joinTable(j.table);
    drizzle.add("asc").add("eq").add("getTableColumns");
    const lines = [...userLine];
    if (ruleFor(r, "read")) lines.push(`const row = await ${loadCall("req.params.id")};`, ...readCheck("row"));
    else lines.push(`await ${loadCall("req.params.id")};`);
    lines.push(
      `res.json(`,
      `  await db`,
      `    .select(getTableColumns(${t}))`,
      `    .from(${t})`,
      `    .innerJoin(${jt}, eq(${jt}.${j.otherProp}, ${t}.id))`,
      `    .where(${cond(t, "ws", [`eq(${jt}.${j.ownProp}, req.params.id)`])})`,
      `    .orderBy(${order(t)}),`,
      `);`,
    );
    body.push(...handler("get", `/:id/${target.path}`, lines));
  }

  // ---- counters ----
  for (const counter of r.counters) {
    const f = r.allFields.find((x) => x.name === counter.field)!;
    const floor = Math.max(counter.floor ?? f.min ?? INT_MIN, INT_MIN);
    const ceiling = Math.min(counter.ceiling ?? f.max ?? INT_MAX, INT_MAX);
    drizzle.add("and").add("sql");
    http.add("HttpError").add("integerInput");
    const field = col(counter.field);
    const counterTx = updateHooks || whileParentRefs(r, "update").length > 0 || emits(model, r, "updated") || checked || audited;
    const result = counterTx ? "updated" : "row";
    const counterLoad = loadCall("req.params.id", counterTx ? "tx" : undefined);
    const perms = [...readCheck("row"), ...allow(actionRule(r, counter.action), "row"), ...archivedGuard("row")];
    const lines = [
      counterTx || perms.length ? `const row = await ${counterLoad};` : `await ${counterLoad};`,
      ...perms,
      ...(counterTx ? parentChecks("update", (x) => `row.${x}`, "tx") : []),
      `const delta = integerInput(req.body, ${q(counter.input)});`,
      ...beforeUpdate(`{ op: "counter", action: ${q(counter.action)}, delta }`, "never"),
      `const next = sql\`\${${field}} + \${delta}::numeric\`;`,
      `const [${result}] = await ${counterTx ? "tx" : "db"}`,
      `  .update(${table})`,
      `  .set({ ${counter.field}: sql\`(\${next})::integer\` })`,
      `  .where(${cond(table, "ws", [`eq(${col("id")}, req.params.id)`, `sql\`\${next} between ${floor} and ${ceiling}\``])})`,
      `  .returning();`,
      `if (!${result}) {`,
      `  await ${counterLoad};`,
      `  throw new HttpError(409, delta < 0 ? ${q(`${counter.field} cannot go below ${floor}`)} : ${q(`${counter.field} cannot go above ${ceiling}`)});`,
      `}`,
      ...(checked ? checkRules(result) : []),
      ...afterUpdate(result),
      ...auditLine(counter.action, "row", result),
      ...emit("updated", result, "tx"),
    ];
    body.push(
      ...handler(
        "post",
        `/:id/${counter.action}`,
        counterTx
          ? [...writeLine, ...transaction([...lines, `return ${result};`], `res.json(${show("result")});`, true, W)]
          : [...userLine, ...lines, `res.json(${show(result)});`],
      ),
    );
  }

  // ---- custom actions ----
  // A resource with only hooks and actions keeps the hooks runtime's actionRoute; with any business rule on the
  // action's way (permissions, whileParent, an event, aggregates) the route is written out here.
  const richActions = user || W || audited || whileParentRefs(r, "update").length > 0 || decorated || archive || actions.some((a) => emits(model, r, a.name));
  if (actions.length && !richActions) hooks.add("actionRoute");
  for (const a of actions) {
    if (!richActions) {
      body.push(``, `  router.post(${q(`/:id/${a.name}`)}, actionRoute(${load}, custom.${actionExportName(a.name)}, db));`);
      continue;
    }
    body.push(
      ...handler("post", `/:id/${a.name}`, [
        ...writeLine,
        ...transaction(
          [
            `const row = await ${loadCall("req.params.id", "tx")};`,
            ...readCheck("row"),
            ...allow(actionRule(r, a.name), "row"),
            ...archivedGuard("row"),
            ...parentChecks("update", (x) => `row.${x}`, "tx"),
            `const done = await custom.${actionExportName(a.name)}(row, req.body, ctx);`,
            ...auditLine(a.name, "row", "done"),
            ...emit(a.name, "done", "tx"),
            `return done;`,
          ],
          `res.json(${show("result")});`,
          true,
          W,
        ),
      ]),
    );
  }

  // ---- transitions ----
  if (sm) {
    const transitionsName = `${T[0]!.toLowerCase()}${T.slice(1)}Transitions`;
    http.add("HttpError");
    drizzle.add("and").add("eq");
    hooks.add("type Tx");
    const state = `row.${sm.field}`;
    const singular = T.replace(/(?!^)([A-Z])/g, " $1").toLowerCase();
    const fns: string[] = [];
    for (const t of transitions) {
      const lines: string[] = [];
      lines.push(
        `if (!${strings(t.from)}.includes(${state})) throw new HttpError(409, \`cannot ${t.name} ${article(singular)} ${singular} that is \${${state}}; it must be ${t.from.join(" or ")}\`);`,
      );
      for (const g of t.guards) {
        const child = model.resources.find((x) => x.name === g.child)!;
        const ct = tableOf(model, child.name);
        const use = new Set<string>();
        const conds = [`eq(${ct}.${g.field}, row.id)`, ...whereCode(g.where, child, ct, use)];
        for (const u of use) drizzle.add(u);
        const guardWhere = cond(ct, "row.workspaceId", conds);
        const count = `${g.child[0]!.toLowerCase()}${g.child.slice(1)}Count`;
        const bounds = [g.min !== undefined ? `${count} < ${g.min}` : null, g.max !== undefined ? `${count} > ${g.max}` : null].filter(Boolean).join(" || ");
        const want = g.min !== undefined && g.max !== undefined ? `${g.min} to ${g.max}` : g.min !== undefined ? `at least ${g.min}` : `at most ${g.max}`;
        const message = g.message !== undefined ? q(g.message) : `\`cannot ${t.name} this ${singular}: it has \${${count}} ${child.path.replace(/-/g, " ")}${whereWords(g.where)}; it needs ${want}\``;
        lines.push(`const ${count} = await tx.$count(${ct}, ${guardWhere});`, `if (${bounds}) throw new HttpError(409, ${message});`);
      }
      lines.push(
        `const [moved] = await tx.update(${table}).set({ ${sm.field}: ${q(t.to)} }).where(${cond(table, "row.workspaceId", [`eq(${col("id")}, row.id)`, `eq(${col(sm.field)}, ${state})`])}).returning();`,
        `if (!moved) throw new HttpError(409, ${q(`the ${singular} changed while it was being moved; try again`)});`,
        ...(checked ? [`await check${T}Rules(tx, moved);`] : []),
      );
      if (t.effect) {
        hooks.add("type HookContext");
        lines.push(`const done = await custom.${exportName(t.name)}(moved, row, body, { db: tx${W ? ", workspaceId: row.workspaceId" : ""} });`);
      } else lines.push(`const done = moved;`);
      if (emits(model, r, t.name)) {
        enqueue = true;
        lines.push(`await enqueue(tx, ${q(`${T}.${t.name}`)}, ${q(T)}, done);`);
      }
      lines.push(`return done;`);
      fns.push(
        ``,
        `  /** POST /${r.path}/:id/${t.name}: ${t.from.join(" or ")} -> ${t.to}${t.guards.length ? `, with ${t.guards.length} guard${t.guards.length > 1 ? "s" : ""}` : ""}${t.effect ? `, then ${exportName(t.name)} in ${kebab(T)}.custom.ts` : ""}. */`,
        `  async ${q(t.name)}(tx: Tx, row: schema.${T}, ${t.effect ? "body" : "_body"}: unknown): Promise<schema.${T}> {`,
        ...lines.map((l) => `    ${l}`),
        `  },`,
      );
    }
    top.push(
      ``,
      `/**`,
      ` * The transitions of ${T}.${sm.field}: each moves one loaded row inside the caller's transaction and answers the moved row;`,
      ` * a row that is not in a from-state, or that a guard refuses, is a 409 and nothing is written. The routes below call`,
      ` * them, and so do the scheduled jobs (src/server/jobs.ts).`,
      ` */`,
      `export const ${transitionsName} = {`,
      ...fns.slice(1),
      `};`,
    );
    if (editableState) {
      // A PATCH or PUT that sets the state moves it along a transition: the first whose from holds the current state
      // and whose to is the new one, with that transition's guards.
      const cases: string[] = [];
      for (const t of transitions) {
        for (const from of t.from) {
          const guardLines: string[] = [];
          for (const g of t.guards) {
            const child = model.resources.find((x) => x.name === g.child)!;
            const ct = tableOf(model, child.name);
            const use = new Set<string>();
            const conds = [`eq(${ct}.${g.field}, row.id)`, ...whereCode(g.where, child, ct, use)];
            for (const u of use) drizzle.add(u);
            const bounds = [g.min !== undefined ? `n < ${g.min}` : null, g.max !== undefined ? `n > ${g.max}` : null].filter(Boolean).join(" || ");
            guardLines.push(
              `{`,
              `  const n = await tx.$count(${ct}, ${cond(ct, "row.workspaceId", conds)});`,
              `  if (${bounds}) throw new HttpError(409, ${q(g.message ?? `cannot move this ${singular} to ${t.to}: its ${child.path.replace(/-/g, " ")}${whereWords(g.where)} do not allow it`)});`,
              `}`,
            );
          }
          cases.push(`if (from === ${q(from)} && to === ${q(t.to)}) {`, ...guardLines.map((l) => `  ${l}`), `  return;`, `}`);
        }
      }
      top.push(
        ``,
        `/** A ${sm.field} sent to PATCH or PUT must be a move some transition allows from the current one (else 409). */`,
        `async function check${T}Move(tx: Tx, row: schema.${T}, to: string): Promise<void> {`,
        `  const from = row.${sm.field};`,
        ...cases.map((l) => `  ${l}`),
        `  throw new HttpError(409, \`${article(singular)[0]!.toUpperCase()}${article(singular).slice(1)} ${singular} cannot move from \${from} to \${to}\`);`,
        `}`,
      );
    }
    for (const t of transitions) {
      body.push(
        ...handler("post", `/:id/${t.name}`, [
          ...writeLine,
          ...transaction(
            [
              `const row = await ${loadCall("req.params.id", "tx")};`,
              ...readCheck("row"),
              ...allow(actionRule(r, t.name), "row"),
              ...archivedGuard("row"),
              ...parentChecks("update", (x) => `row.${x}`, "tx"),
              ...(audited
                ? [`const done = await ${transitionsName}[${q(t.name)}](tx, row, req.body);`, ...auditLine(t.name, "row", "done"), `return done;`]
                : [`return ${transitionsName}[${q(t.name)}](tx, row, req.body);`]),
            ],
            `res.json(${show("result")});`,
            true,
            W,
          ),
        ]),
      );
    }
  }

  // ---- archive and restore ----
  if (archive) {
    http.add("HttpError").add("found");
    for (const name of ["archive", "restore"] as const) {
      const lines = [
        `const row = await ${loadCall("req.params.id", "tx")};`,
        ...readCheck("row"),
        ...allow(actionRule(r, name), "row"),
        `if (${name === "archive" ? "row.archivedAt" : "!row.archivedAt"}) throw new HttpError(409, ${q(name === "archive" ? archived.already : archived.not)});`,
        `const done = found((await tx.update(${table}).set({ archivedAt: ${name === "archive" ? "new Date()" : "null"} }).where(${byId("row.id")}).returning())[0], ${q(T)});`,
        ...auditLine(name, "row", "done"),
        ...emit(name, "done", "tx"),
        `return done;`,
      ];
      body.push(...handler("post", `/:id/${name}`, [...writeLine, ...transaction(lines, `res.json(${show("result")});`, true, W)]));
    }
  }

  // ---- link helpers ----
  if (W && joins.length) wsUse.add("scoped");
  top.push(...linkHelpers(r, model, W));

  // ---- aggregates and link ids: worked out when a row is answered ----
  if (decorated) {
    drizzle.add("inArray").add("and").add("sql");
    hooks.add("type Tx");
    const lines: string[] = [];
    const fields: string[] = [];
    let usesMoney = false;
    for (const j of joins) {
      const jt = joinTable(j.table);
      drizzle.add("asc");
      lines.push(
        `const ${j.field} = new Map<string, string[]>();`,
        `for (const x of await q.select({ key: ${jt}.${j.ownProp}, value: ${jt}.${j.otherProp} }).from(${jt}).where(inArray(${jt}.${j.ownProp}, ids)).orderBy(asc(${jt}.${j.otherProp}))) {`,
        `  ${j.field}.set(x.key, [...(${j.field}.get(x.key) ?? []), x.value]);`,
        `}`,
      );
      fields.push(`${j.field}: ${j.field}.get(row.id) ?? []`);
    }
    for (const a of aggs) {
      const child = model.resources.find((x) => x.name === a.child)!;
      const ct = tableOf(model, child.name);
      const use = new Set<string>();
      const conds = [`inArray(${ct}.${a.ref}, ids)`, ...whereCode(a.where, child, ct, use)];
      for (const u of use) drizzle.add(u);
      const aggWhere = W ? cond(ct, "ws", conds) : `and(${conds.join(", ")})`;
      // Money: the column holds minor units, so the database adds, compares and counts them as whole numbers (text,
      // so a total past 2^53 stays exact) and the answer is a decimal string at the currency's scale.
      const money = a.currency !== undefined;
      const value = money
        ? a.op === "avg"
          ? `sql<string>\`cast(coalesce(sum(\${${ct}.${a.field}}), 0) as text) || ':' || count(\${${ct}.${a.field}})\``
          : a.op === "sum"
            ? `sql<string>\`cast(coalesce(sum(\${${ct}.${a.field}}), 0) as text)\``
            : `sql<string | null>\`cast(${a.op}(\${${ct}.${a.field}}) as text)\``
        : a.op === "count"
          ? "sql<number>`count(*)`.mapWith(Number)"
          : a.op === "sum"
            ? `sql<number>\`coalesce(sum(\${${ct}.${a.field}}), 0)\`.mapWith(Number)`
            : `sql<number | null>\`${a.op}(\${${ct}.${a.field}})\`.mapWith(Number)`;
      lines.push(
        `const ${a.name} = new Map((await q.select({ key: ${ct}.${a.ref}, value: ${value} }).from(${ct}).where(${aggWhere}).groupBy(${ct}.${a.ref})).map((x) => [x.key, x.value]));`,
      );
      if (money) {
        const scale = scaleOf(a.currency!);
        const one = a.op === "avg" ? `(() => { const [sum, n] = (${a.name}.get(row.id) ?? "0:0").split(":"); return n === "0" ? null : decimalOfMinor(divideHalfEven(BigInt(sum!), BigInt(n!)), ${scale}); })()` : a.op === "sum" ? `decimalOfMinor(${a.name}.get(row.id) ?? "0", ${scale})` : `(${a.name}.get(row.id) ?? null) === null ? null : decimalOfMinor(${a.name}.get(row.id)!, ${scale})`;
        fields.push(`${a.name}: ${one}`);
        usesMoney = true;
      } else fields.push(`${a.name}: ${a.name}.get(row.id) ?? ${a.op === "count" || a.op === "sum" ? "0" : "null"}`);
    }
    if (usesMoney) moneyKinds = true;
    top.push(
      ``,
      `/** ${T} rows as answered: each with ${[...aggs.map((a) => a.name), ...joins.map((j) => `${j.field} (the ids of its ${j.label})`)].join(", ")}. */`,
      `async function presentAll(q: Db | Tx, ${W ? "ws: string, " : ""}rows: schema.${T}[]) {`,
      `  if (rows.length === 0) return [];`,
      `  const ids = rows.map((row) => row.id);`,
      ...lines.map((l) => `  ${l}`),
      `  return rows.map((row) => ({ ...row, ${fields.join(", ")} }));`,
      `}`,
      ``,
      `/** One ${T} row as answered (see presentAll). */`,
      `const present = async (q: Db | Tx, ${W ? "ws: string, " : ""}row: schema.${T}) => (await presentAll(q, ${W ? "ws, " : ""}[row]))[0]!;`,
    );
  }

  if (checked) top.push(``, ...checkFunction(r, model, needs, W));
  if (body.some((l) => l.includes("const ctx: HookContext"))) hooks.add("type HookContext");
  if (txRuntime || decorated || audited) hooks.add("type Tx");
  if (user || audited) auth.add("userOf");

  const schemas = [
    `create${T}Schema`,
    ...(ops.has("replace") ? [`replace${T}Schema`] : []),
    ...(ops.has("update") ? [`update${T}Schema`] : []),
    ...(ops.has("update") && compareRules(r).length ? [`crossed${T}Rules`] : []),
  ];
  // A resource with file fields checks the uploads a body names, after the schema has checked its shape (see checkFiles).
  const checks = fileChecks(r);
  if (checks.length) {
    http.delete("validate");
    http.add("validate as validateBody");
    top.push(
      ``,
      `/** The uploads ${T}'s file fields may name: their types and limits, and what a refusal says. */`,
      `const FILE_FIELDS: FileField[] = ${JSON.stringify(checks, null, 2).replace(/^/gm, "").replace(/\n/g, "\n")};`,
      ``,
      `/** validate(), then the check that each file a body names was uploaded and is one the field takes. */`,
      `const validate = <S extends z.ZodType>(schema: S, input: unknown): z.output<S> => checkFiles(FILE_FIELDS, validateBody(schema, input));`,
    );
  }
  const sorted = (names: Set<string>): string => [...names].sort((a, b) => (a.toLowerCase() < b.toLowerCase() ? -1 : 1)).join(", ");
  const out: string[] = [HEADER, `import express from "express";`];
  if (checks.length) out.push(`import type { z } from "zod";`);
  if (drizzle.size) out.push(`import { ${sorted(drizzle)} } from "drizzle-orm";`);
  out.push(
    `import { ${schemas.join(", ")} } from "../shared/${kebab(T)}.ts";`,
    `import type { Db } from "../db/client.ts";`,
    `import * as schema from "../db/schema.ts";`,
    `import { ${sorted(http)} } from "./http.ts";`,
  );
  if (list.size) out.push(`import { ${sorted(list)} } from "./list.ts";`);
  if (checks.length) out.push(`import { ${["checkFiles", ...fileUse, "type FileField"].sort((x, y) => (x.replace("type ", "").toLowerCase() < y.replace("type ", "").toLowerCase() ? -1 : 1)).join(", ")} } from "./files.ts";`);
  if (csvUsed.size) out.push(`import { ${[...csvUsed].sort((a, b) => (a.replace("type ", "").toLowerCase() < b.replace("type ", "").toLowerCase() ? -1 : 1)).join(", ")} } from "./csv.ts";`);
  if (numbers.size) out.push(`import { ${sorted(numbers)} } from "./numbers.ts";`);
  if (rules.size) out.push(`import { ${sorted(rules)} } from "./rules.ts";`);
  if (auth.size) out.push(`import { ${sorted(auth)} } from "./auth.ts";`);
  if (custom) out.push(`import * as custom from "./${kebab(T)}.custom.ts";`);
  if (hooks.size) out.push(`import { ${sorted(hooks)} } from "./hooks.ts";`);
  if (moneyKinds) out.push(`import { decimalOfMinor, divideHalfEven } from "../shared/kinds.ts";`);
  if (auditUse.size) out.push(`import { ${sorted(auditUse)} } from "./audit.ts";`);
  if (wsUse.size) out.push(`import { ${sorted(wsUse)} } from "./workspaces.ts";`);
  if (enqueue) out.push(`import { enqueue } from "./events.ts";`);
  out.push(
    ...top,
    ``,
    `/** ${T} rows at /${r.path}: only the operations the spec declares. */`,
    `export function ${routerName(r)}(db: Db): express.Router {`,
    `  const router = express.Router();`,
    ...(r.deprecatedFields.length ? [`  router.use(hideFields(${strings(r.deprecatedFields.map((f) => f.name))}));`] : []),
    ...body,
    ``,
    `  return router;`,
    `}`,
    ...csvTop,
  );
  return `${out.join("\n")}\n`;
}

/** "a" or "an" before a word. */
const article = (word: string): string => (/^[aeiou]/i.test(word) ? "an" : "a");

/**
 * With `ui` (the CLI's `--ui`), `GET /` redirects to `/ui/` and the runtime's `web()` serves the built UI under
 * `/ui`, before the 404 handler. Without it the text is the backend-only app.
 */
export function renderApp(model: ApiModel, options: { ui?: boolean } = {}): string {
  const ui = options.ui === true;
  /** Who may upload, when the app has auth and an uploader needs to be someone (see uploadRule). */
  const rule = usesFiles(model) ? uploadRule(model) : undefined;
  const uploads = rule !== undefined;
  const login = model.auth?.providers !== undefined;
  const W = hasWorkspaces(model);
  return `${[
    HEADER,
    `import express from "express";`,
    `import type { Db } from "../db/client.ts";`,
    `import { DB_MESSAGES } from "../db/messages.ts";`,
    `import { errorHandler, notFound, registerDbMessages } from "./http.ts";`,
    ...model.resources.map((r) => `import { ${routerName(r)}${r.csv?.export ? `, ${csvRouterName(r)}` : ""} } from "./${kebab(r.name)}-router.ts";`),
    ...(usesFiles(model) ? [`import { filesRouter } from "./files.ts";`] : []),
    ...(ui ? [`import { web } from "./web.ts";`] : []),
    ...(model.auth ? [`import { ${uploads ? "allow, " : ""}authenticate${model.auth.custom || login ? "" : ", headerUser"}${uploads ? ", userOf" : ""} } from "./auth.ts";`] : []),
    ...(login ? [`import { createLogin } from "./login.ts";`] : []),
    ...(W ? [`import { createWorkspaces, workspaceOf } from "./workspaces.ts";`] : []),
    ...(model.audit ? [`import { auditRouter } from "./audit.ts";`] : []),
    ...(model.auth?.custom ? [`import { identify } from "./auth.custom.ts";`] : []),
    ``,
    login ? `export function createApp(db: Db, env: NodeJS.ProcessEnv = process.env): express.Express {` : `export function createApp(db: Db): express.Express {`,
    `  registerDbMessages(DB_MESSAGES);`,
    ...(login
      ? [
          ...(W ? [`  const workspaces = createWorkspaces(db, { roles: ${JSON.stringify(model.auth!.roles)}${model.auth!.defaultRole !== undefined ? `, defaultRole: ${JSON.stringify(model.auth!.defaultRole)}` : ""} });`] : []),
          `  const login = createLogin(db, { roles: ${JSON.stringify(model.auth!.roles)}, providers: ${JSON.stringify(model.auth!.providers)}${model.auth!.defaultRole !== undefined ? `, defaultRole: ${JSON.stringify(model.auth!.defaultRole)}` : ""} }, env${W ? ", workspaces" : ""});`,
          `  const app = express();`,
          `  app.all("/api/auth/{*splat}", login.handler);`,
        ]
      : [`  const app = express();`]),
    `  app.use(express.json({ strict: false }));`,
    ...(model.auth
      ? [login ? `  app.use(authenticate(login.identify));` : model.auth.custom ? `  app.use(authenticate(identify));` : `  app.use(authenticate((req) => headerUser(req, ${JSON.stringify(model.auth.roles)})));`]
      : []),
    ...(W ? [`  app.use("/api/workspaces", workspaces.router());`] : []),
    ...(model.audit ? [`  app.use("/audit", auditRouter(db, { readers: ${JSON.stringify(model.audit.readers)}, workspaces: ${W} }));`] : []),
    ...(ui ? [`  app.get("/", (_req, res) => {`, `    res.redirect("/ui/");`, `  });`] : []),
    ...(usesFiles(model)
      ? [`  app.use("/files", filesRouter({ accept: ${strings(appAccept(model))}, maxBytes: ${appMaxBytes(model)}${uploads ? `, check: (res) => allow(userOf(res), ${strings(rule)})` : ""}${W ? ", workspace: workspaceOf" : ""} }));`]
      : []),
    ...model.resources.flatMap((r) => [
      ...(r.csv?.export ? [`  app.use(${q(`/${r.path}.csv`)}, ${csvRouterName(r)}(db));`] : []),
      `  app.use(${q(`/${r.path}`)}, ${routerName(r)}(db));`,
    ]),
    ...(ui ? [`  app.use("/ui", web());`] : []),
    `  app.use(notFound);`,
    `  app.use(errorHandler);`,
    `  return app;`,
    `}`,
  ].join("\n")}\n`;
}
