import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { expenseMoves, movesFrom } from "../../shared/expenses.ts";
import type { Expense, ExpenseMove } from "../../shared/expenses.ts";
import { Alert, Button, ConfirmDialog, DetailList, Loading, Page, PageHeader, StatusBadge } from "../components/ui.tsx";
import { api } from "../lib/api.ts";
import { invalidateExpenses, keys, useCostCentres, useExpense, useFileInfo } from "../lib/queries.ts";
import { Link, navigate } from "../lib/router.tsx";
import { show } from "../lib/utils.ts";

const moveLabels: Record<ExpenseMove, string> = {
  submit: "Submit",
  approve: "Approve",
  reject: "Reject",
  reopen: "Reopen",
  pay: "Pay",
};

const moveHints: Record<ExpenseMove, string> = {
  submit: "Send in a draft (a receipt is needed over 25 euros)",
  approve: "A manager approves someone else's expense",
  reject: "A manager sends it back to its owner",
  reopen: "The owner turns a rejected expense back into a draft",
  pay: "Finance pays an approved expense",
};

function Detail({ expense }: { expense: Expense }) {
  const qc = useQueryClient();
  const centres = useCostCentres();
  const file = useFileInfo(expense.receipt);
  const [error, setError] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [running, setRunning] = useState<ExpenseMove | null>(null);

  const act = useMutation({
    mutationFn: (move: ExpenseMove) => api<Expense>(`/expenses/${encodeURIComponent(expense.id)}/${move}`, { method: "POST" }),
    onMutate: (move) => {
      setError(null);
      setRunning(move);
    },
    onSuccess: (saved) => {
      qc.setQueryData(keys.expense(saved.id), saved);
      invalidateExpenses(qc);
    },
    onError: (e) => setError(e.message),
    onSettled: () => setRunning(null),
  });

  const remove = useMutation({
    mutationFn: () => api<void>(`/expenses/${encodeURIComponent(expense.id)}`, { method: "DELETE" }),
    onSuccess: () => {
      qc.removeQueries({ queryKey: keys.expense(expense.id) });
      invalidateExpenses(qc);
      navigate("/ui/expenses");
    },
    onError: (e) => {
      setConfirming(false);
      setError(e.message);
    },
  });

  const centre = centres.data?.find((c) => c.id === expense.costCentreId);
  const available = movesFrom[expense.status];

  return (
    <>
      <PageHeader title={expense.description} description={<StatusBadge status={expense.status} />}>
        <Button variant="outline" data-testid="expenses-edit" onClick={() => navigate(`/ui/expenses/${expense.id}/edit`)}>
          Edit
        </Button>
        <Button variant="destructive" data-testid="expenses-delete" onClick={() => setConfirming(true)}>
          Delete
        </Button>
      </PageHeader>
      {error ? (
        <Alert data-testid="expenses-alert" className="mb-4">
          {error}
        </Alert>
      ) : null}
      <div className="mb-6 flex flex-wrap gap-2" role="group" aria-label="Moves">
        {expenseMoves.map((m) => (
          <Button
            key={m}
            data-testid={`expenses-action-${m}`}
            variant={available.includes(m) ? "default" : "outline"}
            title={moveHints[m]}
            disabled={running !== null}
            onClick={() => act.mutate(m)}
          >
            {moveLabels[m]}
          </Button>
        ))}
      </div>
      <DetailList
        testId="expenses-detail"
        items={[
          { label: "Id", value: expense.id },
          {
            label: "Cost centre",
            value: centre ? (
              <Link href={`/ui/cost-centres/${centre.id}`} className="hover:underline">
                {centre.code}
              </Link>
            ) : (
              ""
            ),
          },
          { label: "Description", value: expense.description },
          { label: "Category", value: expense.category },
          { label: "Amount", value: show(expense.amount) },
          { label: "Spent on", value: expense.spentOn },
          { label: "Notes", value: <span className="whitespace-pre-wrap">{show(expense.notes)}</span> },
          {
            label: "Receipt",
            value: expense.receipt ? (
              <a href={`/files/${expense.receipt}`} target="_blank" rel="noreferrer" className="text-primary hover:underline">
                {file.data?.name ?? expense.receipt}
              </a>
            ) : (
              ""
            ),
          },
          { label: "Status", value: expense.status },
          { label: "Claimant id", value: expense.claimantId },
          { label: "Approved by", value: show(expense.approvedBy) },
        ]}
      />
      <ConfirmDialog
        open={confirming}
        title="Delete this expense?"
        description="Only a draft can be deleted, and only by its owner."
        confirmTestId="expenses-confirm-delete"
        pending={remove.isPending}
        onConfirm={() => remove.mutate()}
        onCancel={() => setConfirming(false)}
      />
    </>
  );
}

export function ExpenseDetailPage({ id }: { id: string }) {
  const q = useExpense(id);
  return (
    <Page>
      {q.isPending ? (
        <Loading rows={6} />
      ) : q.isError ? (
        <Alert data-testid="expenses-alert">{q.error.message}</Alert>
      ) : (
        <Detail expense={q.data} />
      )}
    </Page>
  );
}
