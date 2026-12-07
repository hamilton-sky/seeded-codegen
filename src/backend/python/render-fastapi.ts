// Renders server/routers/<module>.py (one FastAPI router per resource, the TypeScript app's HTTP contract on
// SQLAlchemy; src/backend/render-express.ts is the reference) and server/app.py: create_app(db) with the body reader,
// every router and the error handlers of server/http.py. Handlers are sync `def`s (FastAPI runs them in its
// threadpool); each one's database work runs inside db.transaction(): the process-wide lock and one transaction.
import { hasWorkspaces, isAudited, type ApiModel, type ModelResource } from "../../model/api-model";
import type { HookName } from "../../http/spec";
import { declaresCustom } from "../render-custom";
import { actionRule, columnOf, emits, needsUser, ruleFor, whereWords, whileParentRefs, type WriteOp } from "../render-rules";
import type { Rule } from "../../http/spec";
import { attrName, columnName, fromImport, importNames, moduleName, pyNum, pyStr, tableVar } from "./names";
import { actionFunctionName, customModule } from "./render-custom";
import { compareRules } from "../../model/compare";
import { decimalOf, scaleOf } from "../../model/formats";
import { msg } from "../../model/field-kinds";
import { appAccept, appMaxBytes, csvColumnsOf, fileChecks, usesFiles } from "../../model/files";
import { HEADER, INT_MAX, INT_MIN } from "./render-pydantic";
import { article, fstr, pyTuple, pyWhere } from "./render-rules";
import { decorates, joinRef, linkHelpers, listQuery, setLinkFn } from "./render-lists";
import { archiveMessages, archivedParentMessage, capacityRules, hasWriteChecks, monotonicRules, numberRule, overlapRules, userFields } from "../../model/rules";

const modelMod = (r: ModelResource): string => `${moduleName(r)}_model`;
const tableMod = (r: ModelResource): string => `${moduleName(r)}_table`;
const tableRef = (r: ModelResource): string => `${tableMod(r)}.${tableVar(r)}`;
const col = (r: ModelResource, field: string): string => `${tableRef(r)}.c[${pyStr(columnName(field))}]`;

