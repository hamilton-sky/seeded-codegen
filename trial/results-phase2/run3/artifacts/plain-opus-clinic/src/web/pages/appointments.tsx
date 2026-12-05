import { useState } from "react";
import { create } from "zustand";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Box, Button, Card as MuiCard, Chip, Stack, TextField, Typography } from "@mui/material";
import {
  STATUSES,
  appointmentCreateSchema,
  appointmentUpdateSchema,
  type Appointment,
  type AppointmentMove,
  type AppointmentStatus,
  type Page,
} from "../../shared/appointments.ts";
import type { Patient } from "../../shared/patients.ts";
import type { Practitioner } from "../../shared/practitioners.ts";
import { api, errorMessage } from "../api.ts";
import { createDraftStore, DataTable, DetailShell, optional, ResourceForm, useRow, type Column } from "../crud.tsx";
import { navigate, useLocation } from "../router.tsx";
import { lisbonToday, nextDay, readBound, toLisbon } from "../time.ts";
import { Busy, ErrorAlert, NavButton, PageHeader, type FieldSpec } from "../ui.tsx";

const PATH = "appointments";
const PAGE_SIZE = 20;
const useDrafts = createDraftStore();

/* ---------- lookups ---------- */

function useLookups() {
  const pr = useQuery({ queryKey: ["practitioners"], queryFn: () => api<Practitioner[]>("GET", "/practitioners") });
  const pa = useQuery({ queryKey: ["patients"], queryFn: () => api<Patient[]>("GET", "/patients") });
  const practitionerName = (id: string) => pr.data?.find((p) => p.id === id)?.fullName ?? id;
  const patientName = (id: string) => pa.data?.find((p) => p.id === id)?.fullName ?? id;
  return { pr, pa, practitionerName, patientName, pending: pr.isPending || pa.isPending };
}

const STATUS_COLOR: Record<AppointmentStatus, "default" | "primary" | "secondary" | "success" | "error" | "warning"> = {
  booked: "primary",
  arrived: "secondary",
  done: "success",
  cancelled: "default",
  "no-show": "warning",
};

function StatusChip({ status }: { status: AppointmentStatus }) {
  return <Chip size="small" label={status} color={STATUS_COLOR[status] ?? "default"} variant="outlined" />;
}

function Time({ iso }: { iso: string }) {
  return (
    <time dateTime={iso} title={`${iso} (UTC)`} style={{ whiteSpace: "nowrap" }}>
      {toLisbon(iso)}
    </time>
  );
}

/* ---------- list ---------- */

const FILTERS = ["practitionerId", "patientId", "status", "from", "to"] as const;
type FilterKey = (typeof FILTERS)[number];
type Filters = Record<FilterKey, string>;
const EMPTY: Filters = { practitionerId: "", patientId: "", status: "", from: "", to: "" };

interface FilterDraftState {
  draft: Filters | null;
  set: (k: FilterKey, v: string) => void;
  replace: (f: Filters | null) => void;
}
const useFilterDraft = create<FilterDraftState>((set) => ({
  draft: null,
  set: (k, v) => set((s) => ({ draft: { ...(s.draft ?? EMPTY), [k]: v } })),
  replace: (f) => set({ draft: f }),
}));

function filtersFrom(search: URLSearchParams): Filters {
  const f = { ...EMPTY };
  for (const k of FILTERS) f[k] = search.get(k) ?? "";
  return f;
}

function listUrl(f: Filters, page: number) {
  const qs = new URLSearchParams();
  for (const k of FILTERS) if (f[k]) qs.set(k, f[k]);
  if (page > 1) qs.set("page", String(page));
  const s = qs.toString();
  return `/${PATH}${s ? "?" + s : ""}`;
}

