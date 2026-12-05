import { useState, type ChangeEvent, type FormEvent } from "react";
import { create } from "zustand";
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import Alert from "@mui/material/Alert";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Paper from "@mui/material/Paper";
import Table from "@mui/material/Table";
import TableBody from "@mui/material/TableBody";
import TableCell from "@mui/material/TableCell";
import TableContainer from "@mui/material/TableContainer";
import TableHead from "@mui/material/TableHead";
import TableRow from "@mui/material/TableRow";
import Typography from "@mui/material/Typography";
import { api, show, type Page, type Reading, type Van } from "./api";
import {
  Busy,
  Row,
  ConfirmDelete,
  createDraftStore,
  DescriptionList,
  ErrorAlert,
  INT_RE,
  NUMBER_RE,
  PageHeader,
  SelectInput,
  Surface,
  TextInput,
  type Draft,
} from "./components";
import { Link, navigate, onLinkClick, useRoute } from "./router";
import { useVans } from "./vans";

export const PAGE_SIZE = 10;

function useVanMap(): Map<string, Van> {
  const vans = useVans();
  return new Map((vans.data ?? []).map((v) => [v.id, v]));
}

/* ---------- shared table ---------- */

export function ReadingsTable({ rows, hideVan = false }: { rows: Reading[]; hideVan?: boolean }) {
  const vans = useVanMap();
  const headers = [...(hideVan ? [] : ["Van"]), "Read at", "Odometer km", "Litres", "Cost", "Driver"];
  return (
    <TableContainer component={Paper} variant="outlined" data-testid="readings-table">
      <Table size="small">
        <TableHead>
          <TableRow>
            {headers.map((h) => (
              <TableCell key={h}>{h}</TableCell>
            ))}
          </TableRow>
        </TableHead>
        <TableBody>
          {rows.map((r) => {
            const link = <Link to={`/ui/readings/${r.id}`}>{hideVan ? r.readAt : (vans.get(r.vanId)?.plate ?? r.vanId)}</Link>;
            return (
              <TableRow key={r.id} data-testid={`readings-row-${r.id}`} hover>
                {!hideVan && <TableCell>{link}</TableCell>}
                <TableCell>{hideVan ? link : r.readAt}</TableCell>
                <TableCell>{show(r.odometerKm)}</TableCell>
                <TableCell>{show(r.litres)}</TableCell>
                <TableCell>{show(r.cost)}</TableCell>
                <TableCell>{r.driver}</TableCell>
              </TableRow>
            );
          })}
        </TableBody>
      </Table>
    </TableContainer>
  );
}

/* ---------- list ---------- */

interface Filters {
  vanId: string;
  driver: string;
  readAtMin: string;
  readAtMax: string;
  odoMin: string;
  odoMax: string;
}

const NO_FILTERS: Filters = { vanId: "", driver: "", readAtMin: "", readAtMax: "", odoMin: "", odoMax: "" };

interface ReadingListState {
  draft: Filters;
  applied: Filters;
  notice: { ok: boolean; text: string } | null;
  setDraft: (field: keyof Filters, value: string) => void;
  apply: () => void;
  clear: () => void;
  setNotice: (n: { ok: boolean; text: string } | null) => void;
}

const useReadingListStore = create<ReadingListState>((set) => ({
  draft: NO_FILTERS,
  applied: NO_FILTERS,
  notice: null,
  setDraft: (field, value) => set((s) => ({ draft: { ...s.draft, [field]: value } })),
  apply: () => set((s) => ({ applied: { ...s.draft } })),
  clear: () => set({ draft: NO_FILTERS, applied: NO_FILTERS }),
  setNotice: (notice) => set({ notice }),
}));

