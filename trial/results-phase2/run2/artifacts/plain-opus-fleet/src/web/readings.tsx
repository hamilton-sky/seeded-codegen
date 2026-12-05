import { useEffect, useRef, useState, type FormEvent } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { create } from "zustand";
import Alert from "@mui/material/Alert";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Paper from "@mui/material/Paper";
import Stack from "@mui/material/Stack";
import Typography from "@mui/material/Typography";
import { api, navigate, parseNumber, queryClient, show, type Page as PageOf, type Reading, type Van } from "./lib";
import {
  Busy,
  ConfirmDelete,
  DataTable,
  DetailList,
  ErrorAlert,
  Field,
  FilterInput,
  Page,
  Pagination,
  RouterLink,
  SelectField,
} from "./ui";
import { useVans } from "./vans";

const P = "readings";
const PAGE_SIZE = 20;

const FILTERS = [
  ["vanId", "vanId"],
  ["driver", "driver"],
  ["readAtMin", "readAt.gte"],
  ["readAtMax", "readAt.lt"],
  ["odometerKmMin", "odometerKm.gte"],
  ["odometerKmMax", "odometerKm.lte"],
] as const;
type FilterKey = (typeof FILTERS)[number][0];
type Filters = Record<FilterKey, string>;
const noFilters: Filters = { vanId: "", driver: "", readAtMin: "", readAtMax: "", odometerKmMin: "", odometerKmMax: "" };

interface FilterDraftStore {
  draft: Filters;
  set: (patch: Partial<Filters>) => void;
  reset: (f: Filters) => void;
}
const useFilterDraft = create<FilterDraftStore>((set) => ({
  draft: noFilters,
  set: (patch) => set((s) => ({ draft: { ...s.draft, ...patch } })),
  reset: (f) => set({ draft: f }),
}));

/** A filter time as typed: a date alone is midnight UTC, a time without a zone is UTC. */
function filterTime(t: string): string {
  const s = t.trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return `${s}T00:00:00Z`;
  if (/^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}(:\d{2}(\.\d+)?)?$/.test(s)) return `${s.replace(" ", "T")}Z`;
  return s;
}

function filtersFrom(search: URLSearchParams): Filters {
  const f = { ...noFilters };
  for (const [k] of FILTERS) f[k] = search.get(k) ?? "";
  return f;
}

function vanName(vans: Van[] | undefined, id: string): string {
  return vans?.find((v) => v.id === id)?.plate ?? id;
}

