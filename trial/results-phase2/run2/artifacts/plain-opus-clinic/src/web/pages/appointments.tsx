import { useEffect, type FormEvent } from "react";
import { create } from "zustand";
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Chip from "@mui/material/Chip";
import Paper from "@mui/material/Paper";
import Stack from "@mui/material/Stack";
import TextField from "@mui/material/TextField";
import Typography from "@mui/material/Typography";
import {
  appointmentCreateSchema,
  appointmentUpdateSchema,
  LENGTHS,
  MOVES,
  STATUSES,
  type Appointment,
  type AppointmentMove,
  type AppointmentStatus,
  type Page as ApiPage,
} from "../../shared/appointments.ts";
import type { Patient } from "../../shared/patients.ts";
import type { Practitioner } from "../../shared/practitioners.ts";
import { api, errorMessage } from "../lib/api.ts";
import { lisbonDayRange, lisbonTime } from "../lib/format.ts";
import { navigate, useLocation } from "../lib/router.tsx";
import { DetailPage, NewButton, useRows, type Resource } from "../components/crud.tsx";
import { createDraftStore, type FieldDef } from "../components/form.tsx";
import { DataTable, EmptyState, ErrorAlert, FetchBar, Loading, Page } from "../components/ui.tsx";

const PATH = "appointments";
const PAGE_SIZE = 20;

function useNames() {
  const practitioners = useRows<Practitioner>("practitioners");
  const patients = useRows<Patient>("patients");
  const practitionerName = (id: string) => practitioners.data?.find((p) => p.id === id)?.fullName ?? id;
  const patientName = (id: string) => patients.data?.find((p) => p.id === id)?.fullName ?? id;
  return { practitioners: practitioners.data ?? [], patients: patients.data ?? [], practitionerName, patientName };
}

const statusColor: Record<AppointmentStatus, "default" | "primary" | "secondary" | "success" | "error" | "warning"> = {
  booked: "primary",
  arrived: "secondary",
  done: "success",
  cancelled: "default",
  "no-show": "warning",
};

function StatusChip({ status }: { status: AppointmentStatus }) {
  return <Chip size="small" color={statusColor[status]} variant={status === "booked" ? "outlined" : "filled"} label={status} />;
}

function Time({ value }: { value: string }) {
  return (
    <time dateTime={value} title={`Lisbon: ${lisbonTime(value)}`}>
      {value}
    </time>
  );
}

function useFields(): FieldDef[] {
  const { practitioners, patients } = useNames();
  return [
    {
      name: "practitionerId",
      label: "Practitioner",
      kind: "select",
      required: true,
      options: practitioners.map((p) => ({ value: p.id, label: p.fullName })),
    },
    {
      name: "patientId",
      label: "Patient",
      kind: "select",
      required: true,
      options: patients.map((p) => ({ value: p.id, label: p.fullName })),
    },
    {
      name: "startsAt",
      label: "Starts at",
      kind: "text",
      required: true,
      placeholder: "2031-04-10T10:30:00+01:00",
      help: (v) => (lisbonTime(v) ? `Lisbon time: ${lisbonTime(v)}` : "A date and time with its zone, e.g. Z or +01:00"),
    },
    {
      name: "minutes",
      label: "Minutes",
      kind: "number-select",
      required: true,
      options: LENGTHS.map((n) => ({ value: String(n), label: String(n) })),
    },
    { name: "reason", label: "Reason", kind: "text", maxLength: 500 },
  ];
}

function useAppointmentResource(): Resource<Appointment> {
  const { practitionerName, patientName } = useNames();
  return {
    ...appointmentsBase,
    title: (a) => `${patientName(a.patientId)} · ${lisbonTime(a.startsAt)}`,
    detail: (a) => [
      ["Practitioner", practitionerName(a.practitionerId)],
      ["Patient", patientName(a.patientId)],
      ["Starts at", <Time value={a.startsAt} />],
      ["Minutes", String(a.minutes)],
      ["Ends at", <Time value={a.endsAt} />],
      ["Reason", a.reason ?? ""],
      ["Status", a.status],
      ["Booked by", a.bookedBy],
      ["Lisbon time", `${lisbonTime(a.startsAt)} – ${lisbonTime(a.endsAt).slice(-5)}`],
    ],
  };
}

const appointmentsBase: Resource<Appointment> = {
  path: PATH,
  singular: "Appointment",
  plural: "Appointments",
  title: (a) => a.startsAt,
  useFields,
  createSchema: appointmentCreateSchema,
  updateSchema: appointmentUpdateSchema,
  toValues: (a) => ({
    practitionerId: a.practitionerId,
    patientId: a.patientId,
    startsAt: a.startsAt,
    minutes: String(a.minutes),
    reason: a.reason ?? "",
  }),
  detail: () => [],
  columns: [],
  canDelete: false,
  drafts: createDraftStore(),
  emptyText: "No appointments yet.",
};