function csvCell(v: unknown): string {
  const s = show(v);
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function ReadingsList() {
  const qc = useQueryClient();
  const { query } = useRoute();
  const page = Math.max(1, Number.parseInt(query.get("page") ?? "1", 10) || 1);
  const { draft, applied, notice, setDraft, apply, clear, setNotice } = useReadingListStore();
  const vans = useVans();
  const vanMap = useVanMap();

  const params = new URLSearchParams();
  if (applied.vanId.trim()) {
    const v = applied.vanId.trim();
    const byPlate = (vans.data ?? []).find((x) => x.plate === v.toUpperCase());
    params.set("vanId", byPlate ? byPlate.id : v);
  }
  if (applied.driver.trim()) params.set("driver", applied.driver.trim());
  if (applied.readAtMin.trim()) params.set("readAt.gte", applied.readAtMin.trim());
  if (applied.readAtMax.trim()) params.set("readAt.lt", applied.readAtMax.trim());
  if (applied.odoMin.trim()) params.set("odometerKm.gte", applied.odoMin.trim());
  if (applied.odoMax.trim()) params.set("odometerKm.lte", applied.odoMax.trim());
  params.set("limit", String(PAGE_SIZE));
  params.set("offset", String((page - 1) * PAGE_SIZE));
  const qs = params.toString();

  const q = useQuery({
    queryKey: ["readings", qs],
    queryFn: () => api<Page<Reading>>("GET", `/readings?${qs}`),
    placeholderData: keepPreviousData,
  });

  const filtered = Object.values(applied).some((v) => v.trim() !== "");
  const goPage = (n: number) => navigate(n <= 1 ? "/ui/readings" : `/ui/readings?page=${n}`);
  const submit = (e: FormEvent) => {
    e.preventDefault();
    apply();
    if (page !== 1) goPage(1);
  };
  const clearAll = () => {
    clear();
    if (page !== 1) goPage(1);
  };

  const importCsv = useMutation({
    mutationFn: (text: string) => api<{ imported: number }>("POST", "/readings/import", text, "text/csv"),
    onSuccess: (r) => {
      setNotice({ ok: true, text: `Imported ${r.imported} reading${r.imported === 1 ? "" : "s"}.` });
      void qc.invalidateQueries();
    },
    onError: (e) => setNotice({ ok: false, text: `Nothing was imported: ${e.message}` }),
  });
  const onFile = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    setNotice(null);
    importCsv.mutate(await file.text());
  };
  const exportCsv = () => {
    const lines = ["plate,readAt,odometerKm,litres,cost,driver"];
    for (const r of q.data?.items ?? []) {
      lines.push(
        [vanMap.get(r.vanId)?.plate ?? r.vanId, r.readAt, r.odometerKm, r.litres, r.cost, r.driver].map(csvCell).join(","),
      );
    }
    const url = URL.createObjectURL(new Blob([lines.join("\n") + "\n"], { type: "text/csv" }));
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

  return (
    <>
      <PageHeader
        title="Readings"
        actions={
          <>
            <Button variant="outlined" data-testid="readings-export" onClick={exportCsv} disabled={!q.data}>
              Export CSV
            </Button>
            <Button variant="outlined" component="label" data-testid="readings-import" disabled={importCsv.isPending}>
              Import CSV
              <input type="file" accept=".csv,text/csv" hidden onChange={(e) => void onFile(e)} />
            </Button>
            <Button
              variant="contained"
              data-testid="readings-new"
              href="/ui/readings/new"
              onClick={onLinkClick("/ui/readings/new")}
            >
              New
            </Button>
          </>
        }
      />
      {notice && (
        <Alert
          severity={notice.ok ? "success" : "error"}
          data-testid="readings-csv-notice"
          onClose={() => setNotice(null)}
          sx={{ mb: 2 }}
        >
          {notice.text}
        </Alert>
      )}
      <Surface>
        <Box
          component="form"
          onSubmit={submit}
          sx={{ display: "grid", gap: 1.5, gridTemplateColumns: { xs: "1fr", sm: "repeat(2, 1fr)", md: "repeat(3, 1fr)" } }}
        >
          <TextInput id="readings-filter-vanId" label="Van" value={draft.vanId} onChange={(v) => setDraft("vanId", v)} />
          <TextInput id="readings-filter-driver" label="Driver" value={draft.driver} onChange={(v) => setDraft("driver", v)} />
          <Box />
          <TextInput
            id="readings-filter-readAt-min"
            label="Read at from"
            value={draft.readAtMin}
            onChange={(v) => setDraft("readAtMin", v)}
          />
          <TextInput
            id="readings-filter-readAt-max"
            label="Read at to"
            value={draft.readAtMax}
            onChange={(v) => setDraft("readAtMax", v)}
          />
          <Box />
          <TextInput
            id="readings-filter-odometerKm-min"
            label="Odometer km from"
            value={draft.odoMin}
            onChange={(v) => setDraft("odoMin", v)}
          />
          <TextInput
            id="readings-filter-odometerKm-max"
            label="Odometer km to"
            value={draft.odoMax}
            onChange={(v) => setDraft("odoMax", v)}
          />
          <Row alignItems="flex-start">
            <Button type="submit" variant="outlined">
              Apply
            </Button>
            <Button type="button" data-testid="readings-clear-filters" onClick={clearAll}>
              Clear
            </Button>
          </Row>
        </Box>
      </Surface>
      {q.isPending || vans.isPending ? (
        <Busy />
      ) : q.isError ? (
        <ErrorAlert testId="readings-alert" message={q.error.message} />
      ) : q.data.items.length === 0 ? (
        <Alert
          severity="info"
          data-testid="readings-empty"
          action={filtered ? <Button onClick={clearAll}>Clear filters</Button> : undefined}
        >
          {filtered ? "No readings match these filters." : page > 1 ? "This page is empty." : "No readings yet."}
        </Alert>
      ) : (
        <ReadingsTable rows={q.data.items} />
      )}
      {!q.isPending && !q.isError && (
        <Row
          alignItems="center"
          justifyContent="center"
          gap={2}
          sx={{ mt: 2 }}
          data-testid="readings-pagination"
          component="nav"
          aria-label="Pagination"
        >
          <Button size="small" variant="outlined" disabled={page <= 1} onClick={() => goPage(page - 1)}>
            Previous
          </Button>
          <Typography className="pf-pagination-status" aria-live="polite" variant="body2">
            Page {page}
          </Typography>
          <Typography variant="body2" color="text.secondary">
            {total} reading{total === 1 ? "" : "s"}, {pages} page{pages === 1 ? "" : "s"}
          </Typography>
          <Button size="small" variant="outlined" disabled={page >= pages} onClick={() => goPage(page + 1)}>
            Next
          </Button>
        </Row>
      )}
    </>
  );
}

/* ---------- detail ---------- */

export function ReadingDetail({ id }: { id: string }) {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ["reading", id], queryFn: () => api<Reading>("GET", `/readings/${id}`) });
  const vansQuery = useVans();
  const vans = useVanMap();
  const [confirm, setConfirm] = useState(false);
  const [alert, setAlert] = useState<string | null>(null);
  const del = useMutation({
    mutationFn: () => api<void>("DELETE", `/readings/${id}`),
    onSuccess: () => {
      setConfirm(false);
      navigate("/ui/readings");
      qc.removeQueries({ queryKey: ["reading", id] });
      void qc.invalidateQueries();
    },
    onError: (e) => {
      setConfirm(false);
      setAlert(e.message);
    },
  });

  if (q.isPending || vansQuery.isPending) return <Busy rows={6} />;
  if (q.isError) return <ErrorAlert testId="readings-alert" message={q.error.message} />;
  const r = q.data;
  const van = vans.get(r.vanId);
  return (
    <>
      <PageHeader
        title={`Reading of ${van?.plate ?? "van"}`}
        actions={
          <>
            <Button
              variant="outlined"
              data-testid="readings-edit"
              href={`/ui/readings/${id}/edit`}
              onClick={onLinkClick(`/ui/readings/${id}/edit`)}
            >
              Edit
            </Button>
            <Button variant="outlined" color="error" data-testid="readings-delete" onClick={() => setConfirm(true)}>
              Delete
            </Button>
          </>
        }
      />
      {alert && <ErrorAlert testId="readings-alert" message={alert} />}
      <Surface>
        <DescriptionList
          testId="readings-detail"
          pairs={[
            ["Id", r.id],
            ["Van", <Link to={`/ui/vans/${r.vanId}`}>{van?.plate ?? r.vanId}</Link>],
            ["Read at", r.readAt],
            ["Odometer km", show(r.odometerKm)],
            ["Litres", show(r.litres)],
            ["Cost", show(r.cost)],
            ["Driver", r.driver],
          ]}
        />
      </Surface>
      <ConfirmDelete
        open={confirm}
        title="Delete this reading?"
        testId="readings-confirm-delete"
        busy={del.isPending}
        onCancel={() => setConfirm(false)}
        onConfirm={() => del.mutate()}
      />
    </>
  );
}

