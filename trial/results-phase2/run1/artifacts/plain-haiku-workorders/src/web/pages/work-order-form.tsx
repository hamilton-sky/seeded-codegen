import { useEffect, useState, type FormEvent } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { workOrderCreate, workOrderPatch, priorities } from "../../shared/work-orders.ts";
import { api, errorMessage } from "../lib/api.ts";
import { queryClient } from "../lib/query.ts";
import { navigate } from "../lib/router.tsx";
import { Alert, Button, Field, Input, LinkButton, Loading, PageHeader, Select, Textarea } from "../components/ui.tsx";
import type { Location, WorkOrder } from "../lib/work-orders.ts";
import { useWorkOrderFormStore } from "../stores/work-order-form.ts";

const FIELD_NAMES = ["locationId", "title", "details", "priority", "photo"] as const;

/** Creates a work order, or edits one when `id` is given. */
export function WorkOrderForm({ id }: { id?: string }) {
  const editing = id !== undefined;
  const order = useQuery({
    queryKey: ["work-orders", id],
    queryFn: () => api<WorkOrder>("GET", `/work-orders/${id}`),
    enabled: editing,
  });
  const locations = useQuery({
    queryKey: ["locations"],
    queryFn: () => api<Location[]>("GET", "/locations"),
  });

  const error = order.error ?? locations.error;
  if (error) return <Alert data-testid="work-orders-alert">{errorMessage(error)}</Alert>;
  if (locations.isPending || (editing && order.isPending)) return <Loading />;
  return <WorkOrderFormBody key={id ?? "new"} id={id} initial={order.data} locations={locations.data ?? []} />;
}