export { useAppointmentResource };

// ---------- the day's list ----------

interface Filters {
  practitionerId: string;
  patientId: string;
  status: string;
  from: string;
  to: string;
}
const NO_FILTERS: Filters = { practitionerId: "", patientId: "", status: "", from: "", to: "" };
const QUERY_NAMES: Record<keyof Filters, string> = {
  practitionerId: "practitionerId",
  patientId: "patientId",
  status: "status",
  from: "startsAtFrom",
  to: "startsAtTo",
};

/** Filter drafts, typed but not yet applied. */
const useFilterDraft = create<{ draft: Filters; set: (patch: Partial<Filters>) => void; reset: (f: Filters) => void }>(
  (set) => ({
    draft: NO_FILTERS,
    set: (patch) => set((s) => ({ draft: { ...s.draft, ...patch } })),
    reset: (f) => set({ draft: f }),
  }),
);

function readFilters(query: URLSearchParams): Filters {
  const f = { ...NO_FILTERS };
  for (const k of Object.keys(QUERY_NAMES) as (keyof Filters)[]) f[k] = query.get(QUERY_NAMES[k]) ?? "";
  return f;
}

function listUrl(f: Filters, page = 1): string {
  const qs = new URLSearchParams();
  for (const k of Object.keys(QUERY_NAMES) as (keyof Filters)[]) if (f[k].trim()) qs.set(QUERY_NAMES[k], f[k].trim());
  if (page > 1) qs.set("page", String(page));
  const s = qs.toString();
  return `/${PATH}${s ? `?${s}` : ""}`;
}

