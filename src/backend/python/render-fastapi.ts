// Renders server/routers/<module>.py (one FastAPI router per resource, the TypeScript app's HTTP contract on
// SQLAlchemy; src/backend/render-express.ts is the reference) and server/app.py: create_app(db) with the body reader,
// every router and the error handlers of server/http.py. Handlers are sync `def`s (FastAPI runs them in its
// threadpool); each one's database work runs inside db.transaction(): the process-wide lock and one transaction.
import type { ApiModel } from "../../http/generate";
import type { HookName } from "../../http/spec";
import { declaresCustom } from "../render-custom";
import { columnName, importNames, moduleName, pyNum, pyStr, tableVar } from "./names";
import { actionFunctionName, customModule } from "./render-custom";
import { HEADER, INT_MAX, INT_MIN } from "./render-pydantic";

type ModelResource = ApiModel["resources"][number];

const modelMod = (r: ModelResource): string => `${moduleName(r)}_model`;
const tableMod = (r: ModelResource): string => `${moduleName(r)}_table`;
const tableRef = (r: ModelResource): string => `${tableMod(r)}.${tableVar(r)}`;
const col = (r: ModelResource, field: string): string => `${tableRef(r)}.c[${pyStr(columnName(field))}]`;

/** A handler: the decorator, then `def <name>(request: Request) -> <type>:` and its body. */
function handler(decorator: string, name: string, returns: string, doc: string, body: string[]): string[] {
  return [``, `    ${decorator}`, `    def ${name}(request: Request) -> ${returns}:`, `        """${doc}"""`, ...body.map((l) => `        ${l}`)];
}

const get = (path: string): string => `@routes.api_route(${pyStr(path)}, methods=["GET", "HEAD"])`;

