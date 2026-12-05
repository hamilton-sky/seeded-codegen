import { randomUUID } from "node:crypto";
import { Router } from "express";
import { and, asc, count, eq, gte, ilike, lte, or, sql, type SQL } from "drizzle-orm";
import type { Db } from "../db/client.ts";
import { contracts, files, referenceCounters, suppliers, type ContractRow } from "../db/schema.ts";
import {
  END_AFTER_START,
  contractCreateSchema,
  contractQuerySchema,
  contractUpdateSchema,
  type ContractMove,
} from "../shared/contracts.ts";
import { addMonths, noticeByOf, today } from "../shared/dates.ts";
import { badRequest, conflict, notFound, parseBody, parseWith } from "./errors.ts";
import { isPdf } from "./files.ts";
import { toContract } from "./serialize.ts";

const contractWithSupplier = {
  contract: contracts,
  supplierName: suppliers.name,
};

async function findContract(db: Db, id: string) {
  const [row] = await db
    .select(contractWithSupplier)
    .from(contracts)
    .innerJoin(suppliers, eq(suppliers.id, contracts.supplierId))
    .where(eq(contracts.id, id));
  if (!row) throw notFound(`Contract ${id} not found`);
  return row;
}

async function assertSupplier(db: Db, supplierId: string) {
  const [row] = await db.select({ id: suppliers.id }).from(suppliers).where(eq(suppliers.id, supplierId));
  if (!row) throw badRequest("Unknown supplier", { supplierId: `No supplier with id ${supplierId}` });
}

async function assertDocument(db: Db, documentId: string) {
  const [row] = await db.select().from(files).where(eq(files.id, documentId));
  if (!row) throw badRequest("Unknown document", { document: `No upload with id ${documentId}` });
  if (!isPdf(row)) throw badRequest("The signed contract must be a PDF", { document: "The signed contract must be a PDF" });
}

async function nextReference(db: Db): Promise<string> {
  const year = new Date().getFullYear();
  const [row] = await db
    .insert(referenceCounters)
    .values({ year, last: 1 })
    .onConflictDoUpdate({ target: referenceCounters.year, set: { last: sql`${referenceCounters.last} + 1` } })
    .returning();
  return `CT-${year}-${String(row!.last).padStart(4, "0")}`;
}

function escapeLike(word: string): string {
  return word.replace(/[\\%_]/g, (c) => `\\${c}`);
}

function isFinal(row: ContractRow): boolean {
  return row.status === "terminated" || row.status === "expired";
}

