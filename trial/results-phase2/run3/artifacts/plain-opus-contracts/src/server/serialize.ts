import type { ContractRow, SupplierRow } from "../db/schema.ts";
import type { Contract, ContractStatus } from "../shared/contracts.ts";
import type { Supplier } from "../shared/suppliers.ts";

export function toContract(row: ContractRow, supplierName: string): Contract {
  return {
    id: row.id,
    supplierId: row.supplierId,
    supplierName,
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

export function toSupplier(row: SupplierRow, stats?: { contractCount: number; activeCents: number }): Supplier {
  return {
    id: row.id,
    name: row.name,
    website: row.website,
    phone: row.phone,
    contractCount: stats?.contractCount ?? 0,
    activeValue: (stats?.activeCents ?? 0) / 100,
  };
}
