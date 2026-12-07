// Hand-written rules for WorkOrder: the hooks the generated router calls and the handlers of its custom actions.
// seeded-codegen wrote this stub once and never touches this file again; it is yours to edit. A thrown
// HttpError(status, message) answers that status with {"error": message}; any other error answers 500.
// hookSets: dueBy, assigneeId, closedAt. The generated tests assert these fields for presence and type only.
//
// Known gap: HookContext and the effect signature carry no caller. Rules that depend on who is calling
// (only the technician who took a work order may start, hold, resume or finish it; only a supervisor may change
// priority; the reporter may cancel only while nobody has taken it) cannot be checked here yet. Those parts are
// marked GAP below and need the caller passed to hooks and effects.
import { eq } from "drizzle-orm";
import { workOrders, type WorkOrder } from "../db/work-order-schema.ts";
import type { CreateWorkOrder, UpdateWorkOrder } from "../shared/work-order.ts";
import { HttpError } from "./http.ts";
import type { Change, HookContext } from "./hooks.ts";

type Priority = "low" | "normal" | "urgent";

const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;

/** Due window from when the work order was reported: urgent 4 hours, normal 3 days, low 10 days. */
const WINDOW_MS: Record<Priority, number> = { urgent: 4 * HOUR, normal: 3 * DAY, low: 10 * DAY };

function dueAt(priority: string | undefined, reportedAt: Date): string {
  const p: Priority = priority === "urgent" || priority === "low" ? priority : "normal";
  return new Date(reportedAt.getTime() + WINDOW_MS[p]).toISOString();
}

/** Work that has started: anything past reported and assigned. */
const STARTED = ["in-progress", "on-hold", "done", "cancelled"];

/**
 * Runs on POST /work-orders after the body validated, before the insert. Return the input to insert, as is or
 * changed. Throw new HttpError(status, message) to refuse the request: nothing is written. ctx.db is the
 * transaction this hook and the insert share.
 */
export async function beforeCreate(input: CreateWorkOrder, _ctx: HookContext): Promise<CreateWorkOrder> {
  const reportedAt = new Date();
  // The status starts as reported (the state machine's default). The due time comes from the priority.
  return { ...input, dueBy: dueAt(input.priority, reportedAt) } as CreateWorkOrder;
}

/**
 * Runs on PATCH /work-orders/:id
 * after the body validated, before anything is written, with the current row and the change.
 * Throw new HttpError(status, message) to refuse the request: nothing is written. ctx.db is the transaction
 * this hook and the write share.
 */
export async function beforeUpdate(row: WorkOrder, change: Change<UpdateWorkOrder>, ctx: HookContext): Promise<void> {
  if (change.op === "counter") return;
  if (row.status === "done" || row.status === "cancelled") {
    throw new HttpError(409, "A work order that is done or cancelled can no longer be changed");
  }
  const input = change.input;
  const workStarted = STARTED.includes(row.status);
  if (workStarted && (input.title !== undefined || input.details !== undefined || input.locationId !== undefined || input.photo !== undefined)) {
    throw new HttpError(409, "Work has started, so the title, details, location and photo can no longer be changed");
  }
  // GAP: only a supervisor may change priority after the report. The caller's role is not visible here.
  if (input.priority !== undefined && input.priority !== row.priority) {
    // The due time is worked out again from when the work order was reported. The write of the row is
    // in the same transaction as the router's update.
    const reportedAt = new Date(row.createdAt as string | Date);
    await ctx.db.update(workOrders).set({ dueBy: dueAt(input.priority, reportedAt) }).where(eq(workOrders.id, row.id));
  }
}

/**
 * The effect of the transition POST /work-orders/:id/take (reported -> assigned): runs after the row moved, in the same
 * transaction (ctx.db), with the moved row, the row before and the request body. Do what else the move means (other
 * fields, other tables) and return the row to answer with. A throw (e.g. HttpError(409, ...)) undoes the move too.
 */
export async function take(_row: WorkOrder, _before: WorkOrder, _body: unknown, _ctx: HookContext): Promise<WorkOrder> {
  // GAP: take must set assigneeId to the calling technician. The effect receives no caller, so it cannot be
  // written yet. Refused rather than set to a wrong user.
  throw new HttpError(501, "take needs the caller's id: the effect does not receive the caller yet");
}

