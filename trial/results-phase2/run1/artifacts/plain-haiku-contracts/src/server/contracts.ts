import { randomUUID } from "node:crypto";
import express, { type Request } from "express";
import { and, asc, count, eq, gte, ilike, isNotNull, lt, lte, or, sql, type SQL } from "drizzle-orm";
import type { Db } from "../db/client.ts";
import { contracts, files, referenceCounters, suppliers } from "../db/schema.ts";
import { addDays, addMonths, isIsoDate, todayIso } from "../shared/dates.ts";
import { contractDateFields, contractFormSchema, contractPatchSchema, CONTRACT_STATUSES } from "../shared/contracts.ts";
import { conflict, fieldsOf, invalid } from "./errors.ts";
import { contractOut, findContract } from "./serialize.ts";

const DEFAULT_NOTICE_DAYS = 60;
const DEFAULT_RENEWAL_MONTHS = 12;

// Assigns the next CT-<year>-<nnnn> reference. One atomic upsert per call.
async function nextReference(db: Db, year: number): Promise<string> {
  const [row] = await db
    .insert(referenceCounters)
    .values({ year, last: 1 })
    .onConflictDoUpdate({
      target: referenceCounters.year,
      set: { last: sql`${referenceCounters.last} + 1` },
    })
    .returning({ last: referenceCounters.last });
  return `CT-${year}-${String(row.last).padStart(4, "0")}`;
}

// Supplier and document must exist. Returns field errors for any that do not.
async function referenceFields(
  db: Db,
  input: { supplierId: string; document?: string | null },
): Promise<Record<string, string>> {
  const fields: Record<string, string> = {};
  const [supplier] = await db
    .select({ id: suppliers.id })
    .from(suppliers)
    .where(eq(suppliers.id, input.supplierId))
    .limit(1);
  if (!supplier) fields.supplierId = "Unknown supplier";
  if (input.document) {
    const [doc] = await db.select({ id: files.id }).from(files).where(eq(files.id, input.document)).limit(1);
    if (!doc) fields.document = "Unknown document";
  }
  return fields;
}

function queryString(req: Request, name: string): string | undefined {
  const v = req.query[name];
  return typeof v === "string" && v !== "" ? v : undefined;
}

// Parses a numeric query parameter; records a field error when it is not a number.
function queryNumber(
  raw: string | undefined,
  name: string,
  fields: Record<string, string>,
  integer: boolean,
): number | undefined {
  if (raw === undefined) return undefined;
  const n = Number(raw);
  const ok = /^-?\d+(\.\d+)?$/.test(raw) && Number.isFinite(n) && (!integer || Number.isInteger(n));
  if (!ok) {
    fields[name] = integer ? "Must be a whole number" : "Must be a number";
    return undefined;
  }
  return n;
}

function queryDate(raw: string | undefined, name: string, fields: Record<string, string>): string | undefined {
  if (raw === undefined) return undefined;
  if (!isIsoDate(raw)) {
    fields[name] = "Must be a date like 2026-01-31";
    return undefined;
  }
  return raw;
}

