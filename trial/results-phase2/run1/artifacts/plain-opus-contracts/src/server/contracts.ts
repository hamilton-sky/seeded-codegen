import { Router } from "express";
import { and, asc, count, eq, gte, lte, sql, type SQL } from "drizzle-orm";
import { randomUUID } from "node:crypto";
import type { Db } from "../db/client.ts";
import { contracts, files, referenceCounters, suppliers } from "../db/schema.ts";
import {
  END_AFTER_START,
  contractCreateSchema,
  contractQuerySchema,
  contractUpdateSchema,
  type Contract,
  type ContractStatus,
} from "../shared/contracts.ts";
import { addMonths, noticeByOf, today } from "../shared/dates.ts";
import { badFields, conflict, notFound, parseOr400, parseQueryOr400 } from "./errors.ts";
import { DEFAULT_LIMIT } from "./pagination.ts";

export const contractSelection = {
  id: contracts.id,
  supplierId: contracts.supplierId,
  supplierName: suppliers.name,
  title: contracts.title,
  annualValueCents: contracts.annualValueCents,
  startDate: contracts.startDate,
  endDate: contracts.endDate,
  noticeDays: contracts.noticeDays,
  renewalMonths: contracts.renewalMonths,
  owner: contracts.owner,
  document: contracts.document,
  notes: contracts.notes,
  reference: contracts.reference,
  noticeBy: contracts.noticeBy,
  status: contracts.status,
};

type ContractSelected = Omit<Contract, "annualValue" | "status"> & { annualValueCents: number; status: string };