export function renderRouter(r: ModelResource, model: ApiModel): string {
  const T = r.name;
  const M = `${modelMod(r)}.${T}`;
  const ops = new Set(r.operations);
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

  const http = new Set<string>();
  const listing = new Set<string>();
  const hooks = new Set<string>();
  const others = new Map<string, ModelResource>(); // other resources whose model or table this router uses
  const body: string[] = [];
  const needsLoad =
    ops.has("get") || ops.has("replace") || ops.has("update") || r.counters.length > 0 || nested.length > 0 || hook("beforeDelete") || actions.length > 0;
  if (r.hooks?.length) hooks.add("HookContext");
  if (needsLoad || ops.has("delete")) http.add("path_id");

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
      `    def load(conn: sa.Connection, row_id: str) -> sa.Row[typing.Any]:`,
      `        """The row with this id, or the 404 \`${T} not found\`."""`,
      `        return found(conn.execute(sa.select(${tableRef(r)}).where(${col(r, "id")} == row_id)).first(), ${pyStr(T)})`,
    );
  }
  if (refs.length) {
    http.add("HttpError");
    for (const { parent } of parents) if (parent !== r) others.set(parent.name, parent);
    body.push(
      ``,
      `    def check_refs(conn: sa.Connection, values: dict[str, typing.Any]) -> None:`,
      `        """Each ref about to be written must name a parent row: else a 400 naming the field and the parent's path."""`,
      ...parents.flatMap(({ field, parent }) => [
        `        if ${pyStr(columnName(field.name))} in values and conn.execute(sa.select(${col(parent, "id")}).where(${col(parent, "id")} == values[${pyStr(columnName(field.name))}])).first() is None:`,
        `            raise HttpError(400, ${pyStr(`${field.name} does not match an existing row in ${parent.path}`)})`,
      ]),
    );
  }

  // POST /<path>
  http.add("validate");
  const createHooks = hook("beforeCreate") || hook("afterCreate");
  body.push(
    ...handler(
      `@routes.post(${pyStr(`/${r.path}`)})`,
      "create_row",
      "JSONResponse",
      `POST /${r.path}: 201 and the new row.`,
      createHooks
        ? [
            `body = validate(${modelMod(r)}.Create${T}, request)`,
            `with db.transaction() as conn:`,
            `    ctx = HookContext(db=conn)`,
            ...(hook("beforeCreate") ? [`    body = ${C}.before_create(body, ctx)`] : []),
            `    values = body.model_dump(by_alias=True, exclude_unset=True)`,
            ...(refs.length ? [`    check_refs(conn, values)`] : []),
            `    row = conn.execute(sa.insert(${tableRef(r)}).values(values).returning(*${tableRef(r)}.c)).one()`,
            ...(hook("afterCreate") ? [`    ${C}.after_create(${rowModel("row")}, ctx)`] : []),
            `    return JSONResponse(answer(row), status_code=201)`,
          ]
        : [
            `values = validate(${modelMod(r)}.Create${T}, request).model_dump(by_alias=True, exclude_unset=True)`,
            `with db.transaction() as conn:`,
            ...(refs.length ? [`    check_refs(conn, values)`] : []),
            `    row = conn.execute(sa.insert(${tableRef(r)}).values(values).returning(*${tableRef(r)}.c)).one()`,
            `    return JSONResponse(answer(row), status_code=201)`,
          ],
    ),
  );

  if (ops.has("list")) {
    const lines: string[] = [];
    if (r.filters.length) {
      listing.add("filter_where");
      const entries = r.filters.map((name) => {
        const f = r.allFields.find((x) => x.name === name)!;
        return `${pyStr(name)}: (${col(r, name)}, ${pyStr(f.type)})`;
      });
      lines.push(`found_where = filter_where(request.query_params, {${entries.join(", ")}})`, `where = sa.true() if found_where is None else found_where`);
    }
    const keys = [`${col(r, "createdAt")}.asc()`, `${col(r, "id")}.asc()`];
    if (r.sort) {
      const c = col(r, r.sort.field);
      keys.unshift(`${r.sort.caseInsensitive ? `sa.func.lower(${c})` : c}.asc().nulls_last()`);
    }
    lines.push(`query = sa.select(${tableRef(r)})${r.filters.length ? ".where(where)" : ""}.order_by(${keys.join(", ")})`);
    if (r.paginate) {
      listing.add("page_params");
      lines.push(
        `limit, offset = page_params(request.query_params, ${r.paginate.defaultLimit}, ${r.paginate.maxLimit})`,
        `count = sa.select(sa.func.count()).select_from(${tableRef(r)})${r.filters.length ? ".where(where)" : ""}`,
        `with db.transaction() as conn:`,
        `    items = [answer(row) for row in conn.execute(query.limit(limit).offset(offset)).all()]`,
        `    return JSONResponse({"items": items, "total": conn.execute(count).scalar_one()})`,
      );
    } else {
      lines.push(`with db.transaction() as conn:`, `    return JSONResponse([answer(row) for row in conn.execute(query).all()])`);
    }
    body.push(...handler(get(`/${r.path}`), "list_rows", "JSONResponse", `GET /${r.path}: ${r.paginate ? `{"items": [...], "total": N}` : "every row"}, in order.`, lines));
  }

  if (ops.has("get"))
    body.push(
      ...handler(get(`/${r.path}/{id}`), "get_row", "JSONResponse", `GET /${r.path}/:id: the row, or 404.`, [
        `row_id = path_id(request, ${pyStr(T)})`,
        `with db.transaction() as conn:`,
        `    return JSONResponse(answer(load(conn, row_id)))`,
      ]),
    );

  /** after_update, when declared, with the stored row `row` and the row before, `current`. */
  const afterUpdate = (): string[] => (hook("afterUpdate") ? [`    ${C}.after_update(${rowModel("row")}, ${rowModel("current")}, ctx)`] : []);
  /** The write of PUT and PATCH: an empty change answers the row as it is; after_update, when declared, after it. */
  const write = (values: string): string[] => [
    `    if not values:`,
    `        return JSONResponse(answer(current))`,
    ...(refs.length ? [`    check_refs(conn, values)`] : []),
    `    row = conn.execute(sa.update(${tableRef(r)}).where(${byId}).values(${values}).returning(*${tableRef(r)}.c)).one()`,
    ...afterUpdate(),
    `    return JSONResponse(answer(row))`,
  ];
  /** The context, then before_update when declared, with the current row and `change`. */
  const beforeUpdate = (change: string): string[] => [
    `    ctx = HookContext(db=conn)`,
    ...(hook("beforeUpdate") ? [`    ${C}.before_update(${rowModel("current")}, ${change}, ctx)`] : []),
  ];
  if (hook("beforeUpdate") && (ops.has("replace") || ops.has("update"))) hooks.add("InputChange");

  if (ops.has("replace")) {
    // Optional fields left out are cleared; an immutable one keeps its value.
    const cleared = r.allFields.filter((f) => f.optional && !f.immutable).map((f) => `${pyStr(columnName(f.name))}: None`);
    body.push(
      ...handler(`@routes.put(${pyStr(`/${r.path}/{id}`)})`, "replace_row", "JSONResponse", `PUT /${r.path}/:id: the optional fields left out are cleared to null.`, [
        `row_id = path_id(request, ${pyStr(T)})`,
        `with db.transaction() as conn:`,
        `    current = load(conn, row_id)`,
        ...(updateHooks
          ? [
              `    body = validate(${modelMod(r)}.Replace${T}, request)`,
              ...beforeUpdate(`InputChange(op="replace", input=body)`),
              `    sent = body.model_dump(by_alias=True, exclude_unset=True)`,
            ]
          : [`    sent = validate(${modelMod(r)}.Replace${T}, request).model_dump(by_alias=True, exclude_unset=True)`]),
        `    values: dict[str, typing.Any] = {${[...cleared, "**sent"].join(", ")}}`,
        ...write("values"),
      ]),
    );
  }

  if (ops.has("update"))
    body.push(
      ...handler(`@routes.patch(${pyStr(`/${r.path}/{id}`)})`, "update_row", "JSONResponse", `PATCH /${r.path}/:id: only the fields sent change.`, [
        `row_id = path_id(request, ${pyStr(T)})`,
        `with db.transaction() as conn:`,
        `    current = load(conn, row_id)`,
        ...(updateHooks
          ? [
              `    body = validate(${modelMod(r)}.Update${T}, request)`,
              ...beforeUpdate(`InputChange(op="update", input=body)`),
              `    values = body.model_dump(by_alias=True, exclude_unset=True)`,
            ]
          : [`    values = validate(${modelMod(r)}.Update${T}, request).model_dump(by_alias=True, exclude_unset=True)`]),
        ...write("values"),
      ]),
    );

  if (ops.has("delete")) {
    // Restrict children are checked before the delete, as the TypeScript router does: a child that also reaches this
    // row through a cascade ref would otherwise be deleted by the cascade.
    for (const { child } of restrict) if (child !== r) others.set(child.name, child);
    if (restrict.length) http.add("HttpError");
    http.add("found");
    body.push(
      ...handler(`@routes.delete(${pyStr(`/${r.path}/{id}`)})`, "delete_row", "Response", `DELETE /${r.path}/:id: 204 and no body.`, [
        `row_id = path_id(request, ${pyStr(T)})`,
        `with db.transaction() as conn:`,
        ...(hook("beforeDelete") ? [`    current = load(conn, row_id)`] : []),
        ...restrict.flatMap(({ child, ref }) => [
          `    if conn.execute(sa.select(${col(child, "id")}).where(${col(child, ref.field)} == row_id).limit(1)).first() is not None:`,
          `        raise HttpError(409, ${pyStr(`the row still has ${child.path}; delete them first`)})`,
        ]),
        ...(hook("beforeDelete") ? [`    ${C}.before_delete(${rowModel("current")}, HookContext(db=conn))`] : []),
        `    found(conn.execute(sa.delete(${tableRef(r)}).where(${byId}).returning(${col(r, "id")})).first(), ${pyStr(T)})`,
        `return Response(status_code=204)`,
      ]),
    );
  }

  for (const { child, ref } of nested) {
    if (child !== r) others.set(child.name, child);
    body.push(
      ...handler(get(`/${r.path}/{id}/${child.path}`), `nested_${moduleName(child)}`, "JSONResponse", `GET /${r.path}/:id/${child.path}: the ${T}'s ${child.path}, in order.`, [
        `row_id = path_id(request, ${pyStr(T)})`,
        `with db.transaction() as conn:`,
        `    load(conn, row_id)`,
        `    rows = conn.execute(sa.select(${tableRef(child)}).where(${col(child, ref.field)} == row_id).order_by(${col(child, "createdAt")}.asc(), ${col(child, "id")}.asc())).all()`,
        `    return JSONResponse([${modelMod(child)}.${child.name}.model_validate(row._mapping).model_dump(mode="json", by_alias=True) for row in rows])`,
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
    body.push(
      ...handler(`@routes.post(${pyStr(`/${r.path}/{id}/${counter.action}`)})`, `counter_${counter.action.replace(/-/g, "_")}`, "JSONResponse", `POST /${r.path}/:id/${counter.action}: adds ${counter.input} to ${counter.field} within ${floor} and ${ceiling}, in one conditional UPDATE.`, [
        `row_id = path_id(request, ${pyStr(T)})`,
        `with db.transaction() as conn:`,
        updateHooks ? `    current = load(conn, row_id)` : `    load(conn, row_id)`,
        `    delta = integer_input(request, ${pyStr(counter.input)})`,
        ...(updateHooks ? beforeUpdate(`CounterChange(action=${pyStr(counter.action)}, delta=int(delta))`) : []),
        `    nxt = ${c} + delta`,
        `    row = conn.execute(sa.update(${tableRef(r)}).where(${byId}, nxt.between(${pyNum(floor)}, ${pyNum(ceiling)})).values({${pyStr(columnName(counter.field))}: nxt}).returning(*${tableRef(r)}.c)).first()`,
        `    if row is None:`,
        `        load(conn, row_id)`,
        `        raise HttpError(409, ${pyStr(`${counter.field} cannot go below ${floor}`)} if delta < 0 else ${pyStr(`${counter.field} cannot go above ${ceiling}`)})`,
        ...afterUpdate(),
        `    return JSONResponse(answer(row))`,
      ]),
    );
  }

  // POST /<path>/{id}/<action>: the runtime's action_route loads the row (404 first) and runs the handler in one
  // transaction.
  if (actions.length) hooks.add("action_route");
  for (const a of actions) {
    body.push(
      ``,
      `    routes.add_api_route(${pyStr(`/${r.path}/{id}/${a.name}`)}, action_route(db, ${pyStr(T)}, load, ${M}, ${C}.${actionFunctionName(a.name)}), methods=["POST"])`,
    );
  }
  const uses = [r, ...others.values()].sort((a, b) => (moduleName(a) < moduleName(b) ? -1 : moduleName(a) > moduleName(b) ? 1 : 0));
  const modelUses = new Set<ModelResource>([r, ...nested.map((n) => n.child)]);
  const out: string[] = [
    HEADER,
    ``,
    `${T} rows at /${r.path}: only the operations the spec declares.`,
    `"""`,
    ``,
    `import typing`,
    ``,
    `import sqlalchemy as sa`,
    `from fastapi import APIRouter, Request`,
    `from fastapi.responses import JSONResponse${ops.has("delete") ? ", Response" : ""}`,
    ``,
    ...(custom ? [`from server import ${C}`] : []),
    `from server.db import Database`,
    ...(hooks.size ? [`from server.hooks import ${importNames(hooks)}`] : []),
    `from server.http import ${importNames(http)}`,
  ];
  if (listing.size) out.push(`from server.listing import ${importNames(listing)}`);
  for (const u of uses) if (modelUses.has(u)) out.push(`from server.models import ${moduleName(u)} as ${modelMod(u)}`);
  for (const u of uses) out.push(`from server.tables import ${moduleName(u)} as ${tableMod(u)}`);
  out.push(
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

/** server/app.py: create_app(db) with the body reader, every router, then the 404 and error handling. */
export function renderApp(model: ApiModel): string {
  return `${[
    HEADER,
    ``,
    `create_app(db): the routes of every resource, the body reader and the error handlers of server/http.py.`,
    `"""`,
    ``,
    `from fastapi import FastAPI`,
    ``,
    `from server.db import Database`,
    `from server.http import install`,
    ...[...model.resources]
      .sort((a, b) => (moduleName(a) < moduleName(b) ? -1 : 1))
      .map((r) => `from server.routers import ${moduleName(r)} as ${moduleName(r)}_router`),
    `from server.tables import metadata`,
    ``,
    ``,
    `def create_app(db: Database) -> FastAPI:`,
    `    """The app on \`db\`. No docs routes: every path the app does not serve is the JSON 404."""`,
    `    app = FastAPI(docs_url=None, redoc_url=None, openapi_url=None, redirect_slashes=False)`,
    `    install(app, metadata)`,
    ...model.resources.map((r) => `    app.include_router(${moduleName(r)}_router.router(db))`),
    `    return app`,
  ].join("\n")}\n`;
}