export function AppointmentList() {
  const { search } = useLocation();
  const applied = filtersFrom(search);
  const page = Math.max(1, Number.parseInt(search.get("page") ?? "1", 10) || 1);
  const draftState = useFilterDraft();
  const draft = draftState.draft ?? applied;
  const lookups = useLookups();

  const apiQs = new URLSearchParams({ limit: String(PAGE_SIZE), offset: String((page - 1) * PAGE_SIZE) });
  if (applied.practitionerId) apiQs.set("practitionerId", applied.practitionerId.trim());
  if (applied.patientId) apiQs.set("patientId", applied.patientId.trim());
  if (applied.status) apiQs.set("status", applied.status.trim());
  if (applied.from) apiQs.set("startsAt.gte", readBound(applied.from) ?? applied.from);
  if (applied.to) apiQs.set("startsAt.lt", readBound(applied.to) ?? applied.to);
  const apiPath = `/${PATH}?${apiQs.toString()}`;

  const q = useQuery({
    queryKey: [PATH, "list", apiPath],
    queryFn: () => api<Page<Appointment>>("GET", apiPath),
    placeholderData: (prev) => prev,
  });

  const filtered = FILTERS.some((k) => applied[k]);
  const apply = (f: Filters) => {
    draftState.replace(null);
    navigate(listUrl(f, 1));
  };
  const clear = () => apply(EMPTY);

  const columns: Column<Appointment>[] = [
    { label: "Practitioner", cell: (r) => lookups.practitionerName(r.practitionerId) },
    { label: "Patient", cell: (r) => lookups.patientName(r.patientId) },
    { label: "Starts at", cell: (r) => <Time iso={r.startsAt} /> },
    { label: "Minutes", cell: (r) => String(r.minutes) },
    { label: "Ends at", cell: (r) => <Time iso={r.endsAt} /> },
    { label: "Reason", cell: (r) => r.reason ?? "" },
    { label: "Status", cell: (r) => <StatusChip status={r.status} /> },
    { label: "Booked by", cell: (r) => r.bookedBy },
  ];

  const filterField = (key: FilterKey, testId: string, label: string, extra: object = {}) => (
    <TextField
      id={testId}
      label={label}
      size="small"
      value={draft[key]}
      onChange={(e) => draftState.set(key, e.target.value)}
      slotProps={{ htmlInput: { "data-testid": testId, ...extra } }}
      sx={{ minWidth: 170, flex: "1 1 170px" }}
    />
  );

  const total = q.data?.total ?? 0;
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const loading = q.isPending || lookups.pending;

  return (
    <>
      <PageHeader
        title="Appointments"
        actions={
          <NavButton to={`/${PATH}/new`} testId={`${PATH}-new`}>
            New
          </NavButton>
        }
      />
      <Box
        component="form"
        aria-label="Filter appointments"
        onSubmit={(e) => {
          e.preventDefault();
          apply(draft);
        }}
        sx={{ mb: 2.5, p: 2, border: 1, borderColor: "divider", borderRadius: 3, bgcolor: "background.paper" }}
      >
        <Stack direction="row" useFlexGap spacing={1.5} sx={{ flexWrap: "wrap", alignItems: "center" }}>
          {filterField("practitionerId", `${PATH}-filter-practitionerId`, "Practitioner", { list: "practitioner-ids" })}
          {filterField("patientId", `${PATH}-filter-patientId`, "Patient", { list: "patient-ids" })}
          {filterField("status", `${PATH}-filter-status`, "Status", { list: "status-values" })}
          {filterField("from", `${PATH}-filter-startsAt-min`, "Starts at from", { placeholder: "2031-04-10" })}
          {filterField("to", `${PATH}-filter-startsAt-max`, "Starts at to", { placeholder: "2031-04-11" })}
          <datalist id="practitioner-ids">
            {lookups.pr.data?.map((p) => <option key={p.id} value={p.id} label={p.fullName} />)}
          </datalist>
          <datalist id="patient-ids">
            {lookups.pa.data?.map((p) => <option key={p.id} value={p.id} label={p.fullName} />)}
          </datalist>
          <datalist id="status-values">
            {STATUSES.map((s) => <option key={s} value={s} />)}
          </datalist>
          <Stack direction="row" spacing={1}>
            <Button type="submit" variant="contained">
              Apply
            </Button>
            <Button
              type="button"
              variant="outlined"
              onClick={() => {
                const today = lisbonToday();
                apply({ ...draft, from: today, to: nextDay(today) });
              }}
            >
              Today
            </Button>
            <Button type="button" data-testid={`${PATH}-clear-filters`} onClick={clear}>
              Clear
            </Button>
          </Stack>
        </Stack>
        <Typography variant="caption" sx={{ color: "text.secondary", display: "block", mt: 1 }}>
          Times are shown in Lisbon time. A date or time typed without a zone is read as Lisbon time.
        </Typography>
      </Box>

      {loading ? (
        <Busy rows={6} />
      ) : q.isError ? (
        <ErrorAlert testId={`${PATH}-alert`} message={errorMessage(q.error)} />
      ) : q.data.items.length === 0 ? (
        <MuiCard variant="outlined" sx={{ borderRadius: 3 }}>
          <Box data-testid={`${PATH}-empty`} sx={{ textAlign: "center", py: 5 }}>
            <Typography sx={{ color: "text.secondary", mb: filtered ? 2 : 0 }}>
              {filtered ? "No appointments match these filters." : "No appointments yet."}
            </Typography>
            {filtered && (
              <Button variant="outlined" onClick={clear}>
                Clear filters
              </Button>
            )}
          </Box>
        </MuiCard>
      ) : (
        <>
          <DataTable path={PATH} rows={q.data.items} columns={columns} />
          <Stack
            data-testid={`${PATH}-pagination`}
            direction="row"
            spacing={2}
            sx={{ mt: 2, alignItems: "center", justifyContent: "flex-end" }}
          >
            <Button disabled={page <= 1} onClick={() => navigate(listUrl(applied, page - 1))}>
              Previous
            </Button>
            <Typography className="pf-pagination-status" aria-live="polite">
              Page {page} of {pages}
            </Typography>
            <Button disabled={page >= pages} onClick={() => navigate(listUrl(applied, page + 1))}>
              Next
            </Button>
          </Stack>
        </>
      )}
    </>
  );
}

