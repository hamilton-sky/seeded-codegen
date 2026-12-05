import { Router } from "express";
import { randomUUID } from "node:crypto";
import { and, asc, eq, gte, lte, or, sql, type SQL } from "drizzle-orm";
import type { Db } from "../db/client.ts";
import { contracts, files, referenceCounters, suppliers } from "../db/schema.ts";
import {
  contractCreateSchema,
  contractQuerySchema,
  contractUpdateSchema,
  fieldErrors,
  type Contract,
  type ContractPage,
  type ContractQuery,
  type ContractStatus,
} from "../shared/contracts.ts";
import { addMonths, noticeByOf, today } from "../shared/dates.ts";
import { conflict, HttpError, notFound, parse } from "./errors.ts";

type Row = typeof contracts.$inferSelect;

function toApi(row: Row): Contract {
  return {
    id: row.id,
    supplierId: row.supplierId,
    title: row.title,
    annualValue: row.annualValueCents / 100,
    startDate: row.startDate,
    endDate: row.endDate,
    noticeDays: row.noticeDays,
    renewalMonths: row.renewalMonths,
    owner: row.owner,
    document: row.document,
    notes: row.notes,
    reference: row.reference,
    noticeBy: row.noticeBy,
    status: row.status as ContractStatus,
  };
}

function escapeLike(word: string) {
  return word.replace(/[\\%_]/g, (c) => `\\${c}`);
}

export async function listContracts(db: Db, query: Partial<ContractQuery>): Promise<ContractPage> {
  const where: SQL[] = [];
  for (const word of (query.q ?? "").split(/\s+/).filter(Boolean)) {
    const pattern = `%${escapeLike(word)}%`;
    where.push(
      or(
        sql`${contracts.title} ilike ${pattern} escape '\\'`,
        sql`coalesce(${contracts.notes}, '') ilike ${pattern} escape '\\'`,
      )!,
    );
  }
  if (query.supplierId) where.push(eq(contracts.supplierId, query.supplierId));
  if (query.status) where.push(eq(contracts.status, query.status));
  if (query["endDate.gte"]) where.push(gte(contracts.endDate, query["endDate.gte"]));
  if (query["endDate.lte"]) where.push(lte(contracts.endDate, query["endDate.lte"]));
  if (query["noticeBy.gte"]) where.push(gte(contracts.noticeBy, query["noticeBy.gte"]));
  if (query["noticeBy.lte"]) where.push(lte(contracts.noticeBy, query["noticeBy.lte"]));
  if (query["annualValue.gte"] !== undefined)
    where.push(gte(contracts.annualValueCents, Math.round(query["annualValue.gte"] * 100)));
  if (query["annualValue.lte"] !== undefined)
    where.push(lte(contracts.annualValueCents, Math.round(query["annualValue.lte"] * 100)));
  const condition = where.length ? and(...where) : undefined;

  const rows = await db
    .select()
    .from(contracts)
    .where(condition)
    .orderBy(asc(contracts.endDate), asc(contracts.reference))
    .limit(query.limit ?? 10)
    .offset(query.offset ?? 0);
  const [{ total }] = (await db
    .select({ total: sql<number>`count(*)::int` })
    .from(contracts)
    .where(condition)) as [{ total: number }];
  return { items: rows.map(toApi), total: Number(total) };
}

async function nextReference(db: Db): Promise<string> {
  const year = new Date().getFullYear();
  const [row] = await db
    .insert(referenceCounters)
    .values({ year, last: 1 })
    .onConflictDoUpdate({ target: referenceCounters.year, set: { last: sql`${referenceCounters.last} + 1` } })
    .returning({ last: referenceCounters.last });
  return `CT-${year}-${String(row!.last).padStart(4, "0")}`;
}

async function checkReferences(db: Db, supplierId: string | undefined, document: string | null | undefined) {
  const fields: Record<string, string> = {};
  if (supplierId !== undefined) {
    const [s] = await db.select({ id: suppliers.id }).from(suppliers).where(eq(suppliers.id, supplierId));
    if (!s) fields.supplierId = "No supplier has this id";
  }
  if (document) {
    const [f] = await db.select({ isPdf: files.isPdf }).from(files).where(eq(files.id, document));
    if (!f) fields.document = "No upload has this id";
    else if (!f.isPdf) fields.document = "The signed contract must be a PDF";
  }
  const keys = Object.keys(fields);
  if (keys.length) {
    throw new HttpError(400, `Invalid input: ${keys.map((k) => `${k}: ${fields[k]}`).join("; ")}`, fields);
  }
}