export function toContract(row: ContractSelected): Contract {
  return {
    id: row.id,
    supplierId: row.supplierId,
    supplierName: row.supplierName,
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

const toCents = (euros: number) => Math.round(euros * 100);

function escapeLike(word: string): string {
  return word.replace(/[\\%_]/g, (c) => `\\${c}`);
}

export function contractsRouter(db: Db): Router {
  const router = Router();

  async function load(id: string): Promise<Contract> {
    const [row] = await db
      .select(contractSelection)
      .from(contracts)
      .innerJoin(suppliers, eq(contracts.supplierId, suppliers.id))
      .where(eq(contracts.id, id));
    if (!row) throw notFound("Contract");
    return toContract(row);
  }

  async function checkReferences(supplierId: string | undefined, document: string | null | undefined) {
    const fields: Record<string, string> = {};
    if (supplierId !== undefined) {
      const [s] = await db.select({ id: suppliers.id }).from(suppliers).where(eq(suppliers.id, supplierId));
      if (!s) fields.supplierId = "Unknown supplier";
    }
    if (document !== undefined && document !== null) {
      const [f] = await db.select({ isPdf: files.isPdf }).from(files).where(eq(files.id, document));
      if (!f) fields.document = "Unknown document: upload the file first";
      else if (!f.isPdf) fields.document = "The signed copy must be a PDF";
    }
    if (Object.keys(fields).length > 0) throw badFields(fields);
  }

  async function nextReference(): Promise<string> {
    const year = new Date().getUTCFullYear();
    const [row] = await db
      .insert(referenceCounters)
      .values({ year, last: 1 })
      .onConflictDoUpdate({ target: referenceCounters.year, set: { last: sql`${referenceCounters.last} + 1` } })
      .returning({ last: referenceCounters.last });
    return `CT-${year}-${String(row.last).padStart(4, "0")}`;
  }

  router.get("/", async (req, res) => {
    const query = parseQueryOr400(contractQuerySchema, req.query);
    const where: SQL[] = [];
    for (const word of (query.q ?? "").trim().split(/\s+/).filter(Boolean)) {
      const pattern = `%${escapeLike(word)}%`;
      where.push(sql`(${contracts.title} ilike ${pattern} or coalesce(${contracts.notes}, '') ilike ${pattern})`);
    }
    if (query.supplierId) where.push(eq(contracts.supplierId, query.supplierId));
    if (query.status) where.push(eq(contracts.status, query.status));
    if (query["endDate.gte"]) where.push(gte(contracts.endDate, query["endDate.gte"]));
    if (query["endDate.lte"]) where.push(lte(contracts.endDate, query["endDate.lte"]));
    if (query["noticeBy.gte"]) where.push(gte(contracts.noticeBy, query["noticeBy.gte"]));
    if (query["noticeBy.lte"]) where.push(lte(contracts.noticeBy, query["noticeBy.lte"]));
    if (query["annualValue.gte"] !== undefined) where.push(gte(contracts.annualValueCents, toCents(query["annualValue.gte"])));
    if (query["annualValue.lte"] !== undefined) where.push(lte(contracts.annualValueCents, toCents(query["annualValue.lte"])));
    const condition = where.length > 0 ? and(...where) : undefined;

    const [{ total }] = await db.select({ total: count() }).from(contracts).where(condition);
    const rows = await db
      .select(contractSelection)
      .from(contracts)
      .innerJoin(suppliers, eq(contracts.supplierId, suppliers.id))
      .where(condition)
      .orderBy(asc(contracts.endDate), asc(contracts.reference))
      .limit(query.limit ?? DEFAULT_LIMIT)
      .offset(query.offset ?? 0);
    res.json({ items: rows.map(toContract), total: Number(total) });
  });

  router.post("/", async (req, res) => {
    const input = parseOr400(contractCreateSchema, req.body);
    await checkReferences(input.supplierId, input.document);
    const id = randomUUID();
    await db.insert(contracts).values({
      id,
      supplierId: input.supplierId,
      title: input.title,
      annualValueCents: toCents(input.annualValue),
      startDate: input.startDate,
      endDate: input.endDate,
      noticeDays: input.noticeDays,
      renewalMonths: input.renewalMonths,
      owner: input.owner,
      document: input.document ?? null,
      notes: input.notes ?? null,
      reference: await nextReference(),
      noticeBy: noticeByOf(input.endDate, input.noticeDays),
      status: "draft",
    });
    res.status(201).json(await load(id));
  });

  router.get("/:id", async (req, res) => {
    res.json(await load(req.params.id));
  });

  router.patch("/:id", async (req, res) => {
    const current = await load(req.params.id);
    const input = parseOr400(contractUpdateSchema, req.body);
    const startDate = input.startDate ?? current.startDate;
    const endDate = input.endDate ?? current.endDate;
    if (endDate <= startDate) throw badFields({ endDate: END_AFTER_START });
    await checkReferences(input.supplierId, input.document);
    if (current.status === "terminated" || current.status === "expired") {
      throw conflict(`A ${current.status} contract is kept as it is and cannot be changed`);
    }
    if (current.status === "active" && input.document === null) {
      throw conflict("An active contract must keep its signed copy");
    }
    const noticeDays = input.noticeDays ?? current.noticeDays;
    const changes: Partial<typeof contracts.$inferInsert> = {
      noticeBy: noticeByOf(endDate, noticeDays),
    };
    if (input.supplierId !== undefined) changes.supplierId = input.supplierId;
    if (input.title !== undefined) changes.title = input.title;
    if (input.annualValue !== undefined) changes.annualValueCents = toCents(input.annualValue);
    if (input.startDate !== undefined) changes.startDate = input.startDate;
    if (input.endDate !== undefined) changes.endDate = input.endDate;
    if (input.noticeDays !== undefined) changes.noticeDays = input.noticeDays;
    if (input.renewalMonths !== undefined) changes.renewalMonths = input.renewalMonths;
    if (input.owner !== undefined) changes.owner = input.owner;
    if (input.document !== undefined) changes.document = input.document;
    if (input.notes !== undefined) changes.notes = input.notes;
    await db.update(contracts).set(changes).where(eq(contracts.id, req.params.id));
    res.json(await load(req.params.id));
  });

  router.delete("/:id", async (req, res) => {
    const current = await load(req.params.id);
    if (current.status !== "draft") throw conflict(`Only a draft can be deleted; this contract is ${current.status}`);
    await db.delete(contracts).where(eq(contracts.id, req.params.id));
    res.status(204).end();
  });

  async function setFields(id: string, changes: Partial<typeof contracts.$inferInsert>) {
    await db.update(contracts).set(changes).where(eq(contracts.id, id));
  }

  router.post("/:id/activate", async (req, res) => {
    const c = await load(req.params.id);
    if (c.status !== "draft") throw conflict(`Only a draft can be activated; this contract is ${c.status}`);
    if (!c.document) throw conflict("Attach the signed PDF before activating the contract");
    await setFields(c.id, { status: "active" });
    res.json(await load(c.id));
  });

  router.post("/:id/renew", async (req, res) => {
    const c = await load(req.params.id);
    if (c.status !== "active") throw conflict(`Only an active contract can be renewed; this contract is ${c.status}`);
    const endDate = addMonths(c.endDate, c.renewalMonths);
    await setFields(c.id, { endDate, noticeBy: noticeByOf(endDate, c.noticeDays) });
    res.json(await load(c.id));
  });

  router.post("/:id/terminate", async (req, res) => {
    const c = await load(req.params.id);
    if (c.status !== "active") throw conflict(`Only an active contract can be terminated; this contract is ${c.status}`);
    if (today() > c.noticeBy) {
      throw conflict(`The last day to give notice was ${c.noticeBy}; the contract renews`);
    }
    await setFields(c.id, { status: "terminated" });
    res.json(await load(c.id));
  });

  router.post("/:id/expire", async (req, res) => {
    const c = await load(req.params.id);
    if (c.status !== "active") throw conflict(`Only an active contract can be marked expired; this contract is ${c.status}`);
    if (c.endDate >= today()) throw conflict(`The contract runs until ${c.endDate} and has not ended yet`);
    await setFields(c.id, { status: "expired" });
    res.json(await load(c.id));
  });

  return router;
}
