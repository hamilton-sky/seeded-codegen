import { useState } from "react";
import type { ChangeEvent, FormEvent } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { check } from "../../shared/check.ts";
import { workOrderInput } from "../../shared/work-orders.ts";
import { PRIORITIES } from "../../shared/constants.ts";
import type { FileRecord, WorkOrderRecord } from "../../shared/models.ts";
import { api, errorMessage } from "../lib/api.ts";
import { navigate } from "../lib/router.tsx";
import { invalidateWork, useLocations, useWorkOrder } from "../lib/queries.ts";
import { Alert } from "../components/ui/alert.tsx";
import { Button } from "../components/ui/button.tsx";
import { Field, Input, Select, Textarea } from "../components/ui/form.tsx";
import { Skeleton } from "../components/ui/skeleton.tsx";
import { PageFrame } from "../components/page.tsx";

// /ui/work-orders/new (no id) and /ui/work-orders/:id/edit (with id).
export function WorkOrderFormPage({ id }: { id?: string }) {
  if (!id) return <WorkOrderForm />;
  return <WorkOrderEditPage id={id} />;
}

function WorkOrderEditPage({ id }: { id: string }) {
  const query = useWorkOrder(id);
  if (query.isPending) {
    return (
      <PageFrame title="Edit work order">
        <div aria-busy="true">
          <Skeleton className="h-40" />
        </div>
      </PageFrame>
    );
  }
  if (query.isError) {
    return (
      <PageFrame title="Edit work order">
        <Alert data-testid="work-orders-alert">{errorMessage(query.error)}</Alert>
      </PageFrame>
    );
  }
  return <WorkOrderForm initial={query.data} />;
}

function WorkOrderForm({ initial }: { initial?: WorkOrderRecord }) {
  const queryClient = useQueryClient();
  const locations = useLocations();
  const [locationId, setLocationId] = useState(initial?.locationId ?? "");
  const [title, setTitle] = useState(initial?.title ?? "");
  const [details, setDetails] = useState(initial?.details ?? "");
  const [priority, setPriority] = useState<string>(initial?.priority ?? "normal");
  const [photo, setPhoto] = useState<string | null>(initial?.photo ?? null);
  const [uploading, setUploading] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);

  const save = useMutation({
    mutationFn: (body: unknown) =>
      initial
        ? api.patch<WorkOrderRecord>(`/work-orders/${initial.id}`, body)
        : api.post<WorkOrderRecord>("/work-orders", body),
    onSuccess: async (row) => {
      await invalidateWork(queryClient);
      await queryClient.invalidateQueries({ queryKey: ["work-orders", row.id] });
      navigate(`/ui/work-orders/${row.id}`);
    },
    onError: (err) => setFormError(errorMessage(err)),
  });

  async function onPhoto(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    if (!file) return;
    setUploading(true);
    setFormError(null);
    try {
      const data = new FormData();
      data.append("file", file);
      const uploaded = await api.post<FileRecord>("/files", data);
      setPhoto(uploaded.id);
    } catch (err) {
      setFormError(errorMessage(err));
    } finally {
      setUploading(false);
    }
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    setFormError(null);
    const result = check(workOrderInput, {
      locationId,
      title,
      details: details.trim() === "" ? null : details,
      priority,
      photo,
    });
    if (!result.ok) {
      setErrors(Object.fromEntries(result.issues.map((issue) => [issue.field, issue.message])));
      return;
    }
    setErrors({});
    save.mutate(result.data);
  }

  return (
    <PageFrame title={initial ? `Edit ${initial.number}` : "Report a broken thing"}>
      <form onSubmit={submit} noValidate className="grid max-w-3xl gap-4 rounded-lg border border-border bg-card p-4 sm:grid-cols-2">
        <Field id="work-orders-field-locationId" label="Location" error={errors.locationId}>
          <Select
            id="work-orders-field-locationId"
            data-testid="work-orders-field-locationId"
            value={locationId}
            aria-invalid={errors.locationId ? true : undefined}
            onChange={(e) => setLocationId(e.target.value)}
          >
            <option value="">Choose a location</option>
            {(locations.data ?? []).map((l) => (
              <option key={l.id} value={l.id}>
                {l.name}
              </option>
            ))}
          </Select>
        </Field>
        <Field id="work-orders-field-priority" label="Priority" error={errors.priority}>
          <Select
            id="work-orders-field-priority"
            data-testid="work-orders-field-priority"
            value={priority}
            aria-invalid={errors.priority ? true : undefined}
            onChange={(e) => setPriority(e.target.value)}
          >
            {PRIORITIES.map((p) => (
              <option key={p} value={p}>
                {p}
              </option>
            ))}
          </Select>
        </Field>
        <div className="sm:col-span-2">
          <Field id="work-orders-field-title" label="Title" error={errors.title}>
            <Input
              id="work-orders-field-title"
              data-testid="work-orders-field-title"
              value={title}
              aria-invalid={errors.title ? true : undefined}
              onChange={(e) => setTitle(e.target.value)}
            />
          </Field>
        </div>
        <div className="sm:col-span-2">
          <Field id="work-orders-field-details" label="Details" error={errors.details}>
            <Textarea
              id="work-orders-field-details"
              data-testid="work-orders-field-details"
              value={details}
              aria-invalid={errors.details ? true : undefined}
              onChange={(e) => setDetails(e.target.value)}
            />
          </Field>
        </div>
        <div className="sm:col-span-2 space-y-2">
          <Field id="work-orders-field-photo" label="Photo" error={errors.photo}>
            <Input
              id="work-orders-field-photo"
              data-testid="work-orders-field-photo"
              type="file"
              accept="image/*"
              disabled={uploading}
              onChange={onPhoto}
              className="h-auto py-1.5"
            />
          </Field>
          {photo ? (
            <div className="flex items-center gap-3">
              <img
                data-testid="work-orders-field-photo-current"
                src={`/files/${photo}`}
                alt="Attached photo"
                className="h-24 rounded-md border border-border"
              />
              <Button variant="ghost" size="sm" onClick={() => setPhoto(null)}>
                Remove photo
              </Button>
            </div>
          ) : null}
          {uploading ? <p className="text-xs text-muted-foreground">Uploading photo…</p> : null}
        </div>
        {formError ? (
          <div className="sm:col-span-2">
            <Alert data-testid="work-orders-form-error">{formError}</Alert>
          </div>
        ) : null}
        <div className="flex gap-2 sm:col-span-2">
          <Button type="submit" data-testid="work-orders-submit" disabled={save.isPending || uploading}>
            {initial ? "Save" : "Create"}
          </Button>
          <Button
            variant="ghost"
            onClick={() => navigate(initial ? `/ui/work-orders/${initial.id}` : "/ui/work-orders")}
          >
            Cancel
          </Button>
        </div>
      </form>
    </PageFrame>
  );
}