/**
 * The effect of the transition POST /work-orders/:id/release (assigned -> reported): runs after the row moved, in the same
 * transaction (ctx.db), with the moved row, the row before and the request body. Do what else the move means (other
 * fields, other tables) and return the row to answer with. A throw (e.g. HttpError(409, ...)) undoes the move too.
 */
export async function release(row: WorkOrder, _before: WorkOrder, _body: unknown, ctx: HookContext): Promise<WorkOrder> {
  // Goes back to reported with nobody on it.
  const [moved] = await ctx.db.update(workOrders).set({ assigneeId: null }).where(eq(workOrders.id, row.id)).returning();
  if (!moved) throw new HttpError(404, "Work order not found");
  return moved;
}

/**
 * The effect of the transition POST /work-orders/:id/start (assigned -> in-progress): runs after the row moved, in the same
 * transaction (ctx.db), with the moved row, the row before and the request body. Do what else the move means (other
 * fields, other tables) and return the row to answer with. A throw (e.g. HttpError(409, ...)) undoes the move too.
 */
export async function start(row: WorkOrder, _before: WorkOrder, _body: unknown, _ctx: HookContext): Promise<WorkOrder> {
  // GAP: only the technician holding the work order may start it (caller not visible here).
  return row;
}

/**
 * The effect of the transition POST /work-orders/:id/hold (in-progress -> on-hold): runs after the row moved, in the same
 * transaction (ctx.db), with the moved row, the row before and the request body. Do what else the move means (other
 * fields, other tables) and return the row to answer with. A throw (e.g. HttpError(409, ...)) undoes the move too.
 */
export async function hold(row: WorkOrder, _before: WorkOrder, _body: unknown, _ctx: HookContext): Promise<WorkOrder> {
  // GAP: only the technician holding the work order may put it on hold (caller not visible here).
  return row;
}

/**
 * The effect of the transition POST /work-orders/:id/resume (on-hold -> in-progress): runs after the row moved, in the same
 * transaction (ctx.db), with the moved row, the row before and the request body. Do what else the move means (other
 * fields, other tables) and return the row to answer with. A throw (e.g. HttpError(409, ...)) undoes the move too.
 */
export async function resume(row: WorkOrder, _before: WorkOrder, _body: unknown, _ctx: HookContext): Promise<WorkOrder> {
  // GAP: only the technician holding the work order may resume it (caller not visible here).
  return row;
}

/**
 * The effect of the transition POST /work-orders/:id/finish (in-progress -> done): runs after the row moved, in the same
 * transaction (ctx.db), with the moved row, the row before and the request body. Do what else the move means (other
 * fields, other tables) and return the row to answer with. A throw (e.g. HttpError(409, ...)) undoes the move too.
 */
export async function finish(row: WorkOrder, _before: WorkOrder, _body: unknown, ctx: HookContext): Promise<WorkOrder> {
  // GAP: only the technician holding the work order may finish it (caller not visible here).
  const [moved] = await ctx.db.update(workOrders).set({ closedAt: new Date().toISOString() }).where(eq(workOrders.id, row.id)).returning();
  if (!moved) throw new HttpError(404, "Work order not found");
  return moved;
}

/**
 * The effect of the transition POST /work-orders/:id/cancel (reported or assigned or in-progress or on-hold -> cancelled): runs after the row moved, in the same
 * transaction (ctx.db), with the moved row, the row before and the request body. Do what else the move means (other
 * fields, other tables) and return the row to answer with. A throw (e.g. HttpError(409, ...)) undoes the move too.
 */
export async function cancel(row: WorkOrder, _before: WorkOrder, _body: unknown, ctx: HookContext): Promise<WorkOrder> {
  // GAP: the reporter may cancel only while nobody has taken it; a supervisor at any point before done (caller not visible here).
  const [moved] = await ctx.db.update(workOrders).set({ closedAt: new Date().toISOString() }).where(eq(workOrders.id, row.id)).returning();
  if (!moved) throw new HttpError(404, "Work order not found");
  return moved;
}