function csvCell(v: unknown): string {
  const s = show(v);
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

/* ---------- list ---------- */

export function ReadingList({ search }: { search: URLSearchParams }) {
  const filters = filtersFrom(search);
  const page = Math.max(1, Number.parseInt(search.get("page") ?? "1", 10) || 1);
  const vans = useVans();
  const draft = useFilterDraft();
  const filterKey = FILTERS.map(([k]) => filters[k]).join("|");
  useEffect(() => {
    draft.reset(filters);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filterKey]);

  // A van filter may be typed as a plate; the API wants the id.
  const vanFilter = filters.vanId.trim();
  const vanIdParam = vans.data?.find((v) => v.plate === vanFilter.toUpperCase())?.id ?? vanFilter;
  const params = new URLSearchParams();
  for (const [k, api_] of FILTERS) {
    let v = filters[k].trim();
    if (!v) continue;
    if (k === "vanId") v = vanIdParam;
    if (k === "readAtMin" || k === "readAtMax") v = filterTime(v);
    params.set(api_, v);
  }
  params.set("limit", String(PAGE_SIZE));
  params.set("offset", String((page - 1) * PAGE_SIZE));
  const qs = params.toString();
  const waitForVans = vanFilter !== "" && vans.isPending;
  const q = useQuery({
    queryKey: ["readings", "list", qs],
    queryFn: () => api<PageOf<Reading>>("GET", `/readings?${qs}`),
    enabled: !waitForVans,
    placeholderData: (prev) => prev,
  });

  const go = (f: Filters, p: number) => {
    const s = new URLSearchParams();
    for (const [k] of FILTERS) if (f[k].trim()) s.set(k, f[k].trim());
    if (p > 1) s.set("page", String(p));
    const str = s.toString();
    navigate(str ? `/ui/readings?${str}` : "/ui/readings");
  };
  const apply = (e: FormEvent) => {
    e.preventDefault();
    go(draft.draft, 1);
  };
  const clear = () => {
    draft.reset(noFilters);
    go(noFilters, 1);
  };
  const filtered = FILTERS.some(([k]) => filters[k].trim() !== "");

  const fileRef = useRef<HTMLInputElement>(null);
  const [notice, setNotice] = useState<{ ok: boolean; text: string } | null>(null);
  const importCsv = useMutation({
    mutationFn: (text: string) => api<{ imported: number }>("POST", "/readings/import", text, "text/csv"),
    onSuccess: (r) => {
      setNotice({ ok: true, text: `Imported ${r.imported} readings.` });
      void queryClient.invalidateQueries({ queryKey: ["readings"] });
      void queryClient.invalidateQueries({ queryKey: ["vans"] });
      void queryClient.invalidateQueries({ queryKey: ["van"] });
    },
    onError: (e: Error) => setNotice({ ok: false, text: `Nothing was imported: ${e.message}` }),
  });
  const onFile = async (file: File | undefined) => {
    if (!file) return;
    setNotice(null);
    importCsv.mutate(await file.text());
    if (fileRef.current) fileRef.current.value = "";
  };
  const exportCsv = () => {
    const rows = q.data?.items ?? [];
    const lines = ["plate,readAt,odometerKm,litres,cost,driver"];
    for (const r of rows) {
      lines.push(
        [vanName(vans.data, r.vanId), r.readAt, r.odometerKm, r.litres, r.cost, r.driver].map(csvCell).join(","),
      );
    }
    const blob = new Blob([lines.join("\n") + "\n"], { type: "text/csv" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "readings.csv";
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const total = q.data?.total ?? 0;
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const d = draft.draft;

  return (
    <Page
      title="Readings"
      actions={
        <>
          <Button variant="outlined" data-testid="readings-export" onClick={exportCsv} disabled={!q.data}>
            Export CSV
          </Button>
          <Button variant="outlined" data-testid="readings-import" onClick={() => fileRef.current?.click()} disabled={importCsv.isPending}>
            Import CSV
          </Button>
          <input
            ref={fileRef}
            type="file"
            accept=".csv,text/csv"
            hidden
            aria-label="CSV file to import"
            onChange={(e) => void onFile(e.target.files?.[0])}
          />
          <Button variant="contained" data-testid="readings-new" onClick={() => navigate("/ui/readings/new")}>
            New
          </Button>
        </>
      }
    >
      {notice && (
        <Alert severity={notice.ok ? "success" : "error"} data-testid="readings-csv-notice" sx={{ mb: 1.5 }} onClose={() => setNotice(null)}>
          {notice.text}
        </Alert>
      )}
      <Paper variant="outlined" sx={{ p: 1.5, mb: 1.5 }}>
        <Box component="form" onSubmit={apply}>
          <Stack direction="row" sx={{ flexWrap: "wrap", gap: 1, alignItems: "center" }}>
            <FilterInput id="readings-filter-vanId" label="Van" value={d.vanId} onChange={(v) => draft.set({ vanId: v })} placeholder="plate or id" />
            <FilterInput id="readings-filter-driver" label="Driver" value={d.driver} onChange={(v) => draft.set({ driver: v })} />
            <FilterInput id="readings-filter-readAt-min" label="Read at from" value={d.readAtMin} onChange={(v) => draft.set({ readAtMin: v })} placeholder="2026-03-01" />
            <FilterInput id="readings-filter-readAt-max" label="Read at to" value={d.readAtMax} onChange={(v) => draft.set({ readAtMax: v })} placeholder="2026-04-01" />
            <FilterInput id="readings-filter-odometerKm-min" label="Odometer km from" value={d.odometerKmMin} onChange={(v) => draft.set({ odometerKmMin: v })} />
            <FilterInput id="readings-filter-odometerKm-max" label="Odometer km to" value={d.odometerKmMax} onChange={(v) => draft.set({ odometerKmMax: v })} />
            <Button type="submit" variant="outlined">
              Apply
            </Button>
            <Button type="button" data-testid="readings-clear-filters" onClick={clear}>
              Clear
            </Button>
          </Stack>
        </Box>
      </Paper>
      {q.isPending || (q.isFetching && q.isPlaceholderData) ? (
        <Busy />
      ) : q.isError ? (
        <ErrorAlert testId="readings-alert" message={q.error.message} />
      ) : q.data.items.length === 0 && total === 0 ? (
        <Paper variant="outlined" sx={{ p: 3, textAlign: "center" }} data-testid="readings-empty">
          {filtered ? (
            <>
              <Typography sx={{ mb: 1 }}>No readings match these filters.</Typography>
              <Button onClick={clear}>Clear filters</Button>
            </>
          ) : (
            <Typography>No readings yet. Add one with New, or import last year's CSV.</Typography>
          )}
        </Paper>
      ) : (
        <>
          <DataTable
            path="readings"
            rows={q.data.items}
            href={(r) => `/ui/readings/${r.id}`}
            columns={[
              { label: "Van", value: (r) => vanName(vans.data, r.vanId) },
              { label: "Read at", value: (r) => r.readAt },
              { label: "Odometer km", value: (r) => show(r.odometerKm), align: "right" },
              { label: "Litres", value: (r) => show(r.litres), align: "right" },
              { label: "Cost", value: (r) => show(r.cost), align: "right" },
              { label: "Driver", value: (r) => r.driver },
            ]}
          />
          <Pagination path="readings" page={page} pages={pages} onPage={(p) => go(filters, p)} />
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
const emptyDraft: ReadingDraft = { vanId: "", readAt: "", odometerKm: "", litres: "", cost: "", driver: "" };

interface ReadingFormStore {
  drafts: Record<string, ReadingDraft>;
  setDraft: (key: string, d: ReadingDraft) => void;
  drop: (key: string) => void;
}
const useReadingForm = create<ReadingFormStore>((set) => ({
  drafts: {},
  setDraft: (key, d) => set((s) => ({ drafts: { ...s.drafts, [key]: d } })),
  drop: (key) =>
    set((s) => {
      const drafts = { ...s.drafts };
      delete drafts[key];
      return { drafts };
    }),
}));

function check(d: ReadingDraft, vans: Van[] | undefined): [Record<string, string>, Record<string, unknown> | null] {
  const e: Record<string, string> = {};
  if (!d.vanId) e.vanId = "Choose a van.";
  const van = vans?.find((v) => v.id === d.vanId);
  const t = d.readAt.trim();
  if (!t) e.readAt = "Read at is required.";
  else if (!/^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|z|[+-]\d{2}:?\d{2})$/.test(t)) {
    e.readAt = "Read at must be a date and time with a zone, like 2026-03-02T07:45:00Z.";
  } else if (Number.isNaN(Date.parse(t.replace(" ", "T")))) e.readAt = "Read at is not a valid date and time.";
  else if (Date.parse(t.replace(" ", "T")) > Date.now()) e.readAt = "Read at can't be in the future.";
  const odo = d.odometerKm.trim() === "" ? null : parseNumber(d.odometerKm);
  if (d.odometerKm.trim() === "") e.odometerKm = "Odometer km is required.";
  else if (odo === null || !Number.isInteger(odo)) e.odometerKm = "Odometer km must be a whole number.";
  else if (odo < 0 || odo > 2_000_000) e.odometerKm = "Odometer km must be from 0 to 2,000,000.";
  let litres: number | null = null;
  if (d.litres.trim() !== "") {
    litres = parseNumber(d.litres);
    if (litres === null) e.litres = "Litres must be a number.";
    else if (litres <= 0) e.litres = "Litres must be more than zero.";
    else if (van?.fuel === "electric") e.litres = "An electric van takes no litres.";
    else if (van?.tankLitres != null && litres > van.tankLitres) e.litres = `Litres can't be more than the tank (${van.tankLitres}).`;
  }
  let cost: number | null = null;
  if (d.cost.trim() !== "") {
    cost = parseNumber(d.cost);
    if (cost === null) e.cost = "Cost must be a number.";
    else if (cost < 0 || cost > 1000) e.cost = "Cost must be from 0 to 1000.";
    else if (Math.abs(Math.round(cost * 100) - cost * 100) > 1e-6) e.cost = "Cost must be in whole cents.";
  }
  if (d.driver.trim().length < 2 || d.driver.length > 80) e.driver = "Driver must be 2 to 80 characters.";
  if (Object.keys(e).length) return [e, null];
  return [{}, { vanId: d.vanId, readAt: t.replace(" ", "T"), odometerKm: odo, litres, cost, driver: d.driver }];
}

export function ReadingForm({ id, search }: { id?: string; search: URLSearchParams }) {
  const key = id ?? "new";
  const vans = useVans();
  const existing = useQuery({
    queryKey: ["reading", id],
    queryFn: () => api<Reading>("GET", `/readings/${id}`),
    enabled: Boolean(id),
  });
  const store = useReadingForm();
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const presetVan = search.get("vanId") ?? "";

  useEffect(() => {
    if (!id) {
      const cur = useReadingForm.getState().drafts[key];
      if (!cur) store.setDraft(key, { ...emptyDraft, vanId: presetVan });
      else if (presetVan) store.setDraft(key, { ...cur, vanId: presetVan });
    } else if (existing.data) {
      const r = existing.data;
      store.setDraft(key, {
        vanId: r.vanId,
        readAt: r.readAt,
        odometerKm: String(r.odometerKm),
        litres: r.litres === null ? "" : String(r.litres),
        cost: r.cost === null ? "" : String(r.cost),
        driver: r.driver,
      });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, existing.data, presetVan]);

  const save = useMutation({
    mutationFn: (body: Record<string, unknown>) =>
      id ? api<Reading>("PATCH", `/readings/${id}`, body) : api<Reading>("POST", "/readings", body),
    onSuccess: (r) => {
      queryClient.setQueryData(["reading", r.id], r);
      void queryClient.invalidateQueries({ queryKey: ["readings"] });
      void queryClient.invalidateQueries({ queryKey: ["vans"] });
      void queryClient.invalidateQueries({ queryKey: ["van"] });
      store.drop(key);
      navigate(`/ui/readings/${r.id}`);
    },
    onError: (e: Error) => setFormError(e.message),
  });

  if (id && existing.isPending) return <Busy />;
  if (id && existing.isError) return <ErrorAlert testId="readings-alert" message={existing.error.message} />;
  const d = store.drafts[key] ?? { ...emptyDraft, vanId: presetVan };
  const set = (patch: Partial<ReadingDraft>) => store.setDraft(key, { ...d, ...patch });
  const van = vans.data?.find((v) => v.id === d.vanId);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    setFormError(null);
    const [errs, body] = check(d, vans.data);
    setErrors(errs);
    if (body) save.mutate(body);
  };

  return (
    <Page title={id ? "Edit reading" : "New reading"}>
      <Paper variant="outlined" sx={{ p: 2, maxWidth: 560 }}>
        <Box component="form" noValidate onSubmit={submit}>
          <Stack spacing={2}>
            {formError && (
              <Alert severity="error" data-testid="readings-form-error" role="alert">
                {formError}
              </Alert>
            )}
            {vans.isError && <ErrorAlert testId="readings-alert" message={vans.error.message} />}
            <SelectField
              path={P}
              name="vanId"
              label="Van"
              value={d.vanId}
              onChange={(v) => set({ vanId: v })}
              options={(vans.data ?? []).map((v) => ({ value: v.id, text: v.plate }))}
              error={errors.vanId}
            />
            <Field
              path={P}
              name="readAt"
              label="Read at"
              value={d.readAt}
              onChange={(v) => set({ readAt: v })}
              error={errors.readAt}
              placeholder="2026-03-02T08:45:00+01:00"
              helper="Date and time with its zone."
            />
            <Field path={P} name="odometerKm" label="Odometer km" value={d.odometerKm} onChange={(v) => set({ odometerKm: v })} error={errors.odometerKm} />
            <Field
              path={P}
              name="litres"
              label="Litres"
              value={d.litres}
              onChange={(v) => set({ litres: v })}
              error={errors.litres}
              helper={
                van?.fuel === "electric"
                  ? "Electric van: no litres."
                  : van?.tankLitres != null
                    ? `Only if filled up; at most ${van.tankLitres}.`
                    : "Only if filled up."
              }
            />
            <Field path={P} name="cost" label="Cost" value={d.cost} onChange={(v) => set({ cost: v })} error={errors.cost} helper="Euros, 0 to 1000." />
            <Field path={P} name="driver" label="Driver" value={d.driver} onChange={(v) => set({ driver: v })} error={errors.driver} />
            <Stack direction="row" spacing={1}>
              <Button type="submit" variant="contained" data-testid="readings-submit" disabled={save.isPending}>
                {id ? "Save" : "Create"}
              </Button>
              <Button onClick={() => navigate(id ? `/ui/readings/${id}` : "/ui/readings")}>Cancel</Button>
            </Stack>
          </Stack>
        </Box>
      </Paper>
    </Page>
  );
}

/* ---------- detail ---------- */

export function ReadingDetail({ id }: { id: string }) {
  const q = useQuery({ queryKey: ["reading", id], queryFn: () => api<Reading>("GET", `/readings/${id}`) });
  const vans = useVans();
  const [confirm, setConfirm] = useState(false);
  const [alert, setAlert] = useState<string | null>(null);
  const del = useMutation({
    mutationFn: () => api<void>("DELETE", `/readings/${id}`),
    onSuccess: () => {
      setConfirm(false);
      queryClient.removeQueries({ queryKey: ["reading", id] });
      void queryClient.invalidateQueries({ queryKey: ["readings"] });
      void queryClient.invalidateQueries({ queryKey: ["vans"] });
      void queryClient.invalidateQueries({ queryKey: ["van"] });
      navigate("/ui/readings");
    },
    onError: (e: Error) => {
      setConfirm(false);
      setAlert(e.message);
    },
  });

  if (q.isPending || (vans.isPending && !vans.isError)) return <Busy />;
  if (q.isError) return <ErrorAlert testId="readings-alert" message={q.error.message} />;
  const r = q.data;
  const plate = vanName(vans.data, r.vanId);
  return (
    <Page
      title={`Reading of ${plate}`}
      actions={
        <>
          <Button variant="outlined" data-testid="readings-edit" onClick={() => navigate(`/ui/readings/${id}/edit`)}>
            Edit
          </Button>
          <Button variant="outlined" color="error" data-testid="readings-delete" onClick={() => setConfirm(true)}>
            Delete
          </Button>
        </>
      }
    >
      {alert && <ErrorAlert testId="readings-alert" message={alert} />}
      <DetailList
        path="readings"
        items={[
          ["Id", r.id],
          ["Van", plate],
          ["Read at", r.readAt],
          ["Odometer km", r.odometerKm],
          ["Litres", r.litres],
          ["Cost", r.cost],
          ["Driver", r.driver],
        ]}
      />
      <Typography variant="body2" color="text.secondary">
        Van: <RouterLink to={`/ui/vans/${r.vanId}`}>{plate}</RouterLink>
      </Typography>
      <ConfirmDelete
        path="readings"
        open={confirm}
        what="this reading"
        busy={del.isPending}
        onCancel={() => setConfirm(false)}
        onConfirm={() => del.mutate()}
      />
    </Page>
  );
}
