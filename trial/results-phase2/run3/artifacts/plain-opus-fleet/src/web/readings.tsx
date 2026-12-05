import { useEffect, useState, type ChangeEvent, type FormEvent } from "react";
import { Alert, Box, Button, Paper, Stack, TextField } from "@mui/material";
import { keepPreviousData, useMutation, useQuery } from "@tanstack/react-query";
import { create } from "zustand";
import { api, errorText, queryClient, type Page as PageOf, type Reading, type Van } from "./api";
import { Link, navigate, useRoute } from "./router";
import {
  Busy,
  ConfirmDelete,
  DataTable,
  DetailList,
  ErrorAlert,
  Field,
  Page,
  Pagination,
  show,
  type Column,
} from "./ui";
import { useVans } from "./vans";

const P = "readings";
const PAGE_SIZE = 20;

function refreshAll() {
  for (const key of ["readings", "vans", "van", "van-readings", "reading"]) {
    void queryClient.invalidateQueries({ queryKey: [key] });
  }
}

function vanMap(vans: Van[] | undefined): Map<string, Van> {
  return new Map((vans ?? []).map((v) => [v.id, v]));
}

export function readingColumns(vans: Map<string, Van>): Column<Reading>[] {
  return [
    { field: "readAt", render: (r) => <Link to={`/ui/readings/${r.id}`}>{r.readAt}</Link> },
    { field: "vanId", label: "Van", render: (r) => vans.get(r.vanId)?.plate ?? r.vanId },
    { field: "odometerKm", render: (r) => show(r.odometerKm), align: "right" },
    { field: "litres", render: (r) => show(r.litres), align: "right" },
    { field: "cost", render: (r) => show(r.cost), align: "right" },
    { field: "driver", render: (r) => r.driver },
  ];
}

/* ---------- list ---------- */

const FILTERS = [
  { key: "vanId", testId: "readings-filter-vanId", label: "Van" },
  { key: "driver", testId: "readings-filter-driver", label: "Driver" },
  { key: "readAt.gte", testId: "readings-filter-readAt-min", label: "Read at from" },
  { key: "readAt.lt", testId: "readings-filter-readAt-max", label: "Read at to" },
  { key: "odometerKm.gte", testId: "readings-filter-odometerKm-min", label: "Odometer km from" },
  { key: "odometerKm.lte", testId: "readings-filter-odometerKm-max", label: "Odometer km to" },
] as const;

type FilterKey = (typeof FILTERS)[number]["key"];
type Filters = Record<FilterKey, string>;
const noFilters: Filters = {
  vanId: "",
  driver: "",
  "readAt.gte": "",
  "readAt.lt": "",
  "odometerKm.gte": "",
  "odometerKm.lte": "",
};

const useReadingFilters = create<{ draft: Filters; set: (k: FilterKey, v: string) => void; reset: (f: Filters) => void }>(
  (set) => ({
    draft: noFilters,
    set: (k, v) => set((s) => ({ draft: { ...s.draft, [k]: v } })),
    reset: (draft) => set({ draft }),
  }),
);

/** A date or a time with no zone is taken as UTC. */
function normTime(v: string): string {
  const t = v.trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(t)) return `${t}T00:00:00Z`;
  if (/^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}(:\d{2}(\.\d+)?)?$/.test(t)) return `${t.replace(" ", "T")}Z`;
  return t;
}

