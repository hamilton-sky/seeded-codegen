import { useState } from "react";
import type { FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { costCentreInput } from "../../shared/cost-centre.ts";
import { api, errorText } from "../lib/api.ts";
import type { CostCentre, CostCentreInput } from "../lib/api.ts";
import { Link, navigate } from "../lib/router.tsx";
import { fieldErrors, toNumber } from "../lib/form.ts";
import {
  Alert,
  Button,
  ConfirmDialog,
  DataTable,
  Empty,
  Field,
  Input,
  Loading,
  PageSection,
  bodyCell,
  headCell,
} from "../components/ui.tsx";
import { ExpenseTable } from "./expenses.tsx";

export function CostCentreList() {
  const query = useQuery({ queryKey: ["cost-centres"], queryFn: api.costCentres.list });

  return (
    <PageSection
      title="Cost centres"
      actions={
        <Button data-testid="cost-centres-new" onClick={() => navigate("/ui/cost-centres/new")}>
          New
        </Button>
      }
    >
      {query.isPending ? (
        <Loading />
      ) : query.isError ? (
        <Alert testId="cost-centres-alert">{errorText(query.error)}</Alert>
      ) : query.data.length === 0 ? (
        <Empty testId="cost-centres-empty">No cost centres yet.</Empty>
      ) : (
        <DataTable testId="cost-centres-table">
          <thead>
            <tr className="border-b">
              <th className={headCell}>Code</th>
              <th className={headCell}>Name</th>
              <th className={headCell}>Budget</th>
              <th className={headCell}>Approved total</th>
            </tr>
          </thead>
          <tbody>
            {query.data.map((centre) => (
              <tr key={centre.id} data-testid={`cost-centres-row-${centre.id}`} className="border-b last:border-0">
                <td className={bodyCell}>
                  <Link to={`/ui/cost-centres/${centre.id}`} className="font-medium underline-offset-4 hover:underline">
                    {centre.code}
                  </Link>
                </td>
                <td className={bodyCell}>{centre.name}</td>
                <td className={bodyCell}>{centre.budget}</td>
                <td className={bodyCell}>{centre.approvedTotal}</td>
              </tr>
            ))}
          </tbody>
        </DataTable>
      )}
    </PageSection>
  );
}

export function CostCentreForm({ id }: { id?: string }) {
  const existing = useQuery({
    queryKey: ["cost-centres", id],
    queryFn: () => api.costCentres.get(id ?? ""),
    enabled: Boolean(id),
  });

  if (id && existing.isPending) return <Loading />;
  if (id && existing.isError) return <Alert testId="cost-centres-alert">{errorText(existing.error)}</Alert>;
  return <CostCentreFormBody key={existing.data?.id ?? "new"} id={id} initial={existing.data ?? null} />;
}

type CentreField = "code" | "name" | "budget";

function CostCentreFormBody({ id, initial }: { id?: string; initial: CostCentre | null }) {
  const queryClient = useQueryClient();
  const [values, setValues] = useState({
    code: initial?.code ?? "",
    name: initial?.name ?? "",
    budget: initial ? String(initial.budget) : "",
  });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);

  const save = useMutation({
    mutationFn: (input: CostCentreInput) =>
      id ? api.costCentres.update(id, input) : api.costCentres.create(input),
    onSuccess: (row) => {
      void queryClient.invalidateQueries({ queryKey: ["cost-centres"] });
      navigate(`/ui/cost-centres/${row.id}`);
    },
    onError: (error) => setFormError(errorText(error)),
  });

  function setField(field: CentreField, value: string) {
    setValues((current) => ({ ...current, [field]: value }));
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setFormError(null);
    const parsed = costCentreInput.safeParse({
      code: values.code,
      name: values.name,
      budget: toNumber(values.budget),
    });
    if (!parsed.success) {
      setErrors(fieldErrors(parsed.error.issues));
      return;
    }
    setErrors({});
    save.mutate(parsed.data);
  }

  const invalid = (field: CentreField) => (errors[field] ? "true" : undefined);

  return (
    <PageSection title={id ? "Edit cost centre" : "New cost centre"}>
      <form noValidate onSubmit={submit} className="grid max-w-xl gap-4">
        {formError ? <Alert testId="cost-centres-form-error">{formError}</Alert> : null}
        <Field id="cost-centres-field-code" label="Code" error={errors.code}>
          <Input
            id="cost-centres-field-code"
            data-testid="cost-centres-field-code"
            value={values.code}
            aria-invalid={invalid("code")}
            onChange={(e) => setField("code", e.target.value)}
          />
        </Field>
        <Field id="cost-centres-field-name" label="Name" error={errors.name}>
          <Input
            id="cost-centres-field-name"
            data-testid="cost-centres-field-name"
            value={values.name}
            aria-invalid={invalid("name")}
            onChange={(e) => setField("name", e.target.value)}
          />
        </Field>
        <Field id="cost-centres-field-budget" label="Budget" error={errors.budget}>
          <Input
            id="cost-centres-field-budget"
            data-testid="cost-centres-field-budget"
            value={values.budget}
            aria-invalid={invalid("budget")}
            onChange={(e) => setField("budget", e.target.value)}
          />
        </Field>
        <div className="flex gap-2">
          <Button type="submit" data-testid="cost-centres-submit" disabled={save.isPending}>
            {id ? "Save" : "Create"}
          </Button>
          <Button variant="outline" onClick={() => navigate(id ? `/ui/cost-centres/${id}` : "/ui/cost-centres")}>
            Cancel
          </Button>
        </div>
      </form>
    </PageSection>
  );
}

