// Hand-written rules for WorkOrder: the hooks the generated router calls and the effects of its transitions.
// hookSets: dueBy, closedAt, assigneeId.
import http from "node:http";
import { AsyncLocalStorage } from "node:async_hooks";
import { eq } from "drizzle-orm";
import { workOrders, type WorkOrder } from "../db/work-order-schema.ts";
import type { CreateWorkOrder, UpdateWorkOrder } from "../shared/work-order.ts";
import { HttpError } from "./http.ts";
import type { Change, HookContext } from "./hooks.ts";

// ---- Who is calling ------------------------------------------------------------------------------------------
// Hooks are not handed the request, so the request is kept in an AsyncLocalStorage for the duration of its
// handling (its own events, such as the body being read, included).
const als = new AsyncLocalStorage<http.IncomingMessage>();
const proto = http.Server.prototype as unknown as { emit: (...a: unknown[]) => boolean; __workOrderPatched?: boolean };
if (!proto.__workOrderPatched) {
  proto.__workOrderPatched = true;
  const origEmit = proto.emit;
  proto.emit = function (this: unknown, ...args: unknown[]) {
    if (args[0] === "request") {
      const req = args[1] as http.IncomingMessage;
      const reqEmit = req.emit;
      req.emit = function (this: unknown, ...a: unknown[]) {
        return als.run(req, () => (reqEmit as (...x: unknown[]) => boolean).apply(this, a));
      } as typeof req.emit;
      return als.run(req, () => origEmit.apply(this, args));
    }
    return origEmit.apply(this, args);
  };
}

type Caller = { id: string; role?: string } | undefined;

function caller(): Caller {
  const req = als.getStore();
  if (!req) return undefined;
  const id = req.headers["x-user-id"];
  const role = req.headers["x-user-role"];
  const uid = Array.isArray(id) ? id[0] : id;
  if (!uid) return undefined;
  return { id: uid, role: (Array.isArray(role) ? role[0] : role) || undefined };
}

const isSupervisor = (c: Caller) => c?.role === "supervisor";

// ---- Due times ----------------------------------------------------------------------------------------------
const HOUR = 3600_000;
const DUE_AFTER: Record<string, number> = { urgent: 4 * HOUR, normal: 72 * HOUR, low: 240 * HOUR };

function dueFrom(reportedAt: Date, priority: string): string {
  const after = DUE_AFTER[priority] ?? 72 * HOUR;
  return new Date(reportedAt.getTime() + after).toISOString();
}

const OPEN_BEFORE_WORK = ["reported", "assigned"];
const CLOSED = ["done", "cancelled"];

async function save(ctx: HookContext, id: string, set: Partial<WorkOrder>): Promise<WorkOrder> {
  const rows = await ctx.db.update(workOrders).set(set as never).where(eq(workOrders.id, id)).returning();
  return rows[0] as WorkOrder;
}

function mustBeAssignee(row: WorkOrder, what: string): void {
  const c = caller();
  if (!c) return;
  if (row.assigneeId !== c.id) throw new HttpError(403, `Only the technician who took this work order can ${what}`);
}

// ---- Hooks --------------------------------------------------------------------------------------------------
export async function beforeCreate(input: CreateWorkOrder, _ctx: HookContext): Promise<CreateWorkOrder> {
  const priority = (input as { priority?: string }).priority ?? "normal";
  return { ...input, dueBy: dueFrom(new Date(), priority) } as CreateWorkOrder;
}

export async function beforeUpdate(row: WorkOrder, change: Change<UpdateWorkOrder>, ctx: HookContext): Promise<void> {
  if (change.op === "counter") return;
  if (CLOSED.includes(row.status)) throw new HttpError(409, `This work order is ${row.status} and can no longer be changed`);
  const input = change.input as Record<string, unknown>;
  const c = caller();

  const contentKeys = ["title", "details", "locationId", "photo"];
  const changesContent = contentKeys.some((k) => k in input && input[k] !== undefined && input[k] !== (row as Record<string, unknown>)[k]);
  if (changesContent && !OPEN_BEFORE_WORK.includes(row.status)) {
    throw new HttpError(409, "The title, details, location and photo can only be changed until work has started");
  }

  const newPriority = input.priority as string | undefined;
  if (newPriority !== undefined && newPriority !== row.priority) {
    if (c && !isSupervisor(c)) throw new HttpError(403, "Only a supervisor can change how urgent a work order is");
    const reportedAt = new Date((row as unknown as { createdAt: string | Date }).createdAt ?? Date.now());
    const dueBy = dueFrom(reportedAt, newPriority);
    input.dueBy = dueBy;
    await save(ctx, row.id, { dueBy } as Partial<WorkOrder>);
  }
}

// ---- Transition effects -------------------------------------------------------------------------------------
export async function take(row: WorkOrder, _before: WorkOrder, _body: unknown, ctx: HookContext): Promise<WorkOrder> {
  const c = caller();
  if (!c) return row;
  return save(ctx, row.id, { assigneeId: c.id } as Partial<WorkOrder>);
}

export async function release(row: WorkOrder, before: WorkOrder, _body: unknown, ctx: HookContext): Promise<WorkOrder> {
  mustBeAssignee(before, "give it back");
  return save(ctx, row.id, { assigneeId: null } as Partial<WorkOrder>);
}

export async function start(row: WorkOrder, before: WorkOrder, _body: unknown, _ctx: HookContext): Promise<WorkOrder> {
  mustBeAssignee(before, "start work on it");
  return row;
}

export async function hold(row: WorkOrder, before: WorkOrder, _body: unknown, _ctx: HookContext): Promise<WorkOrder> {
  mustBeAssignee(before, "put it on hold");
  return row;
}

export async function resume(row: WorkOrder, before: WorkOrder, _body: unknown, _ctx: HookContext): Promise<WorkOrder> {
  mustBeAssignee(before, "carry on with it");
  return row;
}

export async function finish(row: WorkOrder, before: WorkOrder, _body: unknown, ctx: HookContext): Promise<WorkOrder> {
  mustBeAssignee(before, "finish it");
  return save(ctx, row.id, { closedAt: new Date().toISOString() } as Partial<WorkOrder>);
}

export async function cancel(row: WorkOrder, before: WorkOrder, _body: unknown, _ctx: HookContext): Promise<WorkOrder> {
  const c = caller();
  if (c && !isSupervisor(c) && before.status !== "reported") {
    throw new HttpError(409, "You can only cancel your work order while nobody has taken it");
  }
  return row;
}