/** Whether a line of handler code reads the caller (the name `user`, not the text "user" in a rule). */
const usesUser = (line: string): boolean => /\buser\b(?!")/.test(line);

/**
 * The body with `user = user_of(request)` put in front of the first top-level line that reads the caller or opens the
 * transaction; nothing when no line reads the caller. With workspaces the open workspace comes first of all (after the
 * id of the path): `ws = workspace_of(request)`, so nobody signed in is a 401 before the body is read, as the TypeScript
 * app answers.
 */
function withUser(body: string[], workspaces: boolean): string[] {
  if (workspaces) {
    const lead = body[0]?.startsWith("row_id = path_id(") ? 1 : 0;
    return [...body.slice(0, lead), ...(body.some(usesUser) ? [`user = user_of(request)`] : []), `ws = workspace_of(request)`, ...body.slice(lead)];
  }
  if (!body.some(usesUser)) return body;
  const at = body.findIndex((l) => !l.startsWith(" ") && (l.startsWith("with ") || usesUser(l)));
  return [...body.slice(0, at), `user = user_of(request)`, ...body.slice(at)];
}

/** Whether a line of handler code reads the loaded row `current`. */
const readsCurrent = (line: string): boolean => /\bcurrent\b/.test(line);

/** A handler: the decorator, then `def <name>(request: Request) -> <type>:` and its body. */
function handler(decorator: string, name: string, returns: string, doc: string, body: string[], workspaces = false): string[] {
  return [``, `    ${decorator}`, `    def ${name}(request: Request) -> ${returns}:`, `        """${doc}"""`, ...withUser(body, workspaces).map((l) => `        ${l}`)];
}

const get = (path: string): string => `@routes.api_route(${pyStr(path)}, methods=["GET", "HEAD"])`;

/** `snake_case` of a route name for a Python function: `mark-paid` -> `mark_paid`. */
const fn = (name: string): string => name.replace(/-/g, "_");

export function renderRouter(r: ModelResource, model: ApiModel): string {
  const T = r.name;
  const M = `${modelMod(r)}.${T}`;
  const ops = new Set(r.operations);
  // With workspaces every handler works in the caller's open workspace `ws`, and every query on a resource's rows goes
  // through scoped() (server/workspaces.py); with an audit log, a write also records who did it (server/audit.py).
  const W = hasWorkspaces(model);
  const audited = isAudited(model, r);
  const wsUse = new Set<string>();
  const auditUse = new Set<string>();
  const handle = (decorator: string, name: string, returns: string, doc: string, body: string[]): string[] => handler(decorator, name, returns, doc, body, W);
  /** The conditions on the rows of the table `t`: with workspaces scoped(t, ws, ...), else the plain list. `w` is the workspace's expression. */
  const scope = (t: string, conds: string[], w = "ws"): string => {
    if (!W) return conds.join(", ");
    wsUse.add("scoped");
    return `scoped(${t}, ${w}${conds.length ? `, ${conds.join(", ")}` : ""})`;
  };
  /** `load(conn, row_id)`, or `load(conn, ws, row_id)` with workspaces. */
  const loadCall = (id: string): string => `load(conn, ${W ? "ws, " : ""}${id})`;
  /** The context every hook and action gets. */
  const hookContext = (w = "ws"): string => `HookContext(db=conn${W ? `, workspace_id=${w}` : ""})`;
  /** The line that records a change in the audit log, in the change's transaction. */
  const auditLine = (action: string, before: string, after: string): string[] => {
    if (!audited) return [];
    auditUse.add("audit").add("actor_of");
    return [`audit(conn, actor_of(user), resource=${pyStr(T)}, action=${pyStr(action)}, before=${before}, after=${after})`];
  };
  const nested = r.children
    .filter(({ ref }) => ref.nestedList)
    .map(({ child, ref }) => ({ child: model.resources.find((c) => c.name === child)!, ref }));
  const restrict = r.children
    .filter(({ ref }) => ref.onDelete === "restrict")
    .map(({ child, ref }) => ({ child: model.resources.find((c) => c.name === child)!, ref }));
  const refs = r.allFields.filter((f) => f.isRef);
  const parents = refs.map((f) => ({ field: f, parent: model.resources.find((p) => p.name === f.isRef!.resource)! }));
  const byId = `${col(r, "id")} == row_id`;
  // Hooks and actions (server/<module>_custom.py): a resource without them renders exactly as before.
  const custom = declaresCustom(r);
  const C = customModule(r);
  const hook = (h: HookName): boolean => r.hooks?.includes(h) ?? false;
  const actions = r.actions ?? [];
  const updateHooks = hook("beforeUpdate") || hook("afterUpdate");
  /** A query row as the resource's row model, the type every hook and action takes. */
  const rowModel = (row: string): string => `${M}.model_validate(${row}._mapping)`;
  // The business rules (spec.ts: stateMachine, whileParent, aggregates; render-express.ts is the reference): a resource
  // without them renders exactly as before too.
  const sm = r.sm;
  const transitions = sm?.transitions ?? [];
  const aggs = r.aggs;
  const joins = r.joins;
  // Aggregates and link ids are added to every row the routes answer (present, below).
  const decorated = decorates(r);
  const editable = sm?.editable === true;
  const wpUpdate = whileParentRefs(r, "update");
  // check_move reads the children only when some transition has a guard.
  const moveGuards = transitions.some((t) => t.guards.length > 0);
  const wpDelete = whileParentRefs(r, "delete");
  // The Phase 2 rules (src/model/rules.ts): archive, record numbers, and the checks of other rows after a write.
  const archive = r.archive === true;
  const checked = hasWriteChecks(r);
  const numbered = numberRule(r);
  const archived = archiveMessages(r);
  // Permissions and ownership (spec.ts: owner, permissions; render-express.ts is the reference).
  const owner = r.owner;
  const user = needsUser(r);
  const authNames = new Set<string>();
  // An action with a rule on its way (permissions, whileParent, aggregates, archive) is written out here, not through action_route.
  const richActions = user || W || audited || wpUpdate.length > 0 || decorated || archive || actions.some((a) => emits(model, r, a.name));
  // `?assignee=me` and the like: a user field's "me" is the caller's id.
  const users = userFields(r);
  const meLines = (): string[] => (users.length ? [`params = rules.me_query(request.query_params, user, (${users.map((f) => pyStr(f.name)).join(", ")},))`] : []);
  // What a where in this router needs imported: datetime, when a where compares with "today".
  const needs: { today?: boolean } = {};
  /** The row `row_id` of this resource, as a condition (in the open workspace with workspaces). */
  const byIdS = scope(tableRef(r), [byId]);
  /** The file fields of the resource (their "no such file" messages by column): with workspaces each upload named must be this workspace's. */
  const fileNames = W ? fileChecks(r) : [];

  // Webhooks (server/events.py): an event the spec lists is queued in the write's transaction.
  let enqueued = false;
  /** The line (in a block with the transaction `conn`) that queues "<Resource>.<event>" about `row` (its JSON), or none when no webhook listens. */
  const emit = (event: string, row: string): string[] => {
    if (!emits(model, r, event)) return [];
    enqueued = true;
    return [`enqueue(conn, ${pyStr(`${T}.${event}`)}, ${pyStr(T)}, ${row})`];
  };
  // A scheduled job moves rows of this resource through its move functions, so those are module-level here.
  const hoistMoves = model.jobs.some((j) => j.transition?.resource === T);
  const top: string[] = [];

  const http = new Set<string>();
  /** Whether an aggregate answers money (server/kinds.py does the decimal arithmetic). */
  let needsKinds = false;
  const listing = new Set<string>();
  const hooks = new Set<string>();
  const others = new Map<string, ModelResource>(); // other resources whose model or table this router uses
  const body: string[] = [];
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
    (ops.has("delete") && (user || wpDelete.length > 0));
  if (r.hooks?.length) hooks.add("HookContext");
  if (needsLoad || ops.has("delete")) http.add("path_id");

  /** A query row as answered: the API's JSON, with the aggregates when the resource has any (inside a transaction). */
  const wsArg = W ? "ws, " : "";
  const show = (row: string): string => (decorated ? `present(conn, ${wsArg}answer(${row}))` : `answer(${row})`);
  /** A row model as answered. */
  const showModel = (m: string): string => {
    const dump = `${m}.model_dump(mode="json", by_alias=True)`;
    return decorated ? `present(conn, ${wsArg}${dump})` : dump;
  };

  /** The id of the user who owns `row` (a query row), or None when the resource has no owner. */
  const ownerOf = (row: string): string => (owner ? `${row}._mapping[${pyStr(columnName(owner))}]` : "None");
  /** A row the caller may not read is the resource's 404. */
  const readCheck = (row: string): string[] => {
    const rule = ruleFor(r, "read");
    if (!rule) return [];
    authNames.add("can_read");
    http.add("HttpError");
    return [`if not can_read(user, ${pyTuple(rule)}, ${ownerOf(row)}):`, `    raise HttpError(404, ${pyStr(`${T} not found`)})`];
  };
  /** 401 without a user where the rule needs one, 403 for a user it does not allow. */
  const allowLine = (rule: Rule | undefined, row: string | null): string[] => {
    if (!rule) return [];
    authNames.add("allow");
    return [`allow(user, ${pyTuple(rule)}${row === null ? "" : `, ${ownerOf(row)}`})`];
  };

  /**
   * The whileParent checks of `op` (409 while the parent is in a state outside the ref's `states`), on the parent id
   * `parentId(column)`; with `onlyChanged`, only when that condition holds (a row moved to another parent).
   */
  const parentChecks = (op: WriteOp, parentId: (column: string) => string, onlyChanged?: (column: string) => string): string[] => {
    const out: string[] = [];
    for (const ref of whileParentRefs(r, op)) {
      const parent = model.resources.find((p) => p.name === ref.resource)!;
      if (parent !== r) others.set(parent.name, parent);
      http.add("HttpError");
      const column = columnName(ref.field);
      const pname = parent.name.toLowerCase();
      const verb = op === "create" ? "added to" : op === "delete" ? "deleted from" : "changed in";
      const states = ref.whileParent!.states;
      const message = fstr([`the ${pname} is `, { expr: "parent_state" }, `; ${r.path.replace(/-/g, " ")} can only be ${verb} ${article(pname)} ${pname} that is ${states.join(" or ")}`]);
      const lines = [
        `parent_state = conn.execute(sa.select(${col(parent, parent.sm!.field)}).where(${scope(tableRef(parent), [`${col(parent, "id")} == ${parentId(column)}`])})).scalar_one_or_none()`,
        `if parent_state is not None and parent_state not in ${pyTuple(states)}:`,
        `    raise HttpError(409, ${message})`,
      ];
      out.push(...(onlyChanged ? [`if ${onlyChanged(column)}:`, ...lines.map((l) => `    ${l}`)] : lines));
    }
    return out;
  };
  /** A row that is archived refuses every write: 409, naming the way back. */
  const archivedGuard = (row: string): string[] => {
    if (!archive) return [];
    http.add("HttpError");
    return [`if ${row}._mapping["archived_at"] is not None:`, `    raise HttpError(409, ${pyStr(archived.archived)})`];
  };
  /** A child is not added to an archived parent (create, or an update that moves it to another parent). */
  const archivedParents = (parentId: (column: string) => string, onlyChanged?: (column: string) => string): string[] => {
    const out: string[] = [];
    for (const f of refs) {
      const parent = model.resources.find((p) => p.name === f.isRef!.resource)!;
      if (!parent.archive) continue;
      if (parent !== r) others.set(parent.name, parent);
      http.add("HttpError");
      const column = columnName(f.name);
      const holder = `conn.execute(sa.select(${col(parent, "archivedAt")}).where(${scope(tableRef(parent), [`${col(parent, "id")} == ${parentId(column)}`])})).scalar_one_or_none() is not None`;
      out.push(`if ${onlyChanged ? `${onlyChanged(column)} and ` : ""}${holder}:`, `    raise HttpError(409, ${pyStr(archivedParentMessage(parent, r))}, ${pyStr(f.name)})`);
    }
    return out;
  };
  /** The checks of a PUT or PATCH whose sent columns are the dict `d`: whileParent, then an editable state's move. */
  const updateChecks = (d: string): string[] => [
    ...archivedParents((c) => `${d}[${pyStr(c)}]`, (c) => `${pyStr(c)} in ${d} and ${d}[${pyStr(c)}] != current._mapping[${pyStr(c)}]`),
    ...parentChecks("update", (c) => `current._mapping[${pyStr(c)}]`),
    // A row moved to another parent is added to that parent.
    ...parentChecks("create", (c) => `${d}[${pyStr(c)}]`, (c) => `${pyStr(c)} in ${d} and ${d}[${pyStr(c)}] != current._mapping[${pyStr(c)}]`),
    ...(editable
      ? [
          `if ${pyStr(columnName(sm!.field))} in ${d} and ${d}[${pyStr(columnName(sm!.field))}] != current._mapping[${pyStr(columnName(sm!.field))}]:`,
          `    check_move(${moveGuards ? "conn, " : ""}current, ${d}[${pyStr(columnName(sm!.field))}])`,
        ]
      : []),
  ];
  const indent = (lines: string[]): string[] => lines.map((l) => `    ${l}`);

  body.push(
    ``,
    `    def answer(row: sa.Row[typing.Any]) -> dict[str, typing.Any]:`,
    `        """A query row as the API's JSON."""`,
    `        return ${M}.model_validate(row._mapping).model_dump(mode="json", by_alias=True)`,
  );
  if (needsLoad) {
    http.add("found");
    body.push(
      ``,
      `    def load(conn: sa.Connection, ${W ? "ws: str, " : ""}row_id: str) -> sa.Row[typing.Any]:`,
      `        """The row with this id${W ? " in the workspace" : ""}, or the 404 \`${T} not found\`."""`,
      `        return found(conn.execute(sa.select(${tableRef(r)}).where(${byIdS})).first(), ${pyStr(T)})`,
    );
  }
  if (refs.length) {
    http.add("HttpError");
    for (const { parent } of parents) if (parent !== r) others.set(parent.name, parent);
    if (W)
      // A reference to a row of another workspace is as good as one to no row (server/workspaces.py assert_refs).
      body.push(
        ``,
        `    def check_refs(conn: sa.Connection, ws: str, values: dict[str, typing.Any]) -> None:`,
        `        """Each ref about to be written must name a parent row of the workspace: else a 400 naming the field and the parent's path."""`,
        `        refs: list[Ref] = []`,
        ...parents.flatMap(({ field, parent }) => [
          `        if ${pyStr(columnName(field.name))} in values:`,
          `            refs.append(Ref(${tableRef(parent)}, values[${pyStr(columnName(field.name))}], ${pyStr(field.name)}, ${pyStr(msg.noParent(parent))}))`,
        ]),
        `        assert_refs(conn, ws, refs)`,
      );
    else
      body.push(
        ``,
        `    def check_refs(conn: sa.Connection, values: dict[str, typing.Any]) -> None:`,
        `        """Each ref about to be written must name a parent row: else a 400 naming the field and the parent's path."""`,
        ...parents.flatMap(({ field, parent }) => [
          `        if ${pyStr(columnName(field.name))} in values and conn.execute(sa.select(${col(parent, "id")}).where(${col(parent, "id")} == values[${pyStr(columnName(field.name))}])).first() is None:`,
          `            raise HttpError(400, ${pyStr(msg.noParent(parent))}, ${pyStr(field.name)})`,
        ]),
      );
  }
  /** The checks of the references (and, with workspaces, the files) a write is about to store, on the dict `v` of its columns. */
  const refChecks = (v: string): string[] => [
    ...(refs.length ? [`check_refs(conn, ${wsArg}${v})`] : []),
    ...(fileNames.length ? [`files_in(ws, FILE_NAMES, ${v})`] : []),
  ];

  // ---- links: the helper that replaces one row's linked ids ----
  if (joins.length) {
    http.add("HttpError");
    for (const j of joins) others.set(j.target, model.resources.find((x) => x.name === j.target)!);
    body.push(...linkHelpers(r, model, W, audited));
  }

  // ---- the rules that look at other rows: checked on the stored row after a write, in its transaction ----
  if (checked) {
    http.add("HttpError");
    const conds = (where: Parameters<typeof pyWhere>[0]): string => {
      const parts = pyWhere(where, r, (name) => col(r, name), needs);
      return parts.length ? `sa.and_(${parts.join(", ")})` : "None";
    };
    const per = (fields: { name: string }[]): string => pyTuple(fields.map((f) => columnName(f.name)));
    const lines: string[] = [];
    for (const o of overlapRules(r))
      lines.push(
        `if rules.overlap_found(conn, ${tableRef(r)}, row, start=${pyStr(columnName(o.start.name))}, end=${pyStr(columnName(o.end.name))}, per=${per(o.per)}, where=${conds(o.where)}):`,
        `    raise HttpError(409, ${pyStr(o.message)}, ${pyStr(o.start.name)})`,
      );
    for (const c of capacityRules(r)) {
      const parent = typeof c.max === "object" ? model.resources.find((p) => p.name === (c.max as { resource: string }).resource)! : undefined;
      if (parent && parent !== r) others.set(parent.name, parent);
      const limit = parent ? `rules.ParentLimit(${tableRef(parent)}, ${pyStr(columnName((c.max as { field: string }).field))})` : pyNum(c.max as number);
      const field = c.field ? pyStr(columnName(c.field.name)) : "None";
      lines.push(
        `hit = rules.capacity_break(conn, ${tableRef(r)}, row, per=${pyStr(columnName(c.per.name))}, mode=${pyStr(c.op)}, field=${field}, where=${conds(c.where)}, limit=${limit})`,
        `if hit is not None:`,
        `    raise HttpError(${c.op === "each" ? 400 : 409}, rules.fill(${pyStr(c.message)}, max=hit.max, total=hit.total), ${pyStr(c.op === "count" ? c.per.name : c.field!.name)})`,
      );
    }
    for (const m of monotonicRules(r))
      lines.push(
        `neighbour = rules.monotonic_break(conn, ${tableRef(r)}, row, field=${pyStr(columnName(m.field.name))}, by=${pyStr(columnName(m.by?.name ?? "createdAt"))}, per=${per(m.per)}, strict=${m.strict ? "True" : "False"})`,
        `if neighbour is not None:`,
        `    raise HttpError(400, rules.fill(${m.low === m.high ? pyStr(m.low) : `${pyStr(m.low)} if neighbour.side == "low" else ${pyStr(m.high)}`}, previous=neighbour.other, nxt=neighbour.other), ${pyStr(m.field.name)})`,
      );
    body.push(
      ``,
      `    def check_rules(conn: sa.Connection, row: sa.Row[typing.Any]) -> None:`,
      `        """The rules of ${T} that look at other rows, on the stored row: a raise undoes the write."""`,
      ...lines.map((l) => `        ${l}`),
    );
  }
  /** The check of the rules that look at other rows, on a stored row. */
  const checkRules = (row: string): string[] => (checked ? [`check_rules(conn, ${row})`] : []);

  // ---- aggregates and link ids: worked out when a row is answered ----
  if (decorated) {
    const lines: string[] = [];
    const fields: string[] = [];
    for (const j of joins) {
      const jt = joinRef(r, j.table);
      lines.push(
        `        values[${pyStr(j.field)}] = {}`,
        `        for key, value in conn.execute(sa.select(${jt}.c[${pyStr(j.ownColumn)}], ${jt}.c[${pyStr(j.otherColumn)}]).where(${jt}.c[${pyStr(j.ownColumn)}].in_(ids)).order_by(${jt}.c[${pyStr(j.otherColumn)}])):`,
        `            values[${pyStr(j.field)}].setdefault(key, []).append(value)`,
      );
      fields.push(`${pyStr(j.field)}: values[${pyStr(j.field)}].get(item["id"], [])`);
    }
    for (const a of aggs) {
      const child = model.resources.find((x) => x.name === a.child)!;
      if (child !== r) others.set(child.name, child);
      const key = col(child, a.ref);
      const conds = [`${key}.in_(ids)`, ...pyWhere(a.where, child, (name) => col(child, name), needs)];
      const aggWhere = scope(tableRef(child), conds);
      // Money: the column holds minor units; the database adds and compares them as whole numbers, untouched by the
      // column's type, and the answer is a decimal string at the currency's scale (server/kinds.py).
      const raw = a.field === undefined ? "" : a.currency !== undefined ? `sa.type_coerce(${col(child, a.field)}, sa.BigInteger)` : col(child, a.field);
      const value =
        a.op === "count"
          ? "sa.func.count()"
          : a.op === "sum"
            ? `sa.func.coalesce(sa.func.sum(${raw}), 0)`
            : a.op === "avg" && a.currency !== undefined
              ? `sa.func.coalesce(sa.func.sum(${raw}), 0), sa.func.count(${raw})`
              : `sa.func.${a.op}(${raw})`;
      const query = `sa.select(${key}, ${value}).where(${aggWhere}).group_by(${key})`;
      if (a.currency !== undefined) {
        needsKinds = true;
        const scale = scaleOf(a.currency);
        if (a.op === "avg")
          lines.push(`        values[${pyStr(a.name)}] = {key: kinds.decimal_of_minor(kinds.divide_half_even(int(total), int(n)), ${scale}) for key, total, n in conn.execute(${query}) if n}`);
        else
          lines.push(`        values[${pyStr(a.name)}] = {key: None if value is None else kinds.decimal_of_minor(int(value), ${scale}) for key, value in conn.execute(${query})}`);
      } else if (a.op === "count") lines.push(`        values[${pyStr(a.name)}] = {key: value for key, value in conn.execute(${query})}`);
      else {
        http.add("js_number");
        lines.push(`        values[${pyStr(a.name)}] = {key: None if value is None else js_number(value) for key, value in conn.execute(${query})}`);
      }
      fields.push(
        a.currency !== undefined
          ? `${pyStr(a.name)}: values[${pyStr(a.name)}].get(item["id"]${a.op === "sum" ? `, ${pyStr(decimalOf(0, scaleOf(a.currency)))}` : ""})`
          : `${pyStr(a.name)}: values[${pyStr(a.name)}].get(item["id"]${a.op === "count" || a.op === "sum" ? ", 0" : ""})`,
      );
    }
    body.push(
      ``,
      `    def present_all(conn: sa.Connection, ${W ? "ws: str, " : ""}items: list[dict[str, typing.Any]]) -> list[dict[str, typing.Any]]:`,
      `        """${T} rows as answered: each with ${[...aggs.map((a) => a.name), ...joins.map((j) => `${j.field} (the ids of its ${j.label})`)].join(", ")}."""`,
      `        if not items:`,
      `            return items`,
      `        ids = [item["id"] for item in items]`,
      `        values: dict[str, dict[typing.Any, typing.Any]] = {}`,
      ...lines,
      `        return [{**item, ${fields.join(", ")}} for item in items]`,
      ``,
      `    def present(conn: sa.Connection, ${W ? "ws: str, " : ""}item: dict[str, typing.Any]) -> dict[str, typing.Any]:`,
      `        """One ${T} row as answered (see present_all)."""`,
      `        return present_all(conn, ${wsArg}[item])[0]`,
    );
  }

  // ---- the state machine: one move function per transition, and the check of a PATCH or PUT that sets the state ----
  if (sm) {
    http.add("HttpError");
    const stateAttr = attrName(sm.field);
    const stateCol = col(r, sm.field);
    const singular = T.replace(/(?!^)([A-Z])/g, " $1").toLowerCase();
    /** The guard's count of children: `count = ...` over the child's ref to `rowId` and the guard's where. */
    const countLine = (g: (typeof transitions)[number]["guards"][number], rowId: string, w: string): string => {
      const child = model.resources.find((x) => x.name === g.child)!;
      if (child !== r) others.set(child.name, child);
      const conds = [`${col(child, g.field)} == ${rowId}`, ...pyWhere(g.where, child, (name) => col(child, name), needs)];
      return `count = conn.execute(sa.select(sa.func.count()).select_from(${tableRef(child)}).where(${scope(tableRef(child), conds, w)})).scalar_one()`;
    };
    const bounds = (g: (typeof transitions)[number]["guards"][number]): string =>
      [g.min !== undefined ? `count < ${g.min}` : null, g.max !== undefined ? `count > ${g.max}` : null].filter(Boolean).join(" or ");
    if (editable) {
      const cases: string[] = [];
      for (const t of transitions) {
        for (const from of t.from) {
          const guardLines: string[] = [];
          for (const g of t.guards) {
            const child = model.resources.find((x) => x.name === g.child)!;
            const message = g.message ?? `cannot move this ${singular} to ${t.to}: its ${child.path.replace(/-/g, " ")}${whereWords(g.where)} do not allow it`;
            guardLines.push(countLine(g, `current._mapping["id"]`, `current._mapping["workspace_id"]`), `if ${bounds(g)}:`, `    raise HttpError(409, ${pyStr(message)})`);
          }
          cases.push(`if source == ${pyStr(from)} and to == ${pyStr(t.to)}:`, ...indent(guardLines), `    return`);
        }
      }
      const a = article(singular);
      body.push(
        ``,
        `    def check_move(${moveGuards ? "conn: sa.Connection, " : ""}current: sa.Row[typing.Any], to: object) -> None:`,
        `        """A ${sm.field} sent to PATCH or PUT must be a move some transition allows from the current one (else 409)."""`,
        `        source = current._mapping[${pyStr(columnName(sm.field))}]`,
        ...cases.map((l) => `        ${l}`),
        `        raise HttpError(409, ${fstr([`${a[0]!.toUpperCase()}${a.slice(1)} ${singular} cannot move from `, { expr: "source" }, ` to `, { expr: "to" }])})`,
      );
    }
    for (const t of transitions) {
      const lines: string[] = [
        `if row.${stateAttr} not in ${pyTuple(t.from)}:`,
        `    raise HttpError(409, ${fstr([`cannot ${t.name} ${article(singular)} ${singular} that is `, { expr: `row.${stateAttr}` }, `; it must be ${t.from.join(" or ")}`])})`,
      ];
      for (const g of t.guards) {
        const child = model.resources.find((x) => x.name === g.child)!;
        const want = g.min !== undefined && g.max !== undefined ? `${g.min} to ${g.max}` : g.min !== undefined ? `at least ${g.min}` : `at most ${g.max}`;
        const message =
          g.message !== undefined
            ? pyStr(g.message)
            : fstr([`cannot ${t.name} this ${singular}: it has `, { expr: "count" }, ` ${child.path.replace(/-/g, " ")}${whereWords(g.where)}; it needs ${want}`]);
        lines.push(countLine(g, "row.id", "row.workspace_id"), `if ${bounds(g)}:`, `    raise HttpError(409, ${message})`);
      }
      lines.push(
        `moved = conn.execute(sa.update(${tableRef(r)}).where(${scope(tableRef(r), [`${col(r, "id")} == row.id`, `${stateCol} == row.${stateAttr}`], "row.workspace_id")}).values({${pyStr(columnName(sm.field))}: ${pyStr(t.to)}}).returning(*${tableRef(r)}.c)).first()`,
        `if moved is None:`,
        `    raise HttpError(409, ${pyStr(`the ${singular} changed while it was being moved; try again`)})`,
        ...checkRules("moved"),
      );
      if (t.effect) hooks.add("HookContext");
      const result = t.effect ? `${C}.${actionFunctionName(t.name)}(${rowModel("moved")}, row, body, ${hookContext("row.workspace_id")})` : rowModel("moved");
      if (emits(model, r, t.name)) lines.push(`done = ${result}`, ...emit(t.name, `done.model_dump(mode="json", by_alias=True)`), `return done`);
      else lines.push(`return ${result}`);
      const guards = t.guards.length ? `, with ${t.guards.length} guard${t.guards.length > 1 ? "s" : ""}` : "";
      const move = [
        `def move_${fn(t.name)}(conn: sa.Connection, row: ${M}${t.effect ? ", body: object" : ""}) -> ${M}:`,
        `    """POST /${r.path}/:id/${t.name}: ${t.from.join(" or ")} -> ${t.to}${guards}${t.effect ? `, then ${actionFunctionName(t.name)} in server/${C}.py` : ""}. A 409 writes nothing."""`,
        ...lines.map((l) => `    ${l}`),
      ];
      if (hoistMoves) top.push(``, ``, ...move);
      else body.push(``, ...move.map((l) => `    ${l}`));
    }
  }

  // POST /<path>
  http.add("validate");
  const createHooks = hook("beforeCreate") || hook("afterCreate");
  /** Each link field's ids from the body (a 400 for a bad array), read right after the body is checked; and their writes. */
  const readLinks = joins.map((j) => `${attrName(j.field)} = link_ids(request_body(request), ${pyStr(j.field)})`);
  const writeLinks = (rowId: string, orEmpty = false): string[] =>
    joins.flatMap((j) => {
      const ids = orEmpty ? `${attrName(j.field)} or []` : attrName(j.field);
      const call = `${setLinkFn(j.field)}(conn, ${wsArg}${rowId}, ${ids})`;
      if (!audited) return orEmpty ? [call] : [`if ${attrName(j.field)} is not None:`, `    ${call}`];
      // A link change is an entry of its own: the ids before and after, sorted (the row's own entry does not carry them).
      const entry = [
        `was = ${call}`,
        ...auditLine("update", `{"id": ${rowId}, ${pyStr(j.field)}: was}`, `{"id": ${rowId}, ${pyStr(j.field)}: sorted(set(${ids}))}`),
      ];
      return orEmpty ? entry : [`if ${attrName(j.field)} is not None:`, ...entry.map((l) => `    ${l}`)];
    });
  if (joins.length) {
    http.add("request_body");
    listing.add("link_ids");
  }
  /** The record number is taken in the create's transaction, so a refused create gives it back. */
  const numberLine = numbered ? [`    values[${pyStr(columnName(numbered.field.name))}] = rules.record_number(conn, ${W ? `f"{ws}:${numbered.key}"` : pyStr(numbered.key)}, ${pyStr(numbered.pattern)}, ${numbered.yearly ? "True" : "False"})`] : [];
  // An owned row needs a user to own it, whatever the create rule says; the owner is the caller, whatever the body says.
  const createRule = ruleFor(r, "create") ?? (owner ? ["user"] : undefined);
  const ownerValue = (values: string): string[] => {
    if (!owner) return [];
    authNames.add("require_user");
    return [`${values}[${pyStr(columnName(owner))}] = require_user(user).id`];
  };
  /** A new row belongs to the caller's open workspace, whatever the body says. */
  const workspaceValue = (values: string): string[] => (W ? [`${values}["workspace_id"] = ws`] : []);
  body.push(
    ...handle(
      `@routes.post(${pyStr(`/${r.path}`)})`,
      "create_row",
      "JSONResponse",
      `POST /${r.path}: 201 and the new row.`,
      createHooks
        ? [
            ...allowLine(createRule, null),
            `body = validate(${modelMod(r)}.Create${T}, request)`,
            ...readLinks,
            `with db.transaction() as conn:`,
            ...indent(parentChecks("create", (c) => `body.${attrName(refs.find((f) => columnName(f.name) === c)!.name)}`)),
            `    ctx = ${hookContext()}`,
            ...(hook("beforeCreate") ? [`    body = ${C}.before_create(body, ctx)`] : []),
            `    values = body.model_dump(by_alias=True, exclude_unset=True)`,
            ...indent(archivedParents((c) => `values[${pyStr(c)}]`)),
            ...indent(ownerValue("values")),
            ...indent(workspaceValue("values")),
            ...indent(refChecks("values")),
            ...numberLine,
            `    row = conn.execute(sa.insert(${tableRef(r)}).values(values).returning(*${tableRef(r)}.c)).one()`,
            ...indent(writeLinks("row.id")),
            ...indent(checkRules("row")),
            ...(hook("afterCreate")
              ? [
                  `    ${C}.after_create(${rowModel("row")}, ctx)`,
                  `    # The hook may have changed the row (a server-set field it settles): answer with what is stored now.`,
                  `    row = conn.execute(sa.select(${tableRef(r)}).where(${scope(tableRef(r), [`${col(r, "id")} == row.id`])})).one()`,
                ]
              : []),
            ...indent(auditLine("create", "None", "answer(row)")),
            ...indent(emit("created", "answer(row)")),
            `    return JSONResponse(${show("row")}, status_code=201)`,
          ]
        : [
            ...allowLine(createRule, null),
            `values = validate(${modelMod(r)}.Create${T}, request).model_dump(by_alias=True, exclude_unset=True)`,
            ...readLinks,
            ...ownerValue("values"),
            ...workspaceValue("values"),
            `with db.transaction() as conn:`,
            ...indent(parentChecks("create", (c) => `values[${pyStr(c)}]`)),
            ...indent(archivedParents((c) => `values[${pyStr(c)}]`)),
            ...indent(refChecks("values")),
            ...numberLine,
            `    row = conn.execute(sa.insert(${tableRef(r)}).values(values).returning(*${tableRef(r)}.c)).one()`,
            ...indent(writeLinks("row.id")),
            ...indent(checkRules("row")),
            ...indent(auditLine("create", "None", "answer(row)")),
            ...indent(emit("created", "answer(row)")),
            `    return JSONResponse(${show("row")}, status_code=201)`,
          ],
    ),
  );

  if (ops.has("list")) {
    const lines: string[] = [...meLines()];
    const query = listQuery(r, meLines().length ? "params" : undefined);
    for (const name of query.listing) listing.add(name);
    lines.push(...query.lines);
    const readRule = ruleFor(r, "read");
    // A user who may read only their own rows lists only those (scope: their id); the filters are checked first, as the TypeScript router does.
    const scoped = readRule !== undefined && owner !== undefined;
    const filtered = query.hasWhere || archive || scoped || W;
    if (archive) {
      if (!query.hasWhere) lines.push(`where: sa.ColumnElement[bool] = sa.true()`);
      lines.push(`hidden = rules.archived_where(request.query_params, ${col(r, "archivedAt")}, ${pyStr(archived.filter)})`, `if hidden is not None:`, `    where = sa.and_(where, hidden)`);
    }
    if (readRule) {
      authNames.add("read_scope");
      // The scope is bound only when an owner column uses it (ruff F841); the call itself still refuses a user the rule keeps out.
      lines.push(`${owner ? "scope = " : ""}read_scope(user, ${pyTuple(readRule)})`);
      if (owner) lines.push(...(query.hasWhere || archive ? [] : [`where: sa.ColumnElement[bool] = sa.true()`]), `if scope is not None:`, `    where = sa.and_(where, ${col(r, owner)} == scope)`);
    }
    // Every row the list holds is in the open workspace; the filters, the search, the archive and the read scope narrow it further.
    if (W) lines.push(...(query.hasWhere || archive || (readRule && owner) ? [`where = ${scope(tableRef(r), ["where"])}`] : [`where = ${scope(tableRef(r), [])}`]));
    const keys = [`${col(r, "createdAt")}.asc()`, `${col(r, "id")}.asc()`];
    if (r.sort) {
      const c = col(r, r.sort.field);
      keys.unshift(`${r.sort.caseInsensitive ? `sa.func.lower(${c})` : c}.asc().nulls_last()`);
    }
    if (query.sorted) keys.unshift("*sorted_by");
    lines.push(`query = sa.select(${tableRef(r)})${filtered ? ".where(where)" : ""}.order_by(${keys.join(", ")})`);
    const all = (rows: string): string => (decorated ? `present_all(conn, ${wsArg}[answer(row) for row in ${rows}])` : `[answer(row) for row in ${rows}]`);
    if (r.paginate) {
      listing.add("page_params");
      lines.push(
        `limit, offset = page_params(request.query_params, ${r.paginate.defaultLimit}, ${r.paginate.maxLimit})`,
        `count = sa.select(sa.func.count()).select_from(${tableRef(r)})${filtered ? ".where(where)" : ""}`,
        `with db.transaction() as conn:`,
        `    items = ${all("conn.execute(query.limit(limit).offset(offset)).all()")}`,
        `    return JSONResponse({"items": items, "total": conn.execute(count).scalar_one()})`,
      );
    } else {
      lines.push(`with db.transaction() as conn:`, `    return JSONResponse(${all("conn.execute(query).all()")})`);
    }
    body.push(...handle(get(`/${r.path}`), "list_rows", "JSONResponse", `GET /${r.path}: ${r.paginate ? `{"items": [...], "total": N}` : "every row"}, in order.`, lines));
  }

  // ---- CSV: the list as a spreadsheet (GET /<path>.csv), and rows from one (POST /<path>/import) ----
  const csv = r.csv;
  const csvUsed = new Set<string>();
  const csvConsts: string[] = [];
  let csvResponse = false;
  if (csv?.export) {
    const lines: string[] = [...meLines()];
    const exportQuery = listQuery(r, meLines().length ? "params" : undefined);
    for (const name of exportQuery.listing) listing.add(name);
    lines.push(...exportQuery.lines);
    const keys = [`${col(r, "createdAt")}.asc()`, `${col(r, "id")}.asc()`];
    if (r.sort) {
      const c = col(r, r.sort.field);
      keys.unshift(`${r.sort.caseInsensitive ? `sa.func.lower(${c})` : c}.asc().nulls_last()`);
    }
    if (exportQuery.sorted) keys.unshift("*sorted_by");
    const columns = csvColumnsOf(r, model);
    csvConsts.push(`CSV_EXPORT: list[tuple[str, CsvType]] = [${columns.map((c) => `(${pyStr(c.name)}, ${pyStr(c.type)})`).join(", ")}]`);
    csvUsed.add("format_csv").add("csv_cell").add("CsvType");
    csvResponse = true;
    if (W) lines.push(`where = ${scope(tableRef(r), exportQuery.hasWhere ? ["where"] : [])}`);
    lines.push(
      `query = sa.select(${tableRef(r)})${exportQuery.hasWhere || W ? ".where(where)" : ""}.order_by(${keys.join(", ")})`,
      `with db.transaction() as conn:`,
      `    rows = [answer(row) for row in conn.execute(query).all()]`,
      `text = format_csv([[name for name, _ in CSV_EXPORT], *[[csv_cell(row.get(name), kind) for name, kind in CSV_EXPORT] for row in rows]])`,
      `return Response(text, media_type="text/csv; charset=utf-8", headers={"Content-Disposition": ${pyStr(`attachment; filename="${r.path}.csv"`)}})`,
    );
    body.push(...handle(get(`/${r.path}.csv`), "export_csv", "Response", `GET /${r.path}.csv: the rows of the list (its filters) as CSV, a header line first.`, lines));
  }
  if (csv?.import) {
    const all = csvColumnsOf(r, model);
    const columns = all.filter((c) => c.import);
    csvUsed.add("CsvColumn").add("at_line").add("csv_rows").add("decode_csv").add("parse_csv");
    csvConsts.push(
      `CSV_IMPORT = [${columns.map((c) => `CsvColumn(${pyStr(c.name)}, ${pyStr(c.type)}, ${c.required ? "True" : "False"}${c.aliases.length ? `, (${c.aliases.map(pyStr).join(", ")},)` : ""})`).join(", ")}]`,
      `CSV_IGNORED = [${all.filter((c) => !c.import).map((c) => pyStr(c.name)).join(", ")}]`,
    );
    http.add("request_csv").add("check_body").add("client_error");
    const refLines = parents.flatMap(({ field, parent }) => {
      if (parent !== r) others.set(parent.name, parent);
      csvUsed.add("resolve_ref");
      const title = parent.titleFields.length === 1 ? pyStr(columnName(parent.titleFields[0]!)) : "None";
      const what = pyStr(parent.name.replace(/(?!^)([A-Z])/g, " $1").toLowerCase());
      const f = pyStr(field.name);
      return [`if isinstance(cells.get(${f}), str):`, `    cells[${f}] = resolve_ref(conn, ${tableRef(parent)}, ${title}, ${what}, cells[${f}], ${f}${W ? ", ws" : ""})`];
    });
    const create = createHooks
      ? [
          `body = check_body(${modelMod(r)}.Create${T}, cells)`,
          ...parentChecks("create", (c) => `body.${attrName(refs.find((f) => columnName(f.name) === c)!.name)}`),
          `ctx = ${hookContext()}`,
          ...(hook("beforeCreate") ? [`body = ${C}.before_create(body, ctx)`] : []),
          `values = body.model_dump(by_alias=True, exclude_unset=True)`,
          ...workspaceValue("values"),
          ...refChecks("values"),
          // `row` only when something reads it: an unused binding fails the ruff gate (F841).
          ...(hook("afterCreate") || audited
            ? [
                `row = conn.execute(sa.insert(${tableRef(r)}).values(values).returning(*${tableRef(r)}.c)).one()`,
                ...(hook("afterCreate") ? [`${C}.after_create(${rowModel("row")}, ctx)`] : []),
                ...auditLine("create", "None", "answer(row)"),
              ]
            : [`conn.execute(sa.insert(${tableRef(r)}).values(values))`]),
        ]
      : [
          `values = check_body(${modelMod(r)}.Create${T}, cells).model_dump(by_alias=True, exclude_unset=True)`,
          ...workspaceValue("values"),
          ...parentChecks("create", (c) => `values[${pyStr(c)}]`),
          ...refChecks("values"),
          ...(audited
            ? [`row = conn.execute(sa.insert(${tableRef(r)}).values(values).returning(*${tableRef(r)}.c)).one()`, ...auditLine("create", "None", "answer(row)")]
            : [`conn.execute(sa.insert(${tableRef(r)}).values(values))`]),
        ];
    if (createHooks) hooks.add("HookContext");
    body.push(
      ...handle(`@routes.post(${pyStr(`/${r.path}/import`)})`, "import_csv", "JSONResponse", `POST /${r.path}/import: the rows of a text/csv body, all created in one transaction (201 and the count) or none (a 400 naming the line).`, [
        `rows = csv_rows(parse_csv(decode_csv(request_csv(request))), CSV_IMPORT, CSV_IGNORED)`,
        `with db.transaction() as conn:`,
        `    for item in rows:`,
        `        cells = item.body`,
        `        try:`,
        ...[...refLines, ...create].map((l) => `            ${l}`),
        `        except Exception as e:`,
        `            fault = at_line(item.line, e, client_error(e, metadata))`,
        `            if fault is None:`,
        `                raise`,
        `            raise fault from e`,
        `    return JSONResponse({"imported": len(rows)}, status_code=201)`,
      ]),
    );
  }

  if (ops.has("get"))
    body.push(
      ...handle(get(`/${r.path}/{id}`), "get_row", "JSONResponse", `GET /${r.path}/:id: the row, or 404.`, [
        `row_id = path_id(request, ${pyStr(T)})`,
        ...(ruleFor(r, "read")
          ? [`with db.transaction() as conn:`, `    row = ${loadCall("row_id")}`, ...indent(readCheck("row")), `    return JSONResponse(${show("row")})`]
          : [`with db.transaction() as conn:`, `    return JSONResponse(${show(loadCall("row_id"))})`]),
      ]),
    );

  /** after_update, when declared, with the stored row `row` and the row before, `current`. */
  const afterUpdate = (): string[] => (hook("afterUpdate") ? [`    ${C}.after_update(${rowModel("row")}, ${rowModel("current")}, ctx)`] : []);
  /** The write of PUT and PATCH: an empty change answers the row as it is; after_update, when declared, after it. */
  const write = (values: string, replace = false): string[] => [
    // The links are written before an empty change is answered: a body that holds only link ids is a change.
    ...indent(writeLinks("row_id", replace)),
    `    if not values:`,
    `        return JSONResponse(${show("current")})`,
    ...indent(refChecks("values")),
    `    row = conn.execute(sa.update(${tableRef(r)}).where(${byIdS}).values(${values}).returning(*${tableRef(r)}.c)).one()`,
    ...indent(checkRules("row")),
    ...afterUpdate(),
    ...indent(auditLine("update", "answer(current)", "answer(row)")),
    ...indent(emit("updated", "answer(row)")),
    `    return JSONResponse(${show("row")})`,
  ];
  /** The context, then before_update when declared, with the current row and `change`. */
  const beforeUpdate = (change: string): string[] => [
    `    ctx = ${hookContext()}`,
    ...(hook("beforeUpdate") ? [`    ${C}.before_update(${rowModel("current")}, ${change}, ctx)`] : []),
  ];
  if (hook("beforeUpdate") && (ops.has("replace") || ops.has("update"))) hooks.add("InputChange");
  /** The update rule's checks on the loaded `current`: read (404), then update (401/403). */
  const updatePerms = [...readCheck("current"), ...allowLine(ruleFor(r, "update"), "current")];

  if (ops.has("replace")) {
    // Optional fields left out are cleared; an immutable one keeps its value.
    const cleared = r.allFields.filter((f) => f.optional && !f.immutable).map((f) => `${pyStr(columnName(f.name))}: None`);
    const checks = updateChecks("sent");
    const dump = `body.model_dump(by_alias=True, exclude_unset=True)`;
    body.push(
      ...handle(`@routes.put(${pyStr(`/${r.path}/{id}`)})`, "replace_row", "JSONResponse", `PUT /${r.path}/:id: the optional fields left out are cleared to null.`, [
        `row_id = path_id(request, ${pyStr(T)})`,
        `with db.transaction() as conn:`,
        `    current = ${loadCall("row_id")}`,
        ...indent(updatePerms),
        ...indent(archivedGuard("current")),
        ...(updateHooks
          ? [
              `    body = validate(${modelMod(r)}.Replace${T}, request)`,
              ...(checks.length ? [`    sent = ${dump}`, ...indent(checks)] : []),
              ...beforeUpdate(`InputChange(op="replace", input=body)`),
              `    sent = ${dump}`,
            ]
          : [`    sent = validate(${modelMod(r)}.Replace${T}, request).model_dump(by_alias=True, exclude_unset=True)`, ...indent(checks)]),
        ...indent(readLinks),
        `    values: dict[str, typing.Any] = {${[...cleared, "**sent"].join(", ")}}`,
        // PUT replaces the whole row: a link field left out is emptied, as an optional field left out is cleared.
        ...write("values", true),
      ]),
    );
  }

  if (ops.has("update")) {
    // A rule between two fields is checked against the row as it will be stored: the fields sent over the current ones.
    const compared = compareRules(r);
    if (compared.length) http.add("HttpError");
    const compareCheck = compared.length
      ? [
          `merged = {${[...new Set(compared.flatMap((x) => [x.left.name, x.right.name]))].map((n) => `${pyStr(n)}: values.get(${pyStr(columnName(n))}, current._mapping[${pyStr(columnName(n))}])`).join(", ")}}`,
          `broken = ${modelMod(r)}.crossed(merged)`,
          `if broken is not None:`,
          `    raise HttpError(400, broken[0], broken[1])`,
        ]
      : [];
    const checks = [...updateChecks("values"), ...compareCheck];
    const dump = `body.model_dump(by_alias=True, exclude_unset=True)`;
    body.push(
      ...handle(`@routes.patch(${pyStr(`/${r.path}/{id}`)})`, "update_row", "JSONResponse", `PATCH /${r.path}/:id: only the fields sent change.`, [
        `row_id = path_id(request, ${pyStr(T)})`,
        `with db.transaction() as conn:`,
        `    current = ${loadCall("row_id")}`,
        ...indent(updatePerms),
        ...indent(archivedGuard("current")),
        ...(updateHooks
          ? [
              `    body = validate(${modelMod(r)}.Update${T}, request)`,
              ...(checks.length ? [`    values = ${dump}`, ...indent(checks)] : []),
              ...beforeUpdate(`InputChange(op="update", input=body)`),
              `    values = ${dump}`,
            ]
          : [`    values = validate(${modelMod(r)}.Update${T}, request).model_dump(by_alias=True, exclude_unset=True)`, ...indent(checks)]),
        // PATCH changes only what is sent: a link field sent replaces its whole set.
        ...indent(readLinks),
        ...write("values"),
      ]),
    );
  }

  if (ops.has("delete")) {
    // Restrict children are checked before the delete, as the TypeScript router does: a child that also reaches this
    // row through a cascade ref would otherwise be deleted by the cascade.
    for (const { child } of restrict) if (child !== r) others.set(child.name, child);
    if (restrict.length) http.add("HttpError");
    http.add("found");
    const deletePerms = [...readCheck("current"), ...allowLine(ruleFor(r, "delete"), "current")];
    body.push(
      ...handle(`@routes.delete(${pyStr(`/${r.path}/{id}`)})`, "delete_row", "Response", `DELETE /${r.path}/:id: 204 and no body.`, [
        `row_id = path_id(request, ${pyStr(T)})`,
        `with db.transaction() as conn:`,
        ...(hook("beforeDelete") || wpDelete.length || deletePerms.some(readsCurrent) || emits(model, r, "deleted") || audited
          ? [`    current = ${loadCall("row_id")}`]
          : deletePerms.length
            ? [`    ${loadCall("row_id")}`]
            : []),
        ...indent(deletePerms),
        ...indent(parentChecks("delete", (c) => `current._mapping[${pyStr(c)}]`)),
        ...restrict.flatMap(({ child, ref }) => [
          `    if conn.execute(sa.select(${col(child, "id")}).where(${scope(tableRef(child), [`${col(child, ref.field)} == row_id`])}).limit(1)).first() is not None:`,
          `        raise HttpError(409, ${pyStr(msg.hasChildren(r, child))})`,
        ]),
        ...(hook("beforeDelete") ? [`    ${C}.before_delete(${rowModel("current")}, ${hookContext()})`] : []),
        `    found(conn.execute(sa.delete(${tableRef(r)}).where(${byIdS}).returning(${col(r, "id")})).first(), ${pyStr(T)})`,
        ...indent(auditLine("delete", "answer(current)", "None")),
        ...indent(emit("deleted", "answer(current)")),
        `return Response(status_code=204)`,
      ]),
    );
  }

  for (const { child, ref } of nested) {
    if (child !== r) others.set(child.name, child);
    const childRead = ruleFor(child, "read");
    // A user who may read only their own children sees only those (scope: their id), as the list does.
    if (childRead) authNames.add("read_scope");
    const parentRead = readCheck("parent");
    body.push(
      ...handle(get(`/${r.path}/{id}/${child.path}`), `nested_${moduleName(child)}`, "JSONResponse", `GET /${r.path}/:id/${child.path}: the ${T}'s ${child.path}, in order.`, [
        `row_id = path_id(request, ${pyStr(T)})`,
        `with db.transaction() as conn:`,
        ...(parentRead.some((l) => /\bparent\b/.test(l)) ? [`    parent = ${loadCall("row_id")}`, ...indent(parentRead)] : [`    ${loadCall("row_id")}`, ...indent(parentRead)]),
        ...(childRead
          ? [
              `    ${child.owner ? "scope = " : ""}read_scope(user, ${pyTuple(childRead)})`,
              ...(child.owner ? [`    where: sa.ColumnElement[bool] = ${child.archive ? `sa.and_(${col(child, ref.field)} == row_id, ${col(child, "archivedAt")}.is_(None))` : `${col(child, ref.field)} == row_id`}`, `    if scope is not None:`, `        where = sa.and_(where, ${col(child, child.owner)} == scope)`] : []),
            ]
          : []),
        `    rows = conn.execute(sa.select(${tableRef(child)}).where(${scope(tableRef(child), childRead && child.owner ? ["where"] : [`${col(child, ref.field)} == row_id`, ...(child.archive ? [`${col(child, "archivedAt")}.is_(None)`] : [])])}).order_by(${col(child, "createdAt")}.asc(), ${col(child, "id")}.asc())).all()`,
        `    return JSONResponse([${modelMod(child)}.${child.name}.model_validate(row._mapping).model_dump(mode="json", by_alias=True) for row in rows])`,
      ]),
    );
  }

  // GET /<path>/:id/<other path>: the rows linked to this one.
  for (const j of joins) {
    const target = model.resources.find((x) => x.name === j.target)!;
    const jt = joinRef(r, j.table);
    body.push(
      ...handle(get(`/${r.path}/{id}/${target.path}`), `linked_${moduleName(target)}`, "JSONResponse", `GET /${r.path}/:id/${target.path}: the ${j.label} of the ${T}, in order.`, [
        `row_id = path_id(request, ${pyStr(T)})`,
        `with db.transaction() as conn:`,
        `    ${loadCall("row_id")}`,
        `    rows = conn.execute(sa.select(${tableRef(target)}).join(${jt}, ${jt}.c[${pyStr(j.otherColumn)}] == ${col(target, "id")}).where(${scope(tableRef(target), [`${jt}.c[${pyStr(j.ownColumn)}] == row_id`])}).order_by(${col(target, "createdAt")}.asc(), ${col(target, "id")}.asc())).all()`,
        `    return JSONResponse([${modelMod(target)}.${target.name}.model_validate(row._mapping).model_dump(mode="json", by_alias=True) for row in rows])`,
      ]),
    );
  }

  for (const counter of r.counters) {
    const f = r.allFields.find((x) => x.name === counter.field)!;
    const floor = Math.max(counter.floor ?? f.min ?? INT_MIN, INT_MIN);
    const ceiling = Math.min(counter.ceiling ?? f.max ?? INT_MAX, INT_MAX);
    http.add("HttpError").add("integer_input");
    if (hook("beforeUpdate")) hooks.add("CounterChange");
    const c = col(r, counter.field);
    const perms = [...readCheck("current"), ...allowLine(actionRule(r, counter.action), "current")];
    body.push(
      ...handle(`@routes.post(${pyStr(`/${r.path}/{id}/${counter.action}`)})`, `counter_${counter.action.replace(/-/g, "_")}`, "JSONResponse", `POST /${r.path}/:id/${counter.action}: adds ${counter.input} to ${counter.field} within ${floor} and ${ceiling}, in one conditional UPDATE.`, [
        `row_id = path_id(request, ${pyStr(T)})`,
        `with db.transaction() as conn:`,
        updateHooks || wpUpdate.length || archive || audited || perms.some(readsCurrent) ? `    current = ${loadCall("row_id")}` : `    ${loadCall("row_id")}`,
        ...indent(perms),
        ...indent(archivedGuard("current")),
        ...indent(parentChecks("update", (x) => `current._mapping[${pyStr(x)}]`)),
        `    delta = integer_input(request, ${pyStr(counter.input)})`,
        ...(updateHooks ? beforeUpdate(`CounterChange(action=${pyStr(counter.action)}, delta=int(delta))`) : []),
        `    nxt = ${c} + delta`,
        `    row = conn.execute(sa.update(${tableRef(r)}).where(${scope(tableRef(r), [byId, `nxt.between(${pyNum(floor)}, ${pyNum(ceiling)})`])}).values({${pyStr(columnName(counter.field))}: nxt}).returning(*${tableRef(r)}.c)).first()`,
        `    if row is None:`,
        `        ${loadCall("row_id")}`,
        `        raise HttpError(409, ${pyStr(`${counter.field} cannot go below ${floor}`)} if delta < 0 else ${pyStr(`${counter.field} cannot go above ${ceiling}`)})`,
        ...indent(checkRules("row")),
        ...afterUpdate(),
        ...indent(auditLine(counter.action, "answer(current)", "answer(row)")),
        ...indent(emit("updated", "answer(row)")),
        `    return JSONResponse(${show("row")})`,
      ]),
    );
  }

  // POST /<path>/{id}/<action>: the runtime's action_route loads the row (404 first) and runs the handler in one
  // transaction. With a rule on its way (whileParent, aggregates) the route is written out here, doing the same.
  if (actions.length && !richActions) hooks.add("action_route");
  for (const a of actions) {
    if (!richActions) {
      body.push(
        ``,
        `    routes.add_api_route(${pyStr(`/${r.path}/{id}/${a.name}`)}, action_route(db, ${pyStr(T)}, load, ${M}, ${C}.${actionFunctionName(a.name)}), methods=["POST"])`,
      );
      continue;
    }
    hooks.add("HookContext").add("request_json");
    body.push(
      ...handle(`@routes.post(${pyStr(`/${r.path}/{id}/${a.name}`)})`, `action_${fn(a.name)}`, "JSONResponse", `POST /${r.path}/:id/${a.name}: ${actionFunctionName(a.name)} in server/${C}.py, in one transaction.`, [
        `row_id = path_id(request, ${pyStr(T)})`,
        `body = request_json(request)`,
        `with db.transaction() as conn:`,
        `    current = ${loadCall("row_id")}`,
        ...indent([...readCheck("current"), ...allowLine(actionRule(r, a.name), "current")]),
        ...indent(archivedGuard("current")),
        ...indent(parentChecks("update", (x) => `current._mapping[${pyStr(x)}]`)),
        `    done = ${C}.${actionFunctionName(a.name)}(${rowModel("current")}, body, ${hookContext()})`,
        ...indent(auditLine(a.name, "answer(current)", `done.model_dump(mode="json", by_alias=True)`)),
        ...indent(emit(a.name, `done.model_dump(mode="json", by_alias=True)`)),
        `    return JSONResponse(${showModel("done")})`,
      ]),
    );
  }

  // POST /<path>/{id}/<transition>: the row (404 first), the whileParent checks, then the move.
  for (const t of transitions) {
    if (t.effect) hooks.add("request_json");
    body.push(
      ...handle(`@routes.post(${pyStr(`/${r.path}/{id}/${t.name}`)})`, `transition_${fn(t.name)}`, "JSONResponse", `POST /${r.path}/:id/${t.name}: ${t.from.join(" or ")} -> ${t.to}, answering the moved row.`, [
        `row_id = path_id(request, ${pyStr(T)})`,
        ...(t.effect ? [`body = request_json(request)`] : []),
        `with db.transaction() as conn:`,
        `    current = ${loadCall("row_id")}`,
        ...indent([...readCheck("current"), ...allowLine(actionRule(r, t.name), "current")]),
        ...indent(archivedGuard("current")),
        ...indent(parentChecks("update", (x) => `current._mapping[${pyStr(x)}]`)),
        `    done = move_${fn(t.name)}(conn, ${rowModel("current")}${t.effect ? ", body" : ""})`,
        ...indent(auditLine(t.name, "answer(current)", `done.model_dump(mode="json", by_alias=True)`)),
        `    return JSONResponse(${showModel("done")})`,
      ]),
    );
  }

  // POST /<path>/{id}/archive and /restore: soft delete; an archived row is read-only until it is restored.
  if (archive) {
    http.add("HttpError");
    needs.today = true;
    for (const [name, to] of [["archive", "datetime.datetime.now(datetime.UTC).replace(tzinfo=None)"], ["restore", "None"]] as const) {
      const bad = name === "archive" ? archived.already : archived.not;
      body.push(
        ...handle(`@routes.post(${pyStr(`/${r.path}/{id}/${name}`)})`, `${name}_row`, "JSONResponse", `POST /${r.path}/:id/${name}: ${name === "archive" ? "sets archivedAt" : "clears archivedAt"}; 409 when it already is so.`, [
          `row_id = path_id(request, ${pyStr(T)})`,
          `with db.transaction() as conn:`,
          `    current = ${loadCall("row_id")}`,
          `    if current._mapping["archived_at"] is ${name === "archive" ? "not None" : "None"}:`,
          `        raise HttpError(409, ${pyStr(bad)})`,
          `    row = conn.execute(sa.update(${tableRef(r)}).where(${byIdS}).values({"archived_at": ${to}}).returning(*${tableRef(r)}.c)).one()`,
          ...indent(auditLine(name, "answer(current)", "answer(row)")),
          `    return JSONResponse(${show("row")})`,
        ]),
      );
    }
  }

  const usesRules = body.some((l) => l.includes("rules."));
  // What the router takes from the runtime of workspaces and the audit log: the names its code uses.
  const code = [...body, ...top].join("\n");
  const named = (names: string[]): string[] => names.filter((n) => new RegExp(`\\b${n}\\b`).test(code));
  void wsUse;
  void auditUse;
  const wsNames = named(["Ref", "assert_refs", "scoped", "workspace_of"]);
  const auditNames = named(["actor_of", "audit"]);
  // The resources whose model and table modules the router imports, in module order.
  const modules = [r, ...others.values()].sort((a, b) => (moduleName(a) < moduleName(b) ? -1 : moduleName(a) > moduleName(b) ? 1 : 0));
  if (body.some((l) => l.includes("user = user_of(request)"))) authNames.add("user_of");
  const modelUses = new Set<ModelResource>([r, ...nested.map((n) => n.child), ...joins.map((j) => model.resources.find((x) => x.name === j.target)!)]);
  const out: string[] = [
    HEADER,
    ``,
    `${T} rows at /${r.path}: only the operations the spec declares.`,
    `"""`,
    ``,
    ...(needs.today ? [`import datetime`] : []),
    `import typing`,
    ``,
    `import sqlalchemy as sa`,
    `from fastapi import APIRouter, Request`,
    `from fastapi.responses import JSONResponse${ops.has("delete") || csvResponse ? ", Response" : ""}`,
    ``,
    ...(custom || needsKinds || usesRules ? [`from server import ${[...(custom ? [C] : []), ...(needsKinds ? ["kinds"] : []), ...(usesRules ? ["rules"] : [])].sort().join(", ")}`] : []),
    ...(auditNames.length ? fromImport("server.audit", auditNames) : []),
    ...(authNames.size ? fromImport("server.auth", authNames) : []),
    ...(csvUsed.size ? fromImport("server.csvio", csvUsed) : []),
    `from server.db import Database`,
    ...(enqueued ? [`from server.events import enqueue`] : []),
    ...(fileNames.length ? [`from server.files import files_in`] : []),
    ...(hooks.size ? fromImport("server.hooks", hooks) : []),
    ...fromImport("server.http", http),
  ];
  if (listing.size) out.push(...fromImport("server.listing", listing));
  for (const u of modules) if (modelUses.has(u)) out.push(`from server.models import ${moduleName(u)} as ${modelMod(u)}`);
  // ruff sorts these by the name imported, so `metadata` (a CSV import's) falls among the tables.
  const tableImports = modules.map((u) => ({ name: moduleName(u), line: `from server.tables import ${moduleName(u)} as ${tableMod(u)}` }));
  if (csv?.import) tableImports.push({ name: "metadata", line: `from server.tables import metadata` });
  tableImports.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
  for (const t of tableImports) out.push(t.line);
  if (wsNames.length) out.push(...fromImport("server.workspaces", wsNames));
  if (fileNames.length) out.push(``, `#: Each file field's column and what is said of an upload that is not this workspace's.`, `FILE_NAMES: dict[str, str] = {${fileNames.map((f) => `${pyStr(columnName(f.name))}: ${pyStr(f.unknown)}`).join(", ")}}`);
  if (csvConsts.length) out.push(``, ...csvConsts);
  out.push(
    ...top,
    ``,
    ``,
    `def router(db: Database) -> APIRouter:`,
    `    """The routes of /${r.path} on \`db\`."""`,
    `    routes = APIRouter()`,
    ...body,
    ``,
    `    return routes`,
  );
  return `${out.join("\n")}\n`;
}

/**
 * server/app.py: create_app(db) with the body reader, every router, then the 404 and error handling. With `ui` (the
 * CLI's `--ui`), `GET /` redirects to `/ui/` and server/web.py's router serves the built UI under `/ui`, as the
 * TypeScript app's renderApp(model, { ui: true }) does. Without it the text is the backend-only app.
 */
export function renderApp(model: ApiModel, options: { ui?: boolean } = {}): string {
  const ui = options.ui === true;
  const auth = model.auth;
  const login = auth?.providers !== undefined;
  const custom = auth?.custom === true && !login;
  const header = auth !== undefined && !login && !custom;
  const roles = pyTuple(auth?.roles ?? []);
  const W = hasWorkspaces(model);
  return `${[
    HEADER,
    ``,
    `create_app(db): the routes of every resource, the body reader and the error handlers of server/http.py.`,
    `"""`,
    ``,
    ...(login ? [`import os`, `from collections.abc import Mapping`, ``] : []),
    `from fastapi import FastAPI${header || custom ? ", Request" : ""}`,
    ...(ui ? [`from fastapi.responses import RedirectResponse`] : []),
    ``,
    ...(ui ? [`from server import web`] : []),
    ...(model.audit ? [`from server.audit import audit_router`] : []),
    ...(auth ? [`from server.auth import Authenticate${header ? ", User, header_user" : custom ? ", User" : ""}`] : []),
    ...(custom ? [`from server.auth_custom import identify`] : []),
    `from server.db import Database`,
    ...(usesFiles(model) ? [`from server.files import files_router`] : []),
    `from server.http import install`,
    ...(login ? [`from server.login import LoginOptions, create_login`] : []),
    ...[...model.resources]
      .sort((a, b) => (moduleName(a) < moduleName(b) ? -1 : 1))
      .map((r) => `from server.routers import ${moduleName(r)} as ${moduleName(r)}_router`),
    `from server.tables import metadata`,
    ...(W ? [`from server.workspaces import Workspaces${usesFiles(model) ? ", workspace_of" : ""}`] : []),
    ...(header ? [``, `#: The app's roles, from the spec.`, `ROLES = ${roles}`, ``, ``, `def header_identify(request: Request) -> User | None:`, `    """The caller the x-user-id and x-user-role headers name."""`, `    return header_user(request, ROLES)`] : []),
    ...(ui
      ? [
          ``,
          ``,
          `def to_ui() -> RedirectResponse:`,
          `    """GET / opens the UI: a 302 to /ui/, as the TypeScript app answers it."""`,
          `    return RedirectResponse("/ui/", status_code=302)`,
        ]
      : []),
    ``,
    ``,
    login
      ? `def create_app(db: Database, env: Mapping[str, str] | None = None) -> FastAPI:`
      : `def create_app(db: Database) -> FastAPI:`,
    `    """The app on \`db\`${login ? " and the environment \`env\` (the process's when unset)" : ""}. No docs routes: every path the app does not serve is the JSON 404."""`,
    `    app = FastAPI(docs_url=None, redoc_url=None, openapi_url=None, redirect_slashes=False)`,
    ...(login
      ? [
          ...(W ? [`    workspaces = Workspaces(db, ${roles}${auth!.defaultRole !== undefined ? `, default_role=${pyStr(auth!.defaultRole)}` : ""})`] : []),
          `    login = create_login(`,
          `        db,`,
          `        LoginOptions(roles=${roles}, providers=${pyTuple(auth!.providers!)}${auth!.defaultRole !== undefined ? `, default_role=${pyStr(auth!.defaultRole)}` : ""}),`,
          `        os.environ if env is None else env,`,
          ...(W ? [`        workspaces,`] : []),
          `    )`,
          `    # Added before install(): the body reader is then outside it, as express.json() is before authenticate().`,
          `    app.add_middleware(Authenticate, identify=login.identify)`,
        ]
      : auth
        ? [`    # Added before install(): the body reader is then outside it, as express.json() is before authenticate().`, `    app.add_middleware(Authenticate, identify=${custom ? "identify" : "header_identify"})`]
        : []),
    `    install(app, metadata)`,
    ...(login ? [`    app.include_router(login.router)`] : []),
    ...(W ? [`    app.include_router(workspaces.router())`] : []),
    ...(model.audit ? [`    app.include_router(audit_router(db, ${pyTuple(model.audit.readers)}, ${W ? "True" : "False"}))`] : []),
    ...(ui ? [`    app.add_api_route("/", to_ui, methods=["GET", "HEAD"])`] : []),
    ...(usesFiles(model) ? [`    app.include_router(files_router(${JSON.stringify(appAccept(model))}, ${appMaxBytes(model)}${W ? ", workspace_of" : ""}))`] : []),
    ...model.resources.map((r) => `    app.include_router(${moduleName(r)}_router.router(db))`),
    ...(ui ? [`    app.include_router(web.router())`] : []),
    `    return app`,
  ].join("\n")}\n`;
}