export function AppointmentsList() {
  const { query } = useLocation();
  const applied = readFilters(query);
  const page = Math.max(1, Number.parseInt(query.get("page") ?? "1", 10) || 1);
  const appliedKey = JSON.stringify(applied);
  const { draft, set, reset } = useFilterDraft();
  useEffect(() => reset(applied), [appliedKey]); // eslint-disable-line react-hooks/exhaustive-deps

  const { practitioners, patients, practitionerName, patientName } = useNames();
  const params = new URLSearchParams();
  if (applied.practitionerId) params.set("practitionerId", applied.practitionerId);
  if (applied.patientId) params.set("patientId", applied.patientId);
  if (applied.status) params.set("status", applied.status);
  if (applied.from) params.set("startsAt.gte", applied.from);
  if (applied.to) params.set("startsAt.lt", applied.to);
  params.set("limit", String(PAGE_SIZE));
  params.set("offset", String((page - 1) * PAGE_SIZE));
  const q = useQuery({
    queryKey: [PATH, "list", params.toString()],
    queryFn: () => api<ApiPage<Appointment>>("GET", `/${PATH}?${params.toString()}`),
    placeholderData: keepPreviousData,
  });
  const filtered = Object.values(applied).some((v) => v !== "");
  const pages = Math.max(1, Math.ceil((q.data?.total ?? 0) / PAGE_SIZE));

  function apply(e: FormEvent) {
    e.preventDefault();
    navigate(listUrl(draft));
  }
  function clear() {
    reset(NO_FILTERS);
    navigate(listUrl(NO_FILTERS));
  }
  function today() {
    const { from, to } = lisbonDayRange();
    const next = { ...draft, from, to };
    reset(next);
    navigate(listUrl(next));
  }

  const filterInput = (key: keyof Filters, id: string, label: string, extra: Record<string, unknown> = {}) => (
    <TextField
      id={id}
      label={label}
      size="small"
      value={draft[key]}
      onChange={(e) => set({ [key]: e.target.value })}
      sx={{ minWidth: 180, flex: "1 1 180px" }}
      slotProps={{ htmlInput: { "data-testid": id, ...extra } }}
    />
  );

  return (
    <Page title="Appointments" actions={<NewButton path={PATH} />}>
      <Paper variant="outlined" sx={{ p: 2, mb: 2 }}>
        <Box component="form" role="search" onSubmit={apply} aria-label="Filter appointments">
          <Stack direction="row" sx={{ gap: 1.5, flexWrap: "wrap", alignItems: "center" }}>
            {filterInput("practitionerId", `${PATH}-filter-practitionerId`, "Practitioner", { list: "practitioner-ids" })}
            {filterInput("patientId", `${PATH}-filter-patientId`, "Patient", { list: "patient-ids" })}
            {filterInput("status", `${PATH}-filter-status`, "Status", { list: "status-values" })}
            {filterInput("from", `${PATH}-filter-startsAt-min`, "Starts at from", { placeholder: "2031-04-10T00:00:00+01:00" })}
            {filterInput("to", `${PATH}-filter-startsAt-max`, "Starts at to", { placeholder: "2031-04-11T00:00:00+01:00" })}
            <datalist id="practitioner-ids">
              {practitioners.map((p) => (
                <option key={p.id} value={p.id} label={p.fullName} />
              ))}
            </datalist>
            <datalist id="patient-ids">
              {patients.map((p) => (
                <option key={p.id} value={p.id} label={p.fullName} />
              ))}
            </datalist>
            <datalist id="status-values">
              {STATUSES.map((s) => (
                <option key={s} value={s} />
              ))}
            </datalist>
            <Stack direction="row" sx={{ gap: 1 }}>
              <Button type="submit" variant="contained">
                Apply
              </Button>
              <Button type="button" variant="outlined" onClick={clear} data-testid={`${PATH}-clear-filters`}>
                Clear
              </Button>
              <Button type="button" onClick={today}>
                Today
              </Button>
            </Stack>
          </Stack>
        </Box>
      </Paper>

      {q.isPending ? (
        <Loading />
      ) : q.isError ? (
        <ErrorAlert testId={`${PATH}-alert`} message={errorMessage(q.error)} />
      ) : (
        <>
          <FetchBar active={q.isFetching} />
          {q.data.items.length === 0 ? (
            <EmptyState testId={`${PATH}-empty`}>
              {filtered ? (
                <>
                  <Typography sx={{ mb: 2 }}>No appointments match these filters.</Typography>
                  <Button variant="outlined" onClick={clear}>
                    Clear filters
                  </Button>
                </>
              ) : page > 1 ? (
                <Typography>There is nothing on this page.</Typography>
              ) : (
                <Typography>No appointments yet.</Typography>
              )}
            </EmptyState>
          ) : (
            <DataTable<Appointment>
              path={PATH}
              rows={q.data.items}
              detailPath={(a) => `/${PATH}/${a.id}`}
              columns={[
                { label: "Practitioner", cell: (a) => practitionerName(a.practitionerId) },
                { label: "Patient", cell: (a) => patientName(a.patientId) },
                { label: "Starts at", cell: (a) => <Time value={a.startsAt} /> },
                { label: "Minutes", cell: (a) => String(a.minutes) },
                { label: "Ends at", cell: (a) => <Time value={a.endsAt} /> },
                { label: "Reason", cell: (a) => a.reason ?? "" },
                { label: "Status", cell: (a) => <StatusChip status={a.status} /> },
                { label: "Booked by", cell: (a) => a.bookedBy },
                { label: "Lisbon time", cell: (a) => lisbonTime(a.startsAt) },
              ]}
            />
          )}
          <Stack
            direction="row"
            data-testid={`${PATH}-pagination`}
            component="nav"
            aria-label="Pages"
            sx={{ mt: 2, gap: 2, alignItems: "center", justifyContent: "flex-end" }}
          >
            <Button variant="outlined" disabled={page <= 1} onClick={() => navigate(listUrl(applied, page - 1))}>
              Previous
            </Button>
            <Typography className="pf-pagination-status" aria-live="polite">
              Page {page} of {pages} · {q.data.total} in all
            </Typography>
            <Button variant="outlined" disabled={page >= pages} onClick={() => navigate(listUrl(applied, page + 1))}>
              Next
            </Button>
          </Stack>
        </>
      )}
    </Page>
  );
}

// ---------- detail with its moves ----------

const MOVE_LABELS: Record<AppointmentMove, string> = {
  arrive: "Arrive",
  finish: "Finish",
  cancel: "Cancel",
  "no-show": "No show",
};

export function AppointmentDetail({ id }: { id: string }) {
  const r = useAppointmentResource();
  const qc = useQueryClient();
  const move = useMutation({
    mutationFn: (m: AppointmentMove) => api<Appointment>("POST", `/${PATH}/${encodeURIComponent(id)}/${m}`),
    onSuccess: (row) => {
      qc.setQueryData([PATH, "one", row.id], row);
      void qc.invalidateQueries({ queryKey: [PATH, "list"] });
    },
  });
  return (
    <DetailPage
      r={r}
      id={id}
      actionError={move.error ? errorMessage(move.error) : null}
      actions={() =>
        MOVES.map((m) => (
          <Button
            key={m}
            variant={m === "cancel" || m === "no-show" ? "text" : "contained"}
            color={m === "cancel" ? "error" : m === "no-show" ? "warning" : "primary"}
            data-testid={`${PATH}-action-${m}`}
            disabled={move.isPending}
            onClick={() => move.mutate(m)}
          >
            {MOVE_LABELS[m]}
          </Button>
        ))
      }
    >
      {(a) => (
        <Stack direction="row" sx={{ gap: 1, alignItems: "center", mb: 2 }}>
          <Typography color="text.secondary">Status</Typography>
          <StatusChip status={a.status} />
        </Stack>
      )}
    </DetailPage>
  );
}
