import { test } from 'node:test';
import assert from 'node:assert/strict';
import { costCentreInput } from '../src/shared/cost-centre.ts';
import { expenseInput, isReceiptType } from '../src/shared/expense.ts';
import { addDays, todayIsoDay } from '../src/shared/dates.ts';
import { hasAtMostTwoDecimals } from '../src/shared/money.ts';

const validExpense = {
  costCentreId: 'c1',
  description: 'Train to client',
  category: 'travel',
  amount: 12.5,
  spentOn: '2026-11-20',
};

test('money has at most two decimals', () => {
  assert.equal(hasAtMostTwoDecimals(12.5), true);
  assert.equal(hasAtMostTwoDecimals(12.34), true);
  assert.equal(hasAtMostTwoDecimals(12.345), false);
});

test('cost centre codes look like CC-104', () => {
  const base = { name: 'Platform', budget: 1000 };
  assert.equal(costCentreInput.safeParse({ ...base, code: 'CC-104' }).success, true);
  assert.equal(costCentreInput.safeParse({ ...base, code: 'cc-104' }).success, false);
  assert.equal(costCentreInput.safeParse({ ...base, code: 'CC-1044' }).success, false);
  assert.equal(costCentreInput.safeParse({ ...base, code: 'CC-104', budget: 1000001 }).success, false);
});

test('expense amounts are more than zero, at most 5000, in whole cents', () => {
  assert.equal(expenseInput.safeParse(validExpense).success, true);
  assert.equal(expenseInput.safeParse({ ...validExpense, amount: 0 }).success, false);
  assert.equal(expenseInput.safeParse({ ...validExpense, amount: 5000.01 }).success, false);
  assert.equal(expenseInput.safeParse({ ...validExpense, amount: 12.345 }).success, false);
});

test('an expense cannot be spent in the future and its description has a length', () => {
  assert.equal(expenseInput.safeParse({ ...validExpense, spentOn: addDays(todayIsoDay(), 1) }).success, false);
  assert.equal(expenseInput.safeParse({ ...validExpense, spentOn: todayIsoDay() }).success, true);
  assert.equal(expenseInput.safeParse({ ...validExpense, description: 'ab' }).success, false);
  assert.equal(expenseInput.safeParse({ ...validExpense, description: 'x'.repeat(121) }).success, false);
});

test('a receipt is an image or a PDF', () => {
  assert.equal(isReceiptType('image/jpeg'), true);
  assert.equal(isReceiptType('application/pdf'), true);
  assert.equal(isReceiptType('image/svg+xml'), false);
  assert.equal(isReceiptType('text/plain'), false);
});