/* ---------- form ---------- */

const useReadingDrafts = createDraftStore();

const ZONED_RE = /^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:?\d{2})$/i;

function readingToDraft(r: Reading | undefined, vanId: string): Draft {
  return {
    vanId: r?.vanId ?? vanId,
    readAt: r?.readAt ?? "",
    odometerKm: r ? String(r.odometerKm) : "",
    litres: r?.litres == null ? "" : String(r.litres),
    cost: r?.cost == null ? "" : String(r.cost),
    driver: r?.driver ?? "",
  };
}

function validateReading(d: Draft): Record<string, string> {
  const e: Record<string, string> = {};
  if (!d.vanId) e.vanId = "Van is required.";
  const t = d.readAt.trim();
  if (!t) e.readAt = "Read at is required.";
  else if (!ZONED_RE.test(t) || Number.isNaN(Date.parse(t)))
    e.readAt = "Read at must be a date and time with a time zone, like 2026-03-02T07:45:00Z.";
  else if (Date.parse(t) > Date.now()) e.readAt = "Read at can't be in the future.";
  const o = d.odometerKm.trim();
  if (!o) e.odometerKm = "Odometer km is required.";
  else if (!INT_RE.test(o)) e.odometerKm = "Odometer km must be a whole number.";
  else if (Number(o) < 0 || Number(o) > 2_000_000) e.odometerKm = "Odometer km must be between 0 and 2000000.";
  const l = d.litres.trim();
  if (l) {
    if (!NUMBER_RE.test(l)) e.litres = "Litres must be a number.";
    else if (Number(l) <= 0) e.litres = "Litres must be more than 0.";
  }
  const c = d.cost.trim();
  if (c) {
    if (!NUMBER_RE.test(c)) e.cost = "Cost must be a number.";
    else if (Number(c) < 0 || Number(c) > 1000) e.cost = "Cost must be between 0 and 1000.";
    else if (!/^-?\d+(\.\d{1,2})?$/.test(c)) e.cost = "Cost must be in whole cents.";
  }
  const dr = d.driver.trim();
  if (!dr) e.driver = "Driver is required.";
  else if (d.driver.length < 2 || d.driver.length > 80) e.driver = "Driver must be 2 to 80 characters.";
  return e;
}