function csvCell(v: string): string {
  return /[",\n\r]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v;
}

export function ReadingList() {
  const { query } = useRoute();
  const page = Math.max(1, parseInt(query.get("page") ?? "1", 10) || 1);
  const applied: Filters = { ...noFilters };
  for (const f of FILTERS) applied[f.key] = query.get(f.key) ?? "";
  const appliedKey = JSON.stringify(applied);
  const { draft, set, reset } = useReadingFilters();
  useEffect(() => {
    reset(JSON.parse(appliedKey) as Filters);
  }, [appliedKey, reset]);

  const params = new URLSearchParams();
  for (const f of FILTERS) {
    const v = applied[f.key].trim();
    if (v) params.set(f.key, f.key.startsWith("readAt") ? normTime(v) : v);
  }
  params.set("limit", String(PAGE_SIZE));
  params.set("offset", String((page - 1) * PAGE_SIZE));
  const q = useQuery({
    queryKey: ["readings", params.toString()],
    queryFn: () => api<PageOf<Reading>>(`/readings?${params.toString()}`),
    placeholderData: keepPreviousData,
  });
  const vans = useVans();
  const map = vanMap(vans.data);
  const [notice, setNotice] = useState<{ ok: boolean; text: string } | null>(null);

  const go = (f: Filters, p: number) => {
    const u = new URLSearchParams();
    for (const x of FILTERS) if (f[x.key].trim()) u.set(x.key, f[x.key].trim());
    if (p > 1) u.set("page", String(p));
    const s = u.toString();
    navigate(s ? `/ui/readings?${s}` : "/ui/readings");
  };
  const filtered = FILTERS.some((f) => applied[f.key].trim());
  const clear = () => {
    reset(noFilters);
    go(noFilters, 1);
  };

  const importCsv = useMutation({
    mutationFn: (text: string) =>
      api<{ imported: number }>("/readings/import", { method: "POST", body: text, contentType: "text/csv" }),
    onSuccess: (r) => {
      setNotice({ ok: true, text: `Imported ${r.imported} reading${r.imported === 1 ? "" : "s"}.` });
      refreshAll();
    },
    onError: (e) => setNotice({ ok: false, text: errorText(e) }),
  });
  const onFile = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    setNotice(null);
    importCsv.mutate(await file.text());
  };
  const exportCsv = () => {
    const rows = q.data?.items ?? [];
    const lines = ["plate,readAt,odometerKm,litres,cost,driver"];
    for (const r of rows) {
      lines.push(
        [map.get(r.vanId)?.plate ?? r.vanId, r.readAt, String(r.odometerKm), show(r.litres), show(r.cost), r.driver]
          .map(csvCell)
          .join(","),
      );
    }
    const blob = new Blob([lines.join("\n") + "\n"], { type: "text/csv" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = "readings.csv";
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  };

  const pages = q.data ? Math.max(1, Math.ceil(q.data.total / PAGE_SIZE)) : 1;

  return (
    <Page
      title="Readings"
      actions={
        <>
          <Button variant="outlined" data-testid="readings-export" onClick={exportCsv}>
            Export CSV
          </Button>
          <Button variant="outlined" component="label" data-testid="readings-import" disabled={importCsv.isPending}>
            Import CSV
            <input type="file" accept=".csv,text/csv" hidden onChange={(e) => void onFile(e)} />
          </Button>
          <Button variant="contained" data-testid="readings-new" onClick={() => navigate("/ui/readings/new")}>
            New
          </Button>
        </>
      }
    >
      {notice ? (
        <Alert severity={notice.ok ? "success" : "error"} data-testid="readings-csv-notice" sx={{ mb: 2 }} onClose={() => setNotice(null)}>
          {notice.text}
        </Alert>
      ) : null}
      <Paper variant="outlined" sx={{ p: 1.5, mb: 2 }}>
        <Box
          component="form"
          onSubmit={(e: FormEvent) => {
            e.preventDefault();
            go(draft, 1);
          }}
        >
          <Box sx={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(190px, 1fr))", gap: 1.5, mb: 1.5 }}>
            {FILTERS.map((f) => (
              <TextField
                key={f.key}
                id={f.testId}
                label={f.label}
                size="small"
                value={draft[f.key]}
                onChange={(e) => set(f.key, e.target.value)}
                placeholder={f.key.startsWith("readAt") ? "2026-03-02T07:45:00Z" : undefined}
                slotProps={{ htmlInput: { "data-testid": f.testId }, inputLabel: { shrink: true } }}
              />
            ))}
          </Box>
          <Stack direction="row" spacing={1}>
            <Button type="submit" variant="outlined">
              Apply
            </Button>
            <Button data-testid="readings-clear-filters" onClick={clear}>
              Clear
            </Button>
          </Stack>
        </Box>
      </Paper>
      {q.isPending || q.isPlaceholderData || vans.isPending ? (
        <Busy />
      ) : q.isError ? (
        <ErrorAlert testId="readings-alert" message={errorText(q.error)} />
      ) : q.data.items.length === 0 && q.data.total === 0 ? (
        <Alert
          severity="info"
          data-testid="readings-empty"
          action={filtered ? <Button onClick={clear}>Clear filters</Button> : undefined}
        >
          {filtered ? "No readings match these filters." : "No readings yet. Add one with New or import a CSV file."}
        </Alert>
      ) : (
        <>
          <DataTable path={P} columns={readingColumns(map)} rows={q.data.items} />
          <Pagination path={P} page={page} pages={pages} onPage={(p) => go(applied, p)} />
        </>
      )}
    </Page>
  );
}

/* ---------- form ---------- */

interface ReadingDraft {
  vanId: string;
  readAt: string;
  odometerKm: string;
  litres: string;
  cost: string;
  driver: string;
}
const emptyReading: ReadingDraft = { vanId: "", readAt: "", odometerKm: "", litres: "", cost: "", driver: "" };

const useReadingDraft = create<{
  values: ReadingDraft;
  source: string;
  setField: (k: keyof ReadingDraft, v: string) => void;
  reset: (v: ReadingDraft, source: string) => void;
}>((set) => ({
  values: emptyReading,
  source: "new",
  setField: (k, v) => set((s) => ({ values: { ...s.values, [k]: v } })),
  reset: (values, source) => set({ values, source }),
}));

const TIME_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:\d{2})$/i;

function checkReading(v: ReadingDraft): Record<string, string> {
  const e: Record<string, string> = {};
  if (!v.vanId) e.vanId = "Choose a van.";
  const t = v.readAt.trim();
  if (!TIME_RE.test(t) || Number.isNaN(Date.parse(t))) {
    e.readAt = "Read at must be a date and time with its zone, like 2026-03-02T07:45:00Z.";
  } else if (Date.parse(t) > Date.now()) {
    e.readAt = "Read at can't be in the future.";
  }
  const o = v.odometerKm.trim();
  if (!/^\d+$/.test(o) || Number(o) > 2_000_000) e.odometerKm = "Odometer km must be a whole number from 0 to 2000000.";
  const l = v.litres.trim();
  if (l && (!/^\d+(\.\d+)?$/.test(l) || !(Number(l) > 0))) e.litres = "Litres must be a number more than zero.";
  const c = v.cost.trim();
  if (c && (!/^\d+(\.\d{1,2})?$/.test(c) || Number(c) > 1000)) e.cost = "Cost must be 0 to 1000 euros, in whole cents.";
  if (v.driver.trim().length === 0 || v.driver.length < 2 || v.driver.length > 80) e.driver = "Driver must be 2 to 80 characters.";
  return e;
}

export function ReadingForm({ id }: { id?: string }) {
  const editing = id !== undefined;
  const { query } = useRoute();
  const existing = useQuery({
    queryKey: ["reading", id],
    queryFn: () => api<Reading>(`/readings/${id}`),
    enabled: editing,
  });
  const vans = useVans();
  const { values, setField, reset } = useReadingDraft();
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState("");
  const [loadedFor, setLoadedFor] = useState<string | null>(null);
  const presetVan = query.get("vanId") ?? "";

  useEffect(() => {
    if (editing && existing.data && loadedFor !== existing.data.id) {
      const r = existing.data;
      reset(
        {
          vanId: r.vanId,
          readAt: r.readAt,
          odometerKm: String(r.odometerKm),
          litres: show(r.litres),
          cost: show(r.cost),
          driver: r.driver,
        },
        r.id,
      );
      setLoadedFor(r.id);
    }
  }, [editing, existing.data, loadedFor, reset]);
  useEffect(() => {
    if (editing) return;
    const st = useReadingDraft.getState();
    if (st.source !== "new") reset({ ...emptyReading, vanId: presetVan }, "new");
    else if (presetVan) st.setField("vanId", presetVan);
  }, [editing, presetVan, reset]);

  const save = useMutation({
    mutationFn: (body: Record<string, unknown>) =>
      editing
        ? api<Reading>(`/readings/${id}`, { method: "PATCH", json: body })
        : api<Reading>("/readings", { method: "POST", json: body }),
    onSuccess: (r) => {
      queryClient.setQueryData(["reading", r.id], r);
      refreshAll();
      reset(emptyReading, "new");
      setLoadedFor(null);
      navigate(`/ui/readings/${r.id}`);
    },
    onError: (e) => setFormError(errorText(e)),
  });

  const submit = (e: FormEvent) => {
    e.preventDefault();
    setFormError("");
    const errs = checkReading(values);
    setErrors(errs);
    if (Object.keys(errs).length) return;
    save.mutate({
      vanId: values.vanId,
      readAt: values.readAt.trim(),
      odometerKm: Number(values.odometerKm.trim()),
      litres: values.litres.trim() ? Number(values.litres.trim()) : null,
      cost: values.cost.trim() ? Number(values.cost.trim()) : null,
      driver: values.driver,
    });
  };

  const title = editing ? "Edit reading" : "New reading";
  if (editing && existing.isPending) return <Page title={title}><Busy /></Page>;
  if (editing && existing.isError) return <Page title={title}><ErrorAlert testId="readings-alert" message={errorText(existing.error)} /></Page>;
  if (editing && (loadedFor !== id || vans.isPending)) return <Page title={title}><Busy /></Page>;

  const vanOptions = (vans.data ?? []).map((v) => ({
    value: v.id,
    label: v.plate,
  }));
  const chosen = vans.data?.find((v) => v.id === values.vanId);

  return (
    <Page title={title}>
      <Paper variant="outlined" sx={{ p: 2, maxWidth: 520 }}>
        <Box component="form" noValidate onSubmit={submit}>
          <Stack spacing={2}>
            {formError ? (
              <Alert severity="error" data-testid="readings-form-error">
                {formError}
              </Alert>
            ) : null}
            {vans.isError ? <ErrorAlert testId="readings-alert" message={errorText(vans.error)} /> : null}
            <Field path={P} name="vanId" fieldLabel="Van" value={values.vanId} onChange={(v) => setField("vanId", v)} error={errors.vanId} options={vanOptions} />
            <Field path={P} name="readAt" value={values.readAt} onChange={(v) => setField("readAt", v)} error={errors.readAt} />
            <Field path={P} name="odometerKm" value={values.odometerKm} onChange={(v) => setField("odometerKm", v)} error={errors.odometerKm} />
            <Field path={P} name="litres" value={values.litres} onChange={(v) => setField("litres", v)} error={errors.litres} />
            <Field path={P} name="cost" value={values.cost} onChange={(v) => setField("cost", v)} error={errors.cost} />
            <Field path={P} name="driver" value={values.driver} onChange={(v) => setField("driver", v)} error={errors.driver} />
            {chosen ? (
              <Box sx={{ typography: "body2", color: "text.secondary" }}>
                {chosen.fuel === "electric"
                  ? `${chosen.plate} is electric: leave litres empty.`
                  : `${chosen.plate} has a ${chosen.tankLitres} l tank.`}
                {chosen.odometerKm !== null ? ` Latest odometer: ${chosen.odometerKm} km.` : ""}
              </Box>
            ) : null}
            <Stack direction="row" spacing={1}>
              <Button type="submit" variant="contained" data-testid="readings-submit" disabled={save.isPending}>
                {editing ? "Save" : "Create"}
              </Button>
              <Button onClick={() => navigate(editing ? `/ui/readings/${id}` : "/ui/readings")}>Cancel</Button>
            </Stack>
          </Stack>
        </Box>
      </Paper>
    </Page>
  );
}

/* ---------- detail ---------- */

export function ReadingDetail({ id }: { id: string }) {
  const q = useQuery({ queryKey: ["reading", id], queryFn: () => api<Reading>(`/readings/${id}`) });
  const vans = useVans();
  const [confirm, setConfirm] = useState(false);
  const [alert, setAlert] = useState("");
  const del = useMutation({
    mutationFn: () => api<void>(`/readings/${id}`, { method: "DELETE" }),
    onSuccess: () => {
      setConfirm(false);
      queryClient.removeQueries({ queryKey: ["reading", id] });
      refreshAll();
      navigate("/ui/readings");
    },
    onError: (e) => {
      setConfirm(false);
      setAlert(errorText(e));
    },
  });

  if (q.isPending || vans.isPending) return <Page title="Reading"><Busy /></Page>;
  if (q.isError) return <Page title="Reading"><ErrorAlert testId="readings-alert" message={errorText(q.error)} /></Page>;
  const r = q.data;
  const van = vanMap(vans.data).get(r.vanId);

  return (
    <Page
      title="Reading"
      actions={
        <>
          <Button variant="outlined" data-testid="readings-edit" onClick={() => navigate(`/ui/readings/${id}/edit`)}>
            Edit
          </Button>
          <Button variant="outlined" color="error" data-testid="readings-delete" onClick={() => { setAlert(""); setConfirm(true); }}>
            Delete
          </Button>
        </>
      }
    >
      {alert ? <ErrorAlert testId="readings-alert" message={alert} /> : null}
      <DetailList
        path={P}
        items={[
          ["Id", r.id],
          ["Van", van ? <Link to={`/ui/vans/${van.id}`}>{van.plate}</Link> : r.vanId],
          ["Read at", r.readAt],
          ["Odometer km", show(r.odometerKm)],
          ["Litres", show(r.litres)],
          ["Cost", show(r.cost)],
          ["Driver", r.driver],
        ]}
      />
      <ConfirmDelete
        path={P}
        open={confirm}
        what="this reading"
        busy={del.isPending}
        onCancel={() => setConfirm(false)}
        onConfirm={() => del.mutate()}
      />
    </Page>
  );
}