export function CostCentreDetail({ id }: { id: string }) {
  const queryClient = useQueryClient();
  const detail = useQuery({ queryKey: ["cost-centres", id], queryFn: () => api.costCentres.get(id) });
  const children = useQuery({
    queryKey: ["cost-centres", id, "expenses"],
    queryFn: () => api.costCentres.expenses(id),
  });
  const [confirmOpen, setConfirmOpen] = useState(false);

  const remove = useMutation({
    mutationFn: () => api.costCentres.remove(id),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["cost-centres"] });
      navigate("/ui/cost-centres");
    },
  });

  if (detail.isPending) {
    return (
      <PageSection title="Cost centre">
        <Loading />
      </PageSection>
    );
  }
  if (detail.isError) {
    return (
      <PageSection title="Cost centre">
        <Alert testId="cost-centres-alert">{errorText(detail.error)}</Alert>
      </PageSection>
    );
  }

  const centre = detail.data;
  return (
    <PageSection title={centre.code}>
      <div className="grid gap-6">
        {remove.isError ? <Alert testId="cost-centres-alert">{errorText(remove.error)}</Alert> : null}
        <dl data-testid="cost-centres-detail" className="grid max-w-xl grid-cols-[max-content_1fr] gap-x-6 gap-y-2 text-sm">
          <dt className="text-muted-foreground">Id</dt>
          <dd>{centre.id}</dd>
          <dt className="text-muted-foreground">Code</dt>
          <dd>{centre.code}</dd>
          <dt className="text-muted-foreground">Name</dt>
          <dd>{centre.name}</dd>
          <dt className="text-muted-foreground">Budget</dt>
          <dd>{centre.budget}</dd>
          <dt className="text-muted-foreground">Approved total</dt>
          <dd>{centre.approvedTotal}</dd>
        </dl>
        <div className="flex gap-2">
          <Button variant="outline" data-testid="cost-centres-edit" onClick={() => navigate(`/ui/cost-centres/${id}/edit`)}>
            Edit
          </Button>
          <Button variant="destructive" data-testid="cost-centres-delete" onClick={() => setConfirmOpen(true)}>
            Delete
          </Button>
        </div>
        <ConfirmDialog
          open={confirmOpen}
          title="Delete this cost centre?"
          body="A cost centre that has expenses cannot be removed."
          confirmLabel="Delete"
          confirmTestId="cost-centres-confirm-delete"
          onConfirm={() => {
            setConfirmOpen(false);
            remove.mutate();
          }}
          onCancel={() => setConfirmOpen(false)}
        />
        <section className="grid gap-3">
          <h2 className="text-lg font-semibold">Expenses</h2>
          {children.isPending ? (
            <Loading />
          ) : children.isError ? (
            <Alert testId="expenses-alert">{errorText(children.error)}</Alert>
          ) : (
            <ExpenseTable items={children.data.items} codeById={new Map([[centre.id, centre.code]])} showCentre={false} />
          )}
        </section>
      </div>
    </PageSection>
  );
}
