import { useState } from "react";
import type { ChangeEvent, FormEvent } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { create } from "zustand";
import { expenseCategories, expenseCreateSchema, RECEIPT_REQUIRED_ABOVE } from "../../shared/expenses.ts";
import type { Expense } from "../../shared/expenses.ts";
import { contentTypeOf, isReceiptType } from "../../shared/files.ts";
import { Alert, Button, Card, Field, Input, Loading, NativeSelect, Page, PageHeader, Textarea } from "../components/ui.tsx";
import { api, uploadFile } from "../lib/api.ts";
import { invalidateExpenses, keys, useCostCentres, useExpense, useFileInfo } from "../lib/queries.ts";
import { navigate } from "../lib/router.tsx";
import { fieldErrors, numberFromText } from "../lib/utils.ts";

export interface ExpenseValues {
  costCentreId: string;
  description: string;
  category: string;
  amount: string;
  spentOn: string;
  notes: string;
  receipt: string | null;
  receiptName: string | null;
}

const blank: ExpenseValues = {
  costCentreId: "",
  description: "",
  category: "",
  amount: "",
  spentOn: "",
  notes: "",
  receipt: null,
  receiptName: null,
};

/** The new-expense form left half done survives leaving the page. */
const useNewExpenseDraft = create<{
  values: ExpenseValues;
  patch: (p: Partial<ExpenseValues>) => void;
  reset: () => void;
}>((set) => ({
  values: blank,
  patch: (p) => set((s) => ({ values: { ...s.values, ...p } })),
  reset: () => set({ values: blank }),
}));