function WorkOrderFormBody({ id, initial, locations }: { id?: string; initial?: WorkOrder; locations: Location[] }) {
  const [locationId, setLocationId] = useState(initial?.locationId ?? "");
  const [title, setTitle] = useState(initial?.title ?? "");
  const [details, setDetails] = useState(initial?.details ?? "");
  const [priority, setPriority] = useState<string>(initial?.priority ?? "");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);

  const photo = useWorkOrderFormStore((s) => s.id);
  const photoName = useWorkOrderFormStore((s) => s.name);
  const uploading = useWorkOrderFormStore((s) => s.uploading);
  const setPhoto = useWorkOrderFormStore((s) => s.setPhoto);
  const setUploading = useWorkOrderFormStore((s) => s.setUploading);
  const resetPhoto = useWorkOrderFormStore((s) => s.reset);
  const initialPhoto = initial?.photo ?? null;
  useEffect(() => {
    resetPhoto(initialPhoto ? { id: initialPhoto, name: "current photo" } : null);
  }, [initialPhoto, resetPhoto]);

  const save = useMutation({
    mutationFn: (body: Record<string, unknown>) =>
      id ? api<WorkOrder>("PATCH", `/work-orders/${id}`, body) : api<WorkOrder>("POST", "/work-orders", body),
    onSuccess: async (row) => {
      await queryClient.invalidateQueries({ queryKey: ["work-orders"] });
      navigate(`/ui/work-orders/${row.id}`);
    },
    onError: (e) => setFormError(errorMessage(e)),
  });

  async function upload(file: File | undefined) {
    if (!file) return;
    setFormError(null);
    setUploading(true);
    try {
      const form = new FormData();
      form.append("file", file);
      const uploaded = await api<{ id: string; name: string }>("POST", "/files", form);
      setPhoto({ id: uploaded.id, name: uploaded.name });
    } catch (e) {
      setFormError(errorMessage(e));
    } finally {
      setUploading(false);
    }
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    setFormError(null);
    if (uploading) return;
    const values = {
      locationId,
      title,
      details: details === "" ? null : details,
      priority: priority === "" ? null : priority,
      photo,
    };
    let body: Record<string, unknown>;
    if (id) {
      // Only what changed is sent: the server refuses a priority change from anyone but a supervisor.
      const changes: Record<string, unknown> = {};
      if (values.locationId !== initial!.locationId) changes.locationId = values.locationId;
      if (values.title !== initial!.title) changes.title = values.title;
      if ((initial!.details ?? null) !== values.details) changes.details = values.details;
      if (values.priority !== null && values.priority !== initial!.priority) changes.priority = values.priority;
      if (photo !== initialPhoto) changes.photo = photo;
      const parsed = workOrderPatch.safeParse(changes);
      if (!parsed.success) return showErrors(parsed.error.issues);
      body = changes;
    } else {
      const parsed = workOrderCreate.safeParse(values);
      if (!parsed.success) return showErrors(parsed.error.issues);
      body = parsed.data;
    }
    setErrors({});
    save.mutate(body);
  }

  function showErrors(issues: { path: PropertyKey[]; message: string }[]) {
    const next: Record<string, string> = {};
    for (const issue of issues) {
      const field = String(issue.path[0] ?? "");
      if (FIELD_NAMES.includes(field as (typeof FIELD_NAMES)[number])) next[field] ??= issue.message;
    }
    setErrors(next);
  }

  return (
    <>
      <PageHeader title={id ? `Edit ${initial?.number ?? "work order"}` : "New work order"} />
      <form onSubmit={submit} noValidate className="grid max-w-xl gap-3">
        {id && initial ? (
          <Field id="work-orders-field-number" label="Number">
            <p id="work-orders-field-number" data-testid="work-orders-field-number" className="py-1">
              {initial.number}
            </p>
          </Field>
        ) : null}

        <Field id="work-orders-field-locationId" label="Location" error={errors.locationId}>
          <Select
            id="work-orders-field-locationId"
            data-testid="work-orders-field-locationId"
            value={locationId}
            aria-invalid={errors.locationId ? "true" : undefined}
            onChange={(e) => setLocationId(e.target.value)}
          >
            <option value="" />
            {locations.map((l) => (
              <option key={l.id} value={l.id}>
                {l.name}
              </option>
            ))}
          </Select>
        </Field>

        <Field id="work-orders-field-title" label="Title" error={errors.title}>
          <Input
            id="work-orders-field-title"
            data-testid="work-orders-field-title"
            type="text"
            value={title}
            aria-invalid={errors.title ? "true" : undefined}
            onChange={(e) => setTitle(e.target.value)}
          />
        </Field>

        <Field id="work-orders-field-details" label="Details" error={errors.details}>
          <Textarea
            id="work-orders-field-details"
            data-testid="work-orders-field-details"
            value={details}
            aria-invalid={errors.details ? "true" : undefined}
            onChange={(e) => setDetails(e.target.value)}
          />
        </Field>

        <Field id="work-orders-field-priority" label="Priority" error={errors.priority}>
          <Select
            id="work-orders-field-priority"
            data-testid="work-orders-field-priority"
            value={priority}
            aria-invalid={errors.priority ? "true" : undefined}
            onChange={(e) => setPriority(e.target.value)}
          >
            <option value="" />
            {priorities.map((p) => (
              <option key={p} value={p}>
                {p}
              </option>
            ))}
          </Select>
        </Field>

        <Field id="work-orders-field-photo" label="Photo" error={errors.photo}>
          <input
            id="work-orders-field-photo"
            data-testid="work-orders-field-photo"
            type="file"
            accept="image/*"
            className="text-xs file:mr-2 file:cursor-pointer file:rounded-md file:border file:border-border file:bg-card file:px-2 file:py-1"
            onChange={(e) => void upload(e.target.files?.[0])}
          />
          {uploading ? <p className="text-xs text-muted">Uploading…</p> : null}
          {photo ? (
            <div className="flex items-center gap-3">
              <img
                data-testid="work-orders-field-photo-current"
                src={`/files/${photo}`}
                alt={photoName ?? "Photo"}
                className="h-24 rounded border border-border object-cover"
              />
              <Button size="sm" variant="ghost" data-testid="work-orders-field-photo-remove" onClick={() => setPhoto(null)}>
                Remove photo
              </Button>
            </div>
          ) : null}
        </Field>

        {formError ? <Alert data-testid="work-orders-form-error">{formError}</Alert> : null}
        <div className="flex gap-2">
          <Button type="submit" data-testid="work-orders-submit" disabled={save.isPending || uploading}>
            {id ? "Save" : "Create"}
          </Button>
          <LinkButton to={id ? `/ui/work-orders/${id}` : "/ui/work-orders"} variant="ghost">
            Back
          </LinkButton>
        </div>
      </form>
    </>
  );
}