export function contractsRouter(db: Db): Router {
  const router = Router();

  router.get("/", async (req, res) => {
    const query = parseWith(contractQuerySchema, req.query);
    const conditions: (SQL | undefined)[] = [];
    const words = (query.q ?? "").trim().split(/\s+/).filter(Boolean);
    for (const word of words) {
      const pattern = `%${escapeLike(word)}%`;
      conditions.push(or(ilike(contracts.title, pattern), ilike(sql`coalesce(${contracts.notes}, '')`, pattern)));
    }
    if (query.supplierId) conditions.push(eq(contracts.supplierId, query.supplierId));
    if (query.status) conditions.push(eq(contracts.status, query.status));
    if (query["endDate.gte"]) conditions.push(gte(contracts.endDate, query["endDate.gte"]));
    if (query["endDate.lte"]) conditions.push(lte(contracts.endDate, query["endDate.lte"]));
    if (query["noticeBy.gte"]) conditions.push(gte(contracts.noticeBy, query["noticeBy.gte"]));
    if (query["noticeBy.lte"]) conditions.push(lte(contracts.noticeBy, query["noticeBy.lte"]));
    if (query["annualValue.gte"] !== undefined)
      conditions.push(gte(contracts.annualValueCents, Math.ceil(query["annualValue.gte"] * 100 - 1e-6)));
    if (query["annualValue.lte"] !== undefined)
      conditions.push(lte(contracts.annualValueCents, Math.floor(query["annualValue.lte"] * 100 + 1e-6)));
    const where = and(...conditions);

    const [{ total }] = (await db.select({ total: count() }).from(contracts).where(where)) as [{ total: number }];
    const rows = await db
      .select(contractWithSupplier)
      .from(contracts)
      .innerJoin(suppliers, eq(suppliers.id, contracts.supplierId))
      .where(where)
      .orderBy(asc(contracts.endDate), asc(contracts.reference))
      .limit(query.limit)
      .offset(query.offset);
    res.json({ items: rows.map((r) => toContract(r.contract, r.supplierName)), total: Number(total) });
  });

  router.post("/", async (req, res) => {
    const input = parseBody(contractCreateSchema, req);
    await assertSupplier(db, input.supplierId);
    if (input.document) await assertDocument(db, input.document);
    const reference = await nextReference(db);
    const [row] = await db
      .insert(contracts)
      .values({
        id: randomUUID(),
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
        reference,
        noticeBy: noticeByOf(input.endDate, input.noticeDays),
        status: "draft",
      })
      .returning();
    const found = await findContract(db, row!.id);
    res.status(201).json(toContract(found.contract, found.supplierName));
  });

  router.get("/:id", async (req, res) => {
    const found = await findContract(db, req.params.id);
    res.json(toContract(found.contract, found.supplierName));
  });

  router.patch("/:id", async (req, res) => {
    const { contract: existing } = await findContract(db, req.params.id);
    const input = parseBody(contractUpdateSchema, req);
    if (isFinal(existing)) throw conflict(`A ${existing.status} contract can't be changed`);
    const startDate = input.startDate ?? existing.startDate;
    const endDate = input.endDate ?? existing.endDate;
    if (endDate <= startDate) {
      throw badRequest(END_AFTER_START, { [input.endDate !== undefined ? "endDate" : "startDate"]: END_AFTER_START });
    }
    if (input.supplierId !== undefined) await assertSupplier(db, input.supplierId);
    if (input.document) await assertDocument(db, input.document);
    if (input.document === null && existing.status === "active") {
      throw conflict("An active contract must keep its signed PDF");
    }
    const noticeDays = input.noticeDays ?? existing.noticeDays;
    const changes: Partial<typeof contracts.$inferInsert> = {
      startDate,
      endDate,
      noticeDays,
      noticeBy: noticeByOf(endDate, noticeDays),
    };
    if (input.supplierId !== undefined) changes.supplierId = input.supplierId;
    if (input.title !== undefined) changes.title = input.title;
    if (input.annualValue !== undefined) changes.annualValueCents = Math.round(input.annualValue * 100);
    if (input.renewalMonths !== undefined) changes.renewalMonths = input.renewalMonths;
    if (input.owner !== undefined) changes.owner = input.owner;
    if (input.document !== undefined) changes.document = input.document;
    if (input.notes !== undefined) changes.notes = input.notes;
    await db.update(contracts).set(changes).where(eq(contracts.id, existing.id));
    const found = await findContract(db, existing.id);
    res.json(toContract(found.contract, found.supplierName));
  });

  router.delete("/:id", async (req, res) => {
    const { contract: existing } = await findContract(db, req.params.id);
    if (existing.status !== "draft") throw conflict(`Only a draft can be deleted; this contract is ${existing.status}`);
    await db.delete(contracts).where(eq(contracts.id, existing.id));
    res.status(204).end();
  });

  const moves: Record<ContractMove, (row: ContractRow) => Partial<typeof contracts.$inferInsert>> = {
    activate(row) {
      if (row.status !== "draft") throw conflict(`Only a draft can be activated; this contract is ${row.status}`);
      if (!row.document) throw conflict("Attach the signed PDF before activating the contract");
      return { status: "active" };
    },
    renew(row) {
      if (row.status !== "active") throw conflict(`Only an active contract can be renewed; this contract is ${row.status}`);
      const endDate = addMonths(row.endDate, row.renewalMonths);
      return { endDate, noticeBy: noticeByOf(endDate, row.noticeDays) };
    },
    terminate(row) {
      if (row.status !== "active") throw conflict(`Only an active contract can be terminated; this contract is ${row.status}`);
      if (today() > row.noticeBy) {
        throw conflict(`The last day to give notice was ${row.noticeBy}; the contract renews and can no longer be terminated`);
      }
      return { status: "terminated" };
    },
    expire(row) {
      if (row.status !== "active") throw conflict(`Only an active contract can be marked expired; this contract is ${row.status}`);
      if (row.endDate >= today()) throw conflict(`The contract runs until ${row.endDate} and has not ended yet`);
      return { status: "expired" };
    },
  };

  for (const move of Object.keys(moves) as ContractMove[]) {
    router.post(`/:id/${move}`, async (req, res) => {
      const { contract: existing } = await findContract(db, req.params.id);
      const changes = moves[move](existing);
      await db.update(contracts).set(changes).where(eq(contracts.id, existing.id));
      const found = await findContract(db, existing.id);
      res.json(toContract(found.contract, found.supplierName));
    });
  }

  return router;
}