export function contractsRouter(db: Db) {
  const router = Router();

  async function load(id: string): Promise<Row> {
    const [row] = await db.select().from(contracts).where(eq(contracts.id, id));
    if (!row) throw notFound("Contract");
    return row;
  }

  router.get("/", async (req, res) => {
    const raw: Record<string, string> = {};
    for (const [k, v] of Object.entries(req.query)) {
      if (typeof v === "string") raw[k] = v;
      else if (Array.isArray(v) && typeof v[0] === "string") raw[k] = v[0];
    }
    const result = contractQuerySchema.safeParse(raw);
    if (!result.success) {
      const fields = fieldErrors(result.error);
      throw new HttpError(400, `Invalid query: ${Object.entries(fields).map(([k, m]) => `${k}: ${m}`).join("; ")}`, fields);
    }
    res.json(await listContracts(db, result.data));
  });

  router.post("/", async (req, res) => {
    const input = parse(contractCreateSchema, req.body);
    await checkReferences(db, input.supplierId, input.document);
    const id = randomUUID();
    await db.insert(contracts).values({
      id,
      supplierId: input.supplierId,
      title: input.title,
      annualValueCents: Math.round(input.annualValue * 100),
      startDate: input.startDate,
      endDate: input.endDate,
      noticeDays: input.noticeDays,
      renewalMonths: input.renewalMonths,
      owner: input.owner,
      document: input.document ?? null,
      notes: input.notes ?? null,
      reference: await nextReference(db),
      noticeBy: noticeByOf(input.endDate, input.noticeDays),
      status: "draft",
    });
    res.status(201).json(toApi(await load(id)));
  });

  router.get("/:id", async (req, res) => {
    res.json(toApi(await load(req.params.id)));
  });

  router.patch("/:id", async (req, res) => {
    const row = await load(req.params.id);
    if (row.status === "terminated" || row.status === "expired") {
      throw conflict(`A ${row.status} contract is kept as it is and cannot be changed`);
    }
    const input = parse(contractUpdateSchema, req.body);
    const current = toApi(row);
    const merged = { ...current, ...Object.fromEntries(Object.entries(input).filter(([, v]) => v !== undefined)) };
    const checked = parse(contractCreateSchema, merged);
    await checkReferences(db, input.supplierId, input.document);
    if (row.status === "active" && !checked.document) {
      throw conflict("An active contract must keep its signed PDF");
    }
    await db
      .update(contracts)
      .set({
        supplierId: checked.supplierId,
        title: checked.title,
        annualValueCents: Math.round(checked.annualValue * 100),
        startDate: checked.startDate,
        endDate: checked.endDate,
        noticeDays: checked.noticeDays,
        renewalMonths: checked.renewalMonths,
        owner: checked.owner,
        document: checked.document ?? null,
        notes: checked.notes ?? null,
        noticeBy: noticeByOf(checked.endDate, checked.noticeDays),
      })
      .where(eq(contracts.id, row.id));
    res.json(toApi(await load(row.id)));
  });

  router.delete("/:id", async (req, res) => {
    const row = await load(req.params.id);
    if (row.status !== "draft") throw conflict(`Only a draft can be deleted; this contract is ${row.status}`);
    await db.delete(contracts).where(eq(contracts.id, row.id));
    res.status(204).end();
  });

  router.post("/:id/activate", async (req, res) => {
    const row = await load(req.params.id);
    if (row.status !== "draft") throw conflict(`Only a draft can be activated; this contract is ${row.status}`);
    if (!row.document) throw conflict("Attach the signed PDF before activating the contract");
    await db.update(contracts).set({ status: "active" }).where(eq(contracts.id, row.id));
    res.json(toApi(await load(row.id)));
  });

  router.post("/:id/renew", async (req, res) => {
    const row = await load(req.params.id);
    if (row.status !== "active") throw conflict(`Only an active contract can be renewed; this contract is ${row.status}`);
    const endDate = addMonths(row.endDate, row.renewalMonths);
    await db
      .update(contracts)
      .set({ endDate, noticeBy: noticeByOf(endDate, row.noticeDays) })
      .where(eq(contracts.id, row.id));
    res.json(toApi(await load(row.id)));
  });

  router.post("/:id/terminate", async (req, res) => {
    const row = await load(req.params.id);
    if (row.status !== "active") throw conflict(`Only an active contract can be terminated; this contract is ${row.status}`);
    if (today() > row.noticeBy) {
      throw conflict(`The last day to give notice was ${row.noticeBy}; the contract renews and cannot be terminated now`);
    }
    await db.update(contracts).set({ status: "terminated" }).where(eq(contracts.id, row.id));
    res.json(toApi(await load(row.id)));
  });

  router.post("/:id/expire", async (req, res) => {
    const row = await load(req.params.id);
    if (row.status !== "active") throw conflict(`Only an active contract can be marked expired; this contract is ${row.status}`);
    if (!(row.endDate < today())) throw conflict(`The contract ends on ${row.endDate}, which has not passed yet`);
    await db.update(contracts).set({ status: "expired" }).where(eq(contracts.id, row.id));
    res.json(toApi(await load(row.id)));
  });

  return router;
}
