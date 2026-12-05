import type { ExpenseCategory, ExpenseStatus } from './expense.ts';

// The JSON shapes the API answers with. Shared by the server and the UI.

export interface CostCentre {
  id: string;
  code: string;
  name: string;
  budget: number;
  approvedTotal: number;
}

export interface Expense {
  id: string;
  costCentreId: string;
  description: string;
  category: ExpenseCategory;
  amount: number;
  spentOn: string;
  notes: string | null;
  receipt: string | null;
  status: ExpenseStatus;
  claimantId: string;
  approvedBy: string | null;
}

export interface FileInfo {
  id: string;
  name: string;
  size: number;
  contentType: string;
}

export interface Page<T> {
  items: T[];
  total: number;
}
