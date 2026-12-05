import type { ExpenseMove, ExpenseStatus } from '../../shared/expense.ts';

export const MOVE_LABEL: Record<ExpenseMove, string> = {
  submit: 'Submit',
  approve: 'Approve',
  reject: 'Reject',
  reopen: 'Reopen',
  pay: 'Pay',
};

/** The moves a card in each status may make. */
export const MOVES_FROM: Record<ExpenseStatus, ExpenseMove[]> = {
  draft: ['submit'],
  submitted: ['approve', 'reject'],
  approved: ['pay'],
  rejected: ['reopen'],
  paid: [],
};

/** A typed number: '' is no value, text that is not a plain decimal is NaN (and reported by the schema). */
export function numberFromText(text: string): number | undefined {
  const trimmed = text.trim();
  if (trimmed === '') return undefined;
  if (!/^-?\d+(\.\d+)?$/.test(trimmed)) return Number.NaN;
  return Number(trimmed);
}

/** Shown wherever a number is shown: the number as it is written. */
export function showNumber(value: number): string {
  return String(value);
}
