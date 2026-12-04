// Renders the background half of a generated Python app: server/webhooks.py (the spec's webhooks), server/jobs.py (the
// spec's jobs, plus webhook delivery), server/main.py with the jobs started, and the stub of server/jobs_custom.py.
// src/backend/render-jobs.ts is the TypeScript counterpart. Only for a spec with jobs or webhooks.
import { hasWorkspaces, isAudited, type ApiModel } from "../../model/api-model";
import { everyMs } from "../../http/business";
import { DELIVERY_JOB } from "../render-jobs";
import { columnName, importNames, moduleName, pyNum, pyStr, safe, tableVar } from "./names";
import { HEADER } from "./render-pydantic";
import { pyTuple, pyWhere } from "./render-rules";

/** The custom file of custom jobs. */
export const PYTHON_JOBS_CUSTOM = "server/jobs_custom.py";

/** A job's Python function name: `run_` and its name in snake case, `lapse-overdue` -> `run_lapse_overdue`. */
export const jobFunction = (name: string): string => `run_${name.replace(/-/g, "_")}`;

/** A custom job's function in jobs_custom.py: its name in snake case. */
export const customJobFunction = (name: string): string => safe(name.replace(/-/g, "_"));

/** server/webhooks.py: each webhook's name, the environment variable its URL is read from, and the events it hears. */
export function renderPyWebhooks(model: ApiModel): string {
  return `${[
    HEADER,
    ``,
    `The spec's webhooks: where each posts (the URL is read from the environment variable \`url_env\` when sending) and what`,
    `it hears. server/events.py queues and delivers them.`,
    `"""`,
    ``,
    `from typing import NamedTuple`,
    ``,
    ``,
    `class Webhook(NamedTuple):`,
    `    """One webhook of the spec."""`,
    ``,
    `    name: str`,
    `    url_env: str`,
    `    events: tuple[str, ...]`,
    ``,
    ``,
    `WEBHOOKS: tuple[Webhook, ...] = (`,
    ...model.webhooks.map((w) => `    Webhook(${pyStr(w.name)}, ${pyStr(w.urlEnv)}, ${pyTuple(w.events)}),`),
    `)`,
  ].join("\n")}\n`;
}

/** server/jobs.py: one function per job and JOBS, the list main.py starts (JOBS=off starts none). */
export function renderPyJobs(model: ApiModel): string {
  const needs: { today?: boolean } = {};
  const fns: string[] = [];
  const entries: string[] = [];
  const modules = new Map<string, { model: string; router: string; table: string }>();
  let custom = false;
  const W = hasWorkspaces(model);
  const wsUse = new Set<string>();
  let usesAudit = false;
  for (const j of model.jobs) {
    const fn = jobFunction(j.name);
    if (j.transition) {
      const r = model.resources.find((x) => x.name === j.transition!.resource)!;
      const t = r.sm!.transitions.find((x) => x.name === j.transition!.name)!;
      const m = moduleName(r);
      modules.set(m, { model: `${m}_model`, router: `${m}_router`, table: `${m}_table` });
      const table = `${m}_table.${tableVar(r)}`;
      const col = (name: string): string => `${table}.c[${pyStr(columnName(name))}]`;
      const conds = [`${col(r.sm!.field)}.in_([${t.from.map(pyStr).join(", ")}])`, ...pyWhere(j.transition.where, r, col, needs)];
      const audited = isAudited(model, r);
      if (W) wsUse.add("every_workspace").add("scoped");
      if (audited) usesAudit = true;
      // The one query that is not in a workspace: the rows to move, in every workspace. Each is then worked on in its own, through scoped().
      const found = W ? `every_workspace(${conds.join(", ")})` : conds.join(", ");
      fns.push(
        ``,
        ``,
        `def ${fn}(db: Database) -> int:`,
        `    """`,
        `    ${j.name}: applies ${r.name}'s ${t.name} to every ${r.name} in ${t.from.join(" or ")} that matches the job's where, each in its own`,
        `    transaction. A row a guard refuses (409) is left as it is. Answers how many moved.`,
        `    """`,
        `    with db.transaction() as conn:`,
        `        due = (`,
        `            conn.execute(`,
        `                sa.select(${col("id")}${W ? `, ${col("workspaceId")}` : ""})`,
        `                .where(${found})`,
        `                .order_by(${col("createdAt")}.asc(), ${col("id")}.asc())`,
        `                .limit(500)`,
        `            )`,
        `            .${W ? "tuples" : "scalars"}()`,
        `            .all()`,
        `        )`,
        `    moved = 0`,
        `    for ${W ? "row_id, workspace_id" : "row_id"} in due:`,
        `        try:`,
        `            with db.transaction() as conn:`,
        `                row = conn.execute(sa.select(${table}).where(${W ? `scoped(${table}, workspace_id, ${col("id")} == row_id)` : `${col("id")} == row_id`})).first()`,
        `                if row is not None:`,
        ...(audited
          ? [
              `                    before = ${m}_model.${r.name}.model_validate(row._mapping)`,
              `                    done = ${m}_router.move_${t.name.replace(/-/g, "_")}(conn, before)`,
              `                    audit(`,
              `                        conn,`,
              `                        system_actor(${W ? "workspace_id" : ""}),`,
              `                        resource=${pyStr(r.name)},`,
              `                        action=${pyStr(t.name)},`,
              `                        before=before.model_dump(mode="json", by_alias=True),`,
              `                        after=done.model_dump(mode="json", by_alias=True),`,
              `                    )`,
            ]
          : [`                    ${m}_router.move_${t.name.replace(/-/g, "_")}(conn, ${m}_model.${r.name}.model_validate(row._mapping))`]),
        `            moved += 1`,
        `        except HttpError as e:`,
        `            if e.status != 409:`,
        `                raise`,
        `    return moved`,
      );
    } else {
      custom = true;
      fns.push(
        ``,
        ``,
        `def ${fn}(db: Database) -> None:`,
        `    """${j.name}: ${customJobFunction(j.name)} in jobs_custom.py."""`,
        `    jobs_custom.${customJobFunction(j.name)}(JobContext(db=db))`,
      );
    }
    entries.push(`    Job(${pyStr(j.name)}, ${pyNum(everyMs(j.every)! / 1000)}, ${fn}),`);
  }
  if (model.webhooks.length) {
    fns.push(
      ``,
      ``,
      `def webhook_interval() -> float:`,
      `    """How often queued webhook events are sent, in seconds: WEBHOOK_INTERVAL_MS, 2000 ms when unset or not a positive number."""`,
      `    try:`,
      `        ms = float(os.environ.get("WEBHOOK_INTERVAL_MS", "2000"))`,
      `    except ValueError:`,
      `        return 2.0`,
      `    return ms / 1000 if ms > 0 else 2.0`,
      ``,
      ``,
      `def run_deliver_webhooks(db: Database) -> Delivered:`,
      `    """Sends the queued webhook events that are due."""`,
      `    return deliver_webhooks(db)`,
    );
    entries.push(`    Job(${pyStr(DELIVERY_JOB)}, webhook_interval(), run_deliver_webhooks),`);
  }
  const usesTransition = model.jobs.some((j) => j.transition);
  const resources = [...modules.keys()].sort();
  const scheduler = ["Job", ...(custom ? ["JobContext"] : [])];
  return `${[
    HEADER,
    ``,
    `The spec's background jobs and how often each runs. server/main.py starts them (JOBS=off starts none); the app's tests`,
    `call a job's \`run\` directly.`,
    `"""`,
    ``,
    ...(needs.today ? [`import datetime`] : []),
    ...(model.webhooks.length ? [`import os`] : []),
    ...(needs.today || model.webhooks.length ? [``] : []),
    ...(usesTransition ? [`import sqlalchemy as sa`, ``] : []),
    ...(custom ? [`from server import jobs_custom`] : []),
    ...(usesAudit ? [`from server.audit import audit, system_actor`] : []),
    `from server.db import Database`,
    ...(model.webhooks.length ? [`from server.events import Delivered, deliver_webhooks`] : []),
    ...(usesTransition ? [`from server.http import HttpError`] : []),
    ...resources.map((m) => `from server.models import ${m} as ${m}_model`),
    ...resources.map((m) => `from server.routers import ${m} as ${m}_router`),
    `from server.scheduler import ${importNames(scheduler)}`,
    ...resources.map((m) => `from server.tables import ${m} as ${m}_table`),
    ...(wsUse.size ? [`from server.workspaces import ${[...wsUse].sort().join(", ")}`] : []),
    ...fns,
    ``,
    ``,
    `#: Every background job and how often it runs.`,
    `JOBS: tuple[Job, ...] = (`,
    ...entries,
    `)`,
  ].join("\n")}\n`;
}

/** The runtime's main.py with the jobs started once the app is built, just before it listens. */
export function renderPyMain(runtimeMain: string): string {
  const imports = runtimeMain.replace(`from server.http import StartupError\n`, `from server.http import StartupError\nfrom server.jobs import JOBS\nfrom server.scheduler import start_jobs\n`);
  const started = imports.replace(`    print(f"listening on port {port}", flush=True)\n`, `    start_jobs(db, JOBS)\n    print(f"listening on port {port}", flush=True)\n`);
  if (started === runtimeMain || !imports.includes("start_jobs") || started === imports) throw new Error("python-runtime/server/main.py no longer has what render-jobs expects");
  return started.replace(`Starts the app: opens the database, then listens on PORT (3000 when unset).`, `Starts the app: opens the database, starts the background jobs, then listens on PORT (3000 when unset).`);
}

/** The stub of server/jobs_custom.py: one function per custom job. */
export function renderPyJobsStub(model: ApiModel): string | null {
  const jobs = model.jobs.filter((j) => j.custom);
  if (!jobs.length) return null;
  const out = [
    `"""`,
    `Hand-written background jobs: each runs on the schedule the spec gives it. seeded-codegen wrote this stub once and`,
    `never touches this file again; it is yours to edit. A job that raises is logged and runs again next time.`,
    `"""`,
    ``,
    `from server.scheduler import JobContext`,
  ];
  for (const j of jobs)
    out.push(``, ``, `def ${customJobFunction(j.name)}(ctx: JobContext) -> None:`, `    """${j.name}: runs every ${j.every}. \`ctx.db\` is the app's database (open \`ctx.db.transaction()\` for writes that belong together)."""`, `    _ = ctx`);
  return `${out.join("\n")}\n`;
}
