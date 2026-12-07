// Hand-written rules for WorkOrder: the hooks the generated router calls and the handlers of its custom actions.
// seeded-codegen wrote this stub once and never touches this file again; it is yours to edit. A thrown
// HttpError(status, message) answers that status with {"error": message}; any other error answers 500.
// hookSets: dueBy, assigneeId, closedAt. The generated tests assert these fields for presence and type only.
import { desc, eq } from "drizzle-orm";
import { workOrders, type WorkOrder } from "../db/work-order-schema.ts";
import type { CreateWorkOrder, UpdateWorkOrder } from "../shared/work-order.ts";
import { HttpError } from "./http.ts";
import type { Change, HookContext } from "./hooks.ts";

/** Hours from being reported until a work order is due, by urgency. */
const DUE_HOURS: Record<string, number> = { urgent: 4, normal: 72, low: 240 };

/** Fields a reporter or supervisor may change only until work has started. */
const CONTENT_FIELDS = ["title", "details", "locationId", "photo"] as const;

function dueFrom(start: Date, priority: string): string {
  const hours = DUE_HOURS[priority] ?? DUE_HOURS.normal;
  return new Date(start.getTime() + hours * 60 * 60 * 1000).toISOString();
}

/**
 * Runs on POST /work-orders after the body validated, before the insert. Return the input to insert, as is or
 * changed. Throw new HttpError(status, message) to refuse the request: nothing is written. ctx.db is the
 * transaction this hook and the insert share.
 */
export async function beforeCreate(input: CreateWorkOrder, ctx: HookContext): Promise<CreateWorkOrder> {
  // Next number: WO-00042 style. Numbers are zero-padded, so the text order is the number order.
  const [last] = await ctx.db
    .select({ number: workOrders.number })
    .from(workOrders)
    .orderBy(desc(workOrders.number))
    .limit(1);
  const next = last?.number ? Number(last.number.slice(3)) + 1 : 1;
  const number = `WO-${String(next).padStart(5, "0")}`;

  const priority = input.priority ?? "normal";
  const dueBy = dueFrom(new Date(), priority);
  return { ...input, number, dueBy } as CreateWorkOrder;
}

/**
 * Runs on PATCH /work-orders/:id
 * after the body validated, before anything is written, with the current row and the change.
 * Throw new HttpError(status, message) to refuse the request: nothing is written. ctx.db is the transaction
 * this hook and the write share.
 */
export async function beforeUpdate(row: WorkOrder, change: Change<UpdateWorkOrder>, _ctx: HookContext): Promise<void> {
  if (change.op === "counter") return;
  const input = change.input as Record<string, unknown>;

  if (row.status === "done" || row.status === "cancelled") {
    throw new HttpError(409, "A work order that is done or cancelled can no longer be changed");
  }

  const touchesContent = CONTENT_FIELDS.some((k) => input[k] !== undefined);
  if (touchesContent && row.status !== "reported" && row.status !== "assigned") {
    throw new HttpError(409, "Title, details, location and photo can only be changed until work has started");
  }

  // Changing urgency works the due time out again from when the work order was reported.
  // Only a supervisor may change urgency; see the note in the final message: the hook context does not carry the caller.
  if (input.priority !== undefined && input.priority !== row.priority) {
    input.dueBy = dueFrom(new Date(String(row.createdAt)), String(input.priority));
  }
}

/** Moves the row in the transaction and returns it as stored. */
async function setFields(row: WorkOrder, values: Partial<WorkOrder>, ctx: HookContext): Promise<WorkOrder> {
  const [updated] = await ctx.db.update(workOrders).set(values).where(eq(workOrders.id, row.id)).returning();
  return updated;
}

/**
 * The effect of the transition POST /work-orders/:id/take (reported -> assigned): runs after the row moved, in the same
 * transaction (ctx.db), with the moved row, the row before and the request body. Do what else the move means (other
 * fields, other tables) and return the row to answer with. A throw (e.g. HttpError(409, ...)) undoes the move too.
 */
export async function take(_row: WorkOrder, _before: WorkOrder, _body: unknown, _ctx: HookContext): Promise<WorkOrder> {
  // The take must record the technician who takes the work order as assigneeId. The hook context carries no caller,
  // so this cannot be written correctly here. Refuse loudly rather than leave an assigned work order with nobody on it.
  throw new HttpError(501, "take needs the caller's id to set assigneeId: the hook context does not carry the caller yet");
}

/**
 * The effect of the transition POST /work-orders/:id/release (assigned -> reported): runs after the row moved, in the same
 * transaction (ctx.db), with the moved row, the row before and the request body. Do what else the move means (other
 * fields, other tables) and return the row to answer with. A throw (e.g. HttpError(409, ...)) undoes the move too.
 */
export async function release(row: WorkOrder, _before: WorkOrder, _body: unknown, ctx: HookContext): Promise<WorkOrder> {
  return setFields(row, { assigneeId: null }, ctx);
}

/**
 * The effect of the transition POST /work-orders/:id/start (assigned -> in-progress): runs after the row moved, in the same
 * transaction (ctx.db), with the moved row, the row before and the request body. Do what else the move means (other
 * fields, other tables) and return the row to answer with. A throw (e.g. HttpError(409, ...)) undoes the move too.
 */
export async function start(row: WorkOrder, _before: WorkOrder, _body: unknown, _ctx: HookContext): Promise<WorkOrder> {
  // Only the assignee may start: needs the caller (see take). The state move itself is already checked.
  return row;
}

/**
 * The effect of the transition POST /work-orders/:id/hold (in-progress -> on-hold): runs after the row moved, in the same
 * transaction (ctx.db), with the moved row, the row before and the request body. Do what else the move means (other
 * fields, other tables) and return the row to answer with. A throw (e.g. HttpError(409, ...)) undoes the move too.
 */
export async function hold(row: WorkOrder, _before: WorkOrder, _body: unknown, _ctx: HookContext): Promise<WorkOrder> {
  return row;
}

/**
 * The effect of the transition POST /work-orders/:id/resume (on-hold -> in-progress): runs after the row moved, in the same
 * transaction (ctx.db), with the moved row, the row before and the request body. Do what else the move means (other
 * fields, other tables) and return the row to answer with. A throw (e.g. HttpError(409, ...)) undoes the move too.
 */
export async function resume(row: WorkOrder, _before: WorkOrder, _body: unknown, _ctx: HookContext): Promise<WorkOrder> {
  return row;
}

/**
 * The effect of the transition POST /work-orders/:id/finish (in-progress -> done): runs after the row moved, in the same
 * transaction (ctx.db), with the moved row, the row before and the request body. Do what else the move means (other
 * fields, other tables) and return the row to answer with. A throw (e.g. HttpError(409, ...)) undoes the move too.
 */
export async function finish(row: WorkOrder, _before: WorkOrder, _body: unknown, ctx: HookContext): Promise<WorkOrder> {
  return setFields(row, { closedAt: new Date().toISOString() }, ctx);
}

/**
 * The effect of the transition POST /work-orders/:id/cancel (reported or assigned or in-progress or on-hold -> cancelled): runs after the row moved, in the same
 * transaction (ctx.db), with the moved row, the row before and the request body. Do what else the move means (other
 * fields, other tables) and return the row to answer with. A throw (e.g. HttpError(409, ...)) undoes the move too.
 */
export async function cancel(row: WorkOrder, _before: WorkOrder, _body: unknown, ctx: HookContext): Promise<WorkOrder> {
  // The reporter may cancel only while nobody has taken it: the owner check needs the caller (see take).
  return setFields(row, { closedAt: new Date().toISOString() }, ctx);
}