/* ---------- forms ---------- */

function minutesValue(v: string | undefined) {
  const t = (v ?? "").trim();
  if (!t) return undefined;
  return /^\d+$/.test(t) ? Number(t) : t;
}

export function AppointmentNew() {
  const lookups = useLookups();
  const fields: FieldSpec[] = [
    {
      name: "practitionerId",
      label: "Practitioner",
      kind: "select",
      options: (lookups.pr.data ?? []).map((p) => ({ value: p.id, label: p.fullName })),
    },
    {
      name: "patientId",
      label: "Patient",
      kind: "select",
      options: (lookups.pa.data ?? []).map((p) => ({ value: p.id, label: p.fullName })),
    },
    { name: "startsAt", kind: "text", helper: "With its zone, e.g. 2031-04-10T10:30:00+01:00 (Lisbon) or 2031-04-10T09:30:00Z" },
    { name: "minutes", kind: "text", helper: "15, 30, 45 or 60" },
    { name: "reason", kind: "text", helper: "Optional, up to 500 characters" },
  ];
  return (
    <ResourceForm
      path={PATH}
      title="Book an appointment"
      fields={fields}
      initial={{}}
      draftKey="new"
      store={useDrafts}
      schema={appointmentCreateSchema}
      toPayload={(v) => ({
        practitionerId: v.practitionerId ?? "",
        patientId: v.patientId ?? "",
        startsAt: (v.startsAt ?? "").trim(),
        minutes: minutesValue(v.minutes),
        reason: optional(v.reason, "create"),
      })}
      submitLabel="Create"
      send={(p) => api<Appointment>("POST", `/${PATH}`, p)}
      cancelTo={`/${PATH}`}
    />
  );
}

