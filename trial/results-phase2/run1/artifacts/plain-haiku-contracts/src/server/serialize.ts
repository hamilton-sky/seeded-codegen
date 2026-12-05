import { count, eq, sql } from "drizzle-orm";
import type { Db } from "../db/client.ts";
import { contracts, suppliers } from "../db/schema.ts";
import { HttpError } from "./errors.ts";

export type ContractRow = typeof contracts.$inferSelect;
export type SupplierRow = typeof suppliers.$inferSelect;

export function contractOut(row: ContractRow) {
  return {
    id: row.id,
    supplierId: row.supplierId,
    title: row.title,
    annualValue: row.annualCents / 100,
    startDate: row.startDate,
    endDate: row.endDate,
    noticeDays: row.noticeDays,
    renewalMonths: row.renewalMonths,
    owner: row.owner,
    document: row.documentId,
    notes: row.notes,
    reference: row.reference,
    noticeBy: row.noticeBy,
    status: row.status,
  };
}

export async function findContract(db: Db, id: string): Promise<ContractRow> {
  const [row] = await db.select().from(contracts).where(eq(contracts.id, id)).limit(1);
  if (!row) throw new HttpError(404, "Contract not found");
  return row;
}

export async function findSupplier(db: Db, id: string): Promise<SupplierRow> {
  const [row] = await db.select().from(suppliers).where(eq(suppliers.id, id)).limit(1);
  if (!row) throw new HttpError(404, "Supplier not found");
  return row;
}

// Contract count and active value (in cents) for every supplier that has contracts.
export async function supplierStats(db: Db): Promise<Map<string, { count: number; activeCents: number }>> {
  const rows = await db
    .select({
      supplierId: contracts.supplierId,
      n: count(),
      active: sql<number>`coalesce(sum(case when ${contracts.status} = 'active' then ${contracts.annualCents} else 0 end), 0)`,
    })
    .from(contracts)
    .groupBy(contracts.supplierId);
  return new Map(rows.map((r) => [r.supplierId, { count: Number(r.n), activeCents: Number(r.active) }]));
}

export function supplierOut(row: SupplierRow, stats: { count: number; activeCents: number } | undefined) {
  return {
    id: row.id,
    name: row.name,
    website: row.website,
    phone: row.phone,
    contractCount: stats?.count ?? 0,
    activeValue: (stats?.activeCents ?? 0) / 100,
  };
}
