import type { ExpenseCategory, ExpenseStatus } from './expense.ts';

export interface CostCentre {
  id: string;
  code: string;
  name: string;
  /** Euros. */
  budget: number;
  /** Euros: the sum of the approved and paid expenses. */
  approvedTotal: number;
}

export interface Expense {
  id: string;
  costCentreId: string;
  description: string;
  category: ExpenseCategory;
  /** Euros. */
  amount: number;
  /** YYYY-MM-DD */
  spentOn: string;
  notes: string | null;
  /** File id of the receipt. */
  receipt: string | null;
  status: ExpenseStatus;
  claimantId: string;
  approvedBy: string | null;
}

export interface UploadedFile {
  id: string;
  name: string;
  size: number;
  contentType: string;
}