export function AppointmentEdit({ id }: { id: string }) {
  const q = useRow<Appointment>(PATH, id);
  const lookups = useLookups();
  if (q.isPending || lookups.pending) return <Busy rows={5} />;
  if (q.isError) return <ErrorAlert testId={`${PATH}-alert`} message={errorMessage(q.error)} />;
  const row = q.data;
  const fields: FieldSpec[] = [
    { name: "practitionerId", label: "Practitioner", kind: "fixed", shown: lookups.practitionerName(row.practitionerId) },
    { name: "patientId", label: "Patient", kind: "fixed", shown: lookups.patientName(row.patientId) },
    { name: "startsAt", kind: "text", helper: "With its zone; Lisbon time is shown" },
    { name: "minutes", kind: "text", helper: "15, 30, 45 or 60" },
    { name: "reason", kind: "text", helper: "Optional, up to 500 characters" },
  ];
  return (
    <ResourceForm
      path={PATH}
      title="Change appointment"
      fields={fields}
      initial={{
        practitionerId: row.practitionerId,
        patientId: row.patientId,
        startsAt: toLisbon(row.startsAt),
        minutes: String(row.minutes),
        reason: row.reason ?? "",
      }}
      draftKey={`edit-${id}`}
      store={useDrafts}
      schema={appointmentUpdateSchema}
      toPayload={(v) => ({
        startsAt: (v.startsAt ?? "").trim(),
        minutes: minutesValue(v.minutes) ?? "",
        reason: optional(v.reason, "edit"),
      })}
      submitLabel="Save"
      send={(p) => api<Appointment>("PATCH", `/${PATH}/${id}`, p)}
      cancelTo={`/${PATH}/${id}`}
    />
  );
}

/* ---------- detail ---------- */

const MOVE_BUTTONS: { move: AppointmentMove; label: string; color: "primary" | "secondary" | "success" | "warning" | "error" }[] = [
  { move: "arrive", label: "Arrive", color: "secondary" },
  { move: "finish", label: "Finish", color: "success" },
  { move: "cancel", label: "Cancel", color: "error" },
  { move: "no-show", label: "No show", color: "warning" },
];

export function AppointmentDetail({ id }: { id: string }) {
  const q = useRow<Appointment>(PATH, id);
  const lookups = useLookups();
  const qc = useQueryClient();
  const [actionError, setActionError] = useState<string | null>(null);
  const move = useMutation({
    mutationFn: (m: AppointmentMove) => api<Appointment>("POST", `/${PATH}/${id}/${m}`),
    onMutate: () => setActionError(null),
    onSuccess: (row) => {
      qc.setQueryData([PATH, id], row);
      void qc.invalidateQueries({ queryKey: [PATH, "list"] });
    },
    onError: (err) => setActionError(errorMessage(err)),
  });

  if (lookups.pending && !q.isError) return <Busy rows={6} />;

  return (
    <DetailShell<Appointment>
      path={PATH}
      query={q}
      title={(r) => `${lookups.patientName(r.patientId)} with ${lookups.practitionerName(r.practitionerId)}`}
      canDelete={false}
      actionError={actionError}
      actions={() =>
        MOVE_BUTTONS.map((b) => (
          <Button
            key={b.move}
            variant="contained"
            color={b.color}
            data-testid={`${PATH}-action-${b.move}`}
            disabled={move.isPending}
            onClick={() => move.mutate(b.move)}
          >
            {b.label}
          </Button>
        ))
      }
      items={(r) => [
        ["Practitioner", lookups.practitionerName(r.practitionerId)],
        ["Patient", lookups.patientName(r.patientId)],
        ["Starts at", <Time iso={r.startsAt} />],
        ["Minutes", String(r.minutes)],
        ["Ends at", <Time iso={r.endsAt} />],
        ["Reason", r.reason ?? ""],
        ["Status", r.status],
        ["Booked by", r.bookedBy],
      ]}
    />
  );
}