export function ReadingForm({ id }: { id?: string }) {
  const qc = useQueryClient();
  const { query } = useRoute();
  const vans = useVans();
  const existing = useQuery({
    queryKey: ["reading", id],
    queryFn: () => api<Reading>("GET", `/readings/${id}`),
    enabled: Boolean(id),
  });
  const key = id ?? "new";
  const draft = useReadingDrafts((s) => s.drafts[key]);
  const setField = useReadingDrafts((s) => s.setField);
  const clearDraft = useReadingDrafts((s) => s.clear);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);

  const save = useMutation({
    mutationFn: (body: object) =>
      id ? api<Reading>("PATCH", `/readings/${id}`, body) : api<Reading>("POST", "/readings", body),
    onSuccess: (r) => {
      qc.setQueryData(["reading", r.id], r);
      void qc.invalidateQueries({ predicate: (qq) => qq.queryKey[0] !== "reading" });
      clearDraft(key);
      navigate(`/ui/readings/${r.id}`);
    },
    onError: (e) => setFormError(e.message),
  });

  if ((id && existing.isPending) || vans.isPending) return <Busy rows={6} />;
  if (id && existing.isError) return <ErrorAlert testId="readings-alert" message={existing.error.message} />;
  const base = readingToDraft(existing.data, query.get("vanId") ?? "");
  const values = draft ?? base;
  const set = (field: string) => (value: string) => setField(key, base, field, value);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    setFormError(null);
    const errs = validateReading(values);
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

  const back = id ? `/ui/readings/${id}` : "/ui/readings";
  return (
    <>
      <PageHeader title={id ? "Edit reading" : "New reading"} />
      <Surface>
        <Box component="form" noValidate onSubmit={submit} sx={{ display: "grid", gap: 2, maxWidth: 520 }}>
          {formError && <ErrorAlert testId="readings-form-error" message={formError} />}
          <SelectInput
            id="readings-field-vanId"
            label="Van"
            value={values.vanId}
            onChange={set("vanId")}
            error={errors.vanId}
            options={(vans.data ?? []).map((v) => ({ value: v.id, label: v.plate }))}
          />
          <Row alignItems="flex-start">
            <Box sx={{ flex: 1 }}>
              <TextInput
                id="readings-field-readAt"
                label="Read at"
                value={values.readAt}
                onChange={set("readAt")}
                error={errors.readAt}
              />
            </Box>
            <Button
              type="button"
              onClick={() => set("readAt")(new Date().toISOString().replace(/\.\d{3}Z$/, "Z"))}
              sx={{ mt: 0.25 }}
            >
              Now
            </Button>
          </Row>
          <TextInput
            id="readings-field-odometerKm"
            label="Odometer km"
            value={values.odometerKm}
            onChange={set("odometerKm")}
            error={errors.odometerKm}
          />
          <TextInput id="readings-field-litres" label="Litres" value={values.litres} onChange={set("litres")} error={errors.litres} />
          <TextInput id="readings-field-cost" label="Cost" value={values.cost} onChange={set("cost")} error={errors.cost} />
          <TextInput id="readings-field-driver" label="Driver" value={values.driver} onChange={set("driver")} error={errors.driver} />
          <Row>
            <Button type="submit" variant="contained" data-testid="readings-submit" disabled={save.isPending}>
              {id ? "Save" : "Create"}
            </Button>
            <Button href={back} onClick={onLinkClick(back)}>
              Cancel
            </Button>
          </Row>
        </Box>
      </Surface>
    </>
  );
}