function ExpenseForm({
  values,
  onChange,
  expense,
  onSaved,
}: {
  values: ExpenseValues;
  onChange: (p: Partial<ExpenseValues>) => void;
  expense?: Expense;
  onSaved?: () => void;
}) {
  const qc = useQueryClient();
  const centres = useCostCentres();
  const fileInfo = useFileInfo(values.receipt && !values.receiptName ? values.receipt : null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);

  const save = useMutation({
    mutationFn: (body: unknown) =>
      expense
        ? api<Expense>(`/expenses/${encodeURIComponent(expense.id)}`, { method: "PATCH", body })
        : api<Expense>("/expenses", { method: "POST", body }),
    onSuccess: (saved) => {
      qc.setQueryData(keys.expense(saved.id), saved);
      invalidateExpenses(qc);
      onSaved?.();
      navigate(`/ui/expenses/${saved.id}`);
    },
    onError: (e) => setFormError(e.message),
  });

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    setFormError(null);
    const input = {
      costCentreId: values.costCentreId,
      description: values.description,
      category: values.category === "" ? undefined : values.category,
      amount: numberFromText(values.amount),
      spentOn: values.spentOn.trim(),
      notes: values.notes === "" ? null : values.notes,
      receipt: values.receipt,
    };
    const parsed = expenseCreateSchema.safeParse(input);
    if (!parsed.success) {
      setErrors(fieldErrors(parsed.error.issues));
      return;
    }
    setErrors({});
    save.mutate(parsed.data);
  }

  async function onFile(e: ChangeEvent<HTMLInputElement>) {
    const input = e.target;
    const file = input.files?.[0];
    if (!file) return;
    if (!isReceiptType(contentTypeOf(file.type, file.name))) {
      setErrors((x) => ({ ...x, receipt: "A receipt must be a photo (an image) or a PDF" }));
      input.value = "";
      return;
    }
    setUploading(true);
    try {
      const up = await uploadFile(file);
      onChange({ receipt: up.id, receiptName: up.name });
      setErrors((x) => {
        const { receipt: _drop, ...rest } = x;
        return rest;
      });
    } catch (err) {
      setErrors((x) => ({ ...x, receipt: (err as Error).message }));
    } finally {
      setUploading(false);
      input.value = "";
    }
  }

  const a11y = (name: string) => {
    const id = `expenses-field-${name}`;
    return {
      id,
      "data-testid": id,
      "aria-invalid": errors[name] ? true : undefined,
      "aria-describedby": errors[name] ? `${id}-error` : undefined,
    };
  };

  const receiptName = values.receiptName ?? fileInfo.data?.name ?? values.receipt;

  return (
    <Card className="max-w-2xl p-6">
      <form noValidate onSubmit={onSubmit} className="grid gap-5">
        {formError ? <Alert data-testid="expenses-form-error">{formError}</Alert> : null}
        <Field id="expenses-field-costCentreId" label="Cost centre" error={errors.costCentreId}>
          <NativeSelect {...a11y("costCentreId")} value={values.costCentreId} onChange={(e) => onChange({ costCentreId: e.target.value })}>
            <option value=""></option>
            {values.costCentreId && centres.data && !centres.data.some((c) => c.id === values.costCentreId) ? (
              <option value={values.costCentreId}>{values.costCentreId}</option>
            ) : null}
            {centres.data?.map((c) => (
              <option key={c.id} value={c.id}>
                {c.code}
              </option>
            ))}
          </NativeSelect>
        </Field>
        <Field id="expenses-field-description" label="Description" error={errors.description} hint="What it was for, 3 to 120 characters">
          <Textarea {...a11y("description")} rows={2} value={values.description} onChange={(e) => onChange({ description: e.target.value })} />
        </Field>
        <div className="grid gap-5 sm:grid-cols-3">
          <Field id="expenses-field-category" label="Category" error={errors.category}>
            <NativeSelect {...a11y("category")} value={values.category} onChange={(e) => onChange({ category: e.target.value })}>
              <option value=""></option>
              {expenseCategories.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </NativeSelect>
          </Field>
          <Field id="expenses-field-amount" label="Amount" error={errors.amount} hint="Euros, up to 5000">
            <Input {...a11y("amount")} type="text" inputMode="decimal" value={values.amount} onChange={(e) => onChange({ amount: e.target.value })} />
          </Field>
          <Field id="expenses-field-spentOn" label="Spent on" error={errors.spentOn} hint="YYYY-MM-DD">
            <Input {...a11y("spentOn")} type="text" placeholder="YYYY-MM-DD" value={values.spentOn} onChange={(e) => onChange({ spentOn: e.target.value })} />
          </Field>
        </div>
        <Field id="expenses-field-notes" label="Notes" error={errors.notes}>
          <Textarea {...a11y("notes")} rows={4} value={values.notes} onChange={(e) => onChange({ notes: e.target.value })} />
        </Field>
        <Field
          id="expenses-field-receipt"
          label="Receipt"
          error={errors.receipt}
          hint={`A photo or a PDF. Needed to send in anything over ${RECEIPT_REQUIRED_ABOVE} euros.`}
        >
          <Input {...a11y("receipt")} type="file" accept="image/*,application/pdf" onChange={(e) => void onFile(e)} />
          {uploading ? (
            <p aria-busy="true" className="text-sm text-muted-foreground">
              Uploading…
            </p>
          ) : null}
          {values.receipt ? (
            <div className="flex items-center gap-3 text-sm">
              <a
                data-testid="expenses-field-receipt-current"
                href={`/files/${values.receipt}`}
                target="_blank"
                rel="noreferrer"
                className="text-primary underline-offset-4 hover:underline"
              >
                {receiptName}
              </a>
              <Button variant="ghost" size="sm" onClick={() => onChange({ receipt: null, receiptName: null })}>
                Remove
              </Button>
            </div>
          ) : null}
        </Field>
        <div className="flex gap-2">
          <Button type="submit" data-testid="expenses-submit" disabled={save.isPending || uploading}>
            {expense ? "Save" : "Create"}
          </Button>
          <Button variant="ghost" onClick={() => navigate(expense ? `/ui/expenses/${expense.id}` : "/ui/expenses")}>
            Cancel
          </Button>
        </div>
      </form>
    </Card>
  );
}

export function ExpenseNewPage() {
  const { values, patch, reset } = useNewExpenseDraft();
  return (
    <Page>
      <PageHeader title="New expense" description="It starts as a draft; send it in from its page when it is ready." />
      <ExpenseForm values={values} onChange={patch} onSaved={reset} />
    </Page>
  );
}

function EditForm({ expense }: { expense: Expense }) {
  const [values, setValues] = useState<ExpenseValues>({
    costCentreId: expense.costCentreId,
    description: expense.description,
    category: expense.category,
    amount: String(expense.amount),
    spentOn: expense.spentOn,
    notes: expense.notes ?? "",
    receipt: expense.receipt,
    receiptName: null,
  });
  return <ExpenseForm values={values} onChange={(p) => setValues((v) => ({ ...v, ...p }))} expense={expense} />;
}

export function ExpenseEditPage({ id }: { id: string }) {
  const q = useExpense(id);
  return (
    <Page>
      <PageHeader title="Edit expense" description="Only a draft can be changed, and only by its owner." />
      {q.isPending ? (
        <Loading rows={5} />
      ) : q.isError ? (
        <Alert data-testid="expenses-alert">{q.error.message}</Alert>
      ) : (
        <EditForm expense={q.data} />
      )}
    </Page>
  );
}