export function contractsRouter(db: Db) {
  const router = express.Router();

  router.get("/", async (req, res) => {
    const fields: Record<string, string> = {};
    const conds: SQL[] = [];

    const words = (queryString(req, "q") ?? "").trim().split(/\s+/).filter(Boolean).slice(0, 20);
    for (const word of words) {
      const pattern = `%${word.replace(/[\\%_]/g, (m) => `\\${m}`)}%`;
      const match = or(ilike(contracts.title, pattern), ilike(contracts.notes, pattern));
      if (match) conds.push(match);
    }

    const supplierId = queryString(req, "supplierId");
    if (supplierId) conds.push(eq(contracts.supplierId, supplierId));

    const status = queryString(req, "status");
    if (status !== undefined) {
      if ((CONTRACT_STATUSES as readonly string[]).includes(status)) {
        conds.push(eq(contracts.status, status));
      } else {
        fields.status = `Must be one of ${CONTRACT_STATUSES.join(", ")}`;
      }
    }

    const endGte = queryDate(queryString(req, "endDate.gte"), "endDate.gte", fields);
    const endLte = queryDate(queryString(req, "endDate.lte"), "endDate.lte", fields);
    const noticeGte = queryDate(queryString(req, "noticeBy.gte"), "noticeBy.gte", fields);
    const noticeLte = queryDate(queryString(req, "noticeBy.lte"), "noticeBy.lte", fields);
    if (endGte) conds.push(gte(contracts.endDate, endGte));
    if (endLte) conds.push(lte(contracts.endDate, endLte));
    if (noticeGte) conds.push(gte(contracts.noticeBy, noticeGte));
    if (noticeLte) conds.push(lte(contracts.noticeBy, noticeLte));

    const daysGte = queryNumber(queryString(req, "noticeDays.gte"), "noticeDays.gte", fields, true);
    const daysLte = queryNumber(queryString(req, "noticeDays.lte"), "noticeDays.lte", fields, true);
    if (daysGte !== undefined) conds.push(gte(contracts.noticeDays, daysGte));
    if (daysLte !== undefined) conds.push(lte(contracts.noticeDays, daysLte));

    // Values are given in euros; the column holds cents.
    const valueGte = queryNumber(queryString(req, "annualValue.gte"), "annualValue.gte", fields, false);
    const valueLte = queryNumber(queryString(req, "annualValue.lte"), "annualValue.lte", fields, false);
    if (valueGte !== undefined) conds.push(gte(contracts.annualCents, Math.round(valueGte * 100)));
    if (valueLte !== undefined) conds.push(lte(contracts.annualCents, Math.round(valueLte * 100)));

    const limit = queryNumber(queryString(req, "limit"), "limit", fields, true) ?? 10;
    const offset = queryNumber(queryString(req, "offset"), "offset", fields, true) ?? 0;
    if (limit < 1 || limit > 100) fields.limit = "Must be 1 to 100";
    if (offset < 0) fields.offset = "Must be 0 or more";
    if (Object.keys(fields).length > 0) throw invalid(fields);

    const where = and(...conds);
    const [{ n }] = await db.select({ n: count() }).from(contracts).where(where);
    const rows = await db
      .select()
      .from(contracts)
      .where(where)
      .orderBy(asc(contracts.endDate), asc(contracts.id))
      .limit(limit)
      .offset(offset);
    res.json({ items: rows.map(contractOut), total: Number(n) });
  });

  router.post("/", async (req, res) => {
    const parsed = contractFormSchema.safeParse(req.body);
    if (!parsed.success) throw invalid(fieldsOf(parsed.error.issues));
    const input = parsed.data;
    const problems = {
      ...contractDateFields(input),
      ...(await referenceFields(db, input)),
    };
    if (Object.keys(problems).length > 0) throw invalid(problems);

    const noticeDays = input.noticeDays ?? DEFAULT_NOTICE_DAYS;
    const renewalMonths = input.renewalMonths ?? DEFAULT_RENEWAL_MONTHS;
    const reference = await nextReference(db, new Date().getUTCFullYear());
    const [row] = await db
      .insert(contracts)
      .values({
        id: randomUUID(),
        reference,
        supplierId: input.supplierId,
        title: input.title,
        annualCents: Math.round(input.annualValue * 100),
        startDate: input.startDate,
        endDate: input.endDate,
        noticeDays,
        renewalMonths,
        noticeBy: addDays(input.endDate, -noticeDays),
        owner: input.owner,
        documentId: input.document ?? null,
        notes: input.notes || null,
        status: "draft",
      })
      .returning();
    res.status(201).json(contractOut(row));
  });

  router.get("/:id", async (req, res) => {
    res.json(contractOut(await findContract(db, req.params.id)));
  });

  router.patch("/:id", async (req, res) => {
    const existing = await findContract(db, req.params.id);
    if (existing.status !== "draft" && existing.status !== "active") {
      throw conflict(`A ${existing.status} contract cannot be changed`);
    }
    const parsed = contractPatchSchema.safeParse(req.body);
    if (!parsed.success) throw invalid(fieldsOf(parsed.error.issues));
    const given = Object.fromEntries(Object.entries(parsed.data).filter(([, v]) => v !== undefined));
    const merged = {
      supplierId: existing.supplierId,
      title: existing.title,
      annualValue: existing.annualCents / 100,
      startDate: existing.startDate,
      endDate: existing.endDate,
      noticeDays: existing.noticeDays,
      renewalMonths: existing.renewalMonths,
      owner: existing.owner,
      document: existing.documentId,
      notes: existing.notes,
      ...given,
    };
    const full = contractFormSchema.safeParse(merged);
    if (!full.success) throw invalid(fieldsOf(full.error.issues));
    const input = full.data;
    const problems = {
      ...contractDateFields(input),
      ...(await referenceFields(db, input)),
    };
    if (Object.keys(problems).length > 0) throw invalid(problems);

    const noticeDays = input.noticeDays ?? DEFAULT_NOTICE_DAYS;
    const renewalMonths = input.renewalMonths ?? DEFAULT_RENEWAL_MONTHS;
    const [row] = await db
      .update(contracts)
      .set({
        supplierId: input.supplierId,
        title: input.title,
        annualCents: Math.round(input.annualValue * 100),
        startDate: input.startDate,
        endDate: input.endDate,
        noticeDays,
        renewalMonths,
        noticeBy: addDays(input.endDate, -noticeDays),
        owner: input.owner,
        documentId: input.document ?? null,
        notes: input.notes || null,
      })
      .where(eq(contracts.id, existing.id))
      .returning();
    res.json(contractOut(row));
  });

  router.delete("/:id", async (req, res) => {
    const existing = await findContract(db, req.params.id);
    if (existing.status !== "draft") throw conflict("Only a draft contract can be deleted");
    await db.delete(contracts).where(and(eq(contracts.id, existing.id), eq(contracts.status, "draft")));
    res.status(204).end();
  });

  // Moves. Each one is a single conditional UPDATE, so two requests cannot both win.
  // When nothing changes, the row is read again to say why.

  router.post("/:id/activate", async (req, res) => {
    const [row] = await db
      .update(contracts)
      .set({ status: "active" })
      .where(and(eq(contracts.id, req.params.id), eq(contracts.status, "draft"), isNotNull(contracts.documentId)))
      .returning();
    if (row) return res.json(contractOut(row));
    const current = await findContract(db, req.params.id);
    if (current.status !== "draft") throw conflict(`Only a draft can be activated; this one is ${current.status}`);
    throw conflict("Attach the signed PDF before activating");
  });

  router.post("/:id/renew", async (req, res) => {
    const current = await findContract(db, req.params.id);
    if (current.status !== "active") throw conflict(`Only an active contract can be renewed; this one is ${current.status}`);
    const newEnd = addMonths(current.endDate, current.renewalMonths);
    const [row] = await db
      .update(contracts)
      .set({ endDate: newEnd, noticeBy: addDays(newEnd, -current.noticeDays) })
      .where(
        and(eq(contracts.id, current.id), eq(contracts.status, "active"), eq(contracts.endDate, current.endDate)),
      )
      .returning();
    if (!row) throw conflict("The contract changed while it was being renewed; try again");
    res.json(contractOut(row));
  });

  router.post("/:id/terminate", async (req, res) => {
    const today = todayIso();
    const [row] = await db
      .update(contracts)
      .set({ status: "terminated" })
      .where(
        and(
          eq(contracts.id, req.params.id),
          eq(contracts.status, "active"),
          gte(contracts.noticeBy, today),
        ),
      )
      .returning();
    if (row) return res.json(contractOut(row));
    const current = await findContract(db, req.params.id);
    if (current.status !== "active") {
      throw conflict(`Only an active contract can be terminated; this one is ${current.status}`);
    }
    throw conflict(`The last day to give notice was ${current.noticeBy}; this contract now renews`);
  });

  router.post("/:id/expire", async (req, res) => {
    const today = todayIso();
    const [row] = await db
      .update(contracts)
      .set({ status: "expired" })
      .where(and(eq(contracts.id, req.params.id), eq(contracts.status, "active"), lt(contracts.endDate, today)))
      .returning();
    if (row) return res.json(contractOut(row));
    const current = await findContract(db, req.params.id);
    if (current.status !== "active") {
      throw conflict(`Only an active contract can be expired; this one is ${current.status}`);
    }
    throw conflict(`The end date ${current.endDate} has not passed yet`);
  });

  return router;
}
