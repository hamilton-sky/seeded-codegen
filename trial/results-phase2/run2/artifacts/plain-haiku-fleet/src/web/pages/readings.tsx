import { useEffect, useMemo, useRef, useState, type ChangeEvent, type FormEvent } from "react";
import { Link as RouterLink, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { Alert, Box, Button, Paper, Stack, Table, TableBody, TableCell, TableHead, TableRow, Typography } from "@mui/material";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api, errorText, importReadingsCsv } from "../api";
import { type Page, type Reading, type Van } from "../types";
import {
  READING_FILTER_KEYS,
  emptyReadingFilters,
  filtersFrom,
  useReadingFilters,
  type ReadingFilterKey,
} from "../stores";
import { Banner, ConfirmDialog, Details, LoadingBlock, PageHeader, SelectControl, TextControl, txt } from "../ui";

const PAGE_SIZE = 50;

const FILTERS: { key: ReadingFilterKey; id: string; label: string }[] = [
  { key: "vanId", id: "readings-filter-vanId", label: "Van" },
  { key: "driver", id: "readings-filter-driver", label: "Driver" },
  { key: "readAt.gte", id: "readings-filter-readAt-min", label: "Read at from" },
  { key: "readAt.lt", id: "readings-filter-readAt-max", label: "Read at to" },
  { key: "odometerKm.gte", id: "readings-filter-odometerKm-min", label: "Odometer km from" },
  { key: "odometerKm.lte", id: "readings-filter-odometerKm-max", label: "Odometer km to" },
];

function useVanPlates() {
  const vans = useQuery({ queryKey: ["vans", "all"], queryFn: () => api<Van[]>("GET", "/vans") });
  const plates = useMemo(() => new Map((vans.data ?? []).map((van) => [van.id, van.plate])), [vans.data]);
  return { vans, plates };
}

export function ReadingRows({ rows, plates, showVan }: { rows: Reading[]; plates: Map<string, string>; showVan: boolean }) {
  return (
    <Paper variant="outlined" data-testid="readings-table" sx={{ overflowX: "auto" }}>
      <Table size="small">
        <TableHead>
          <TableRow>
            <TableCell>Read at</TableCell>
            {showVan ? <TableCell>Van</TableCell> : null}
            <TableCell>Odometer km</TableCell>
            <TableCell>Litres</TableCell>
            <TableCell>Cost</TableCell>
            <TableCell>Driver</TableCell>
          </TableRow>
        </TableHead>
        <TableBody>
          {rows.map((reading) => (
            <TableRow key={reading.id} data-testid={`readings-row-${reading.id}`} hover>
              <TableCell>
                <RouterLink to={`/readings/${reading.id}`}>{reading.readAt}</RouterLink>
              </TableCell>
              {showVan ? <TableCell>{plates.get(reading.vanId) ?? reading.vanId}</TableCell> : null}
              <TableCell>{reading.odometerKm}</TableCell>
              <TableCell>{txt(reading.litres)}</TableCell>
              <TableCell>{txt(reading.cost)}</TableCell>
              <TableCell>{reading.driver}</TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </Paper>
  );
}

export function ReadingsList() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [params, setParams] = useSearchParams();
  const filters = useReadingFilters();
  const { plates } = useVanPlates();
  const fileInput = useRef<HTMLInputElement>(null);
  const [notice, setNotice] = useState<{ ok: boolean; text: string } | null>(null);

  const urlKey = params.toString();
  useEffect(() => {
    filters.replace(filtersFrom(new URLSearchParams(urlKey)));
    // The URL is the source of truth for applied filters.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [urlKey]);

  const page = Math.max(1, Number(params.get("page") ?? "1") || 1);
  const offset = (page - 1) * PAGE_SIZE;
  const anyFilter = READING_FILTER_KEYS.some((key) => (params.get(key) ?? "") !== "");

  const list = useQuery({
    queryKey: ["readings", "list", urlKey],
    queryFn: () => {
      const query = new URLSearchParams();
      for (const key of READING_FILTER_KEYS) {
        const value = params.get(key);
        if (value) {
          query.set(key, value);
        }
      }
      query.set("limit", String(PAGE_SIZE));
      query.set("offset", String(offset));
      return api<Page<Reading>>("GET", `/readings?${query.toString()}`);
    },
  });

  function apply(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const next = new URLSearchParams();
    for (const key of READING_FILTER_KEYS) {
      const value = filters.values[key].trim();
      if (value) {
        next.set(key, value);
      }
    }
    setParams(next);
  }

  function clear() {
    filters.replace(emptyReadingFilters());
    setParams(new URLSearchParams());
  }

  function goToPage(target: number) {
    const next = new URLSearchParams(params);
    if (target <= 1) {
      next.delete("page");
    } else {
      next.set("page", String(target));
    }
    setParams(next);
  }

  async function onFile(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) {
      return;
    }
    try {
      const result = await importReadingsCsv(await file.text());
      setNotice({ ok: true, text: `Imported ${result.imported} readings.` });
      await queryClient.invalidateQueries({ queryKey: ["readings"] });
      await queryClient.invalidateQueries({ queryKey: ["vans"] });
    } catch (err) {
      setNotice({ ok: false, text: errorText(err) });
    }
  }

  const items = list.data?.items ?? [];
  const total = list.data?.total ?? 0;

  return (
    <Box>
      <PageHeader
        title="Readings"
        actions={
          <>
            <Button variant="outlined" data-testid="readings-import" onClick={() => fileInput.current?.click()}>
              Import CSV
            </Button>
            <Button variant="contained" data-testid="readings-new" onClick={() => navigate("/readings/new")}>
              New
            </Button>
            <input
              ref={fileInput}
              type="file"
              accept=".csv,text/csv"
              hidden
              data-testid="readings-import-file"
              onChange={onFile}
            />
          </>
        }
      />
      {notice ? (
        <Alert severity={notice.ok ? "success" : "error"} data-testid="readings-csv-notice" sx={{ mb: 2 }}>
          {notice.text}
        </Alert>
      ) : null}
      <Box component="form" role="search" onSubmit={apply} sx={{ display: "flex", gap: 1.5, alignItems: "flex-end", flexWrap: "wrap", mb: 2 }}>
        {FILTERS.map((filter) => (
          <TextControl
            key={filter.id}
            id={filter.id}
            label={filter.label}
            value={filters.values[filter.key]}
            onChange={(value) => filters.setValue(filter.key, value)}
          />
        ))}
        <Button type="submit" variant="outlined">
          Apply
        </Button>
        <Button data-testid="readings-clear-filters" onClick={clear}>
          Clear
        </Button>
      </Box>

      {list.isPending ? (
        <LoadingBlock />
      ) : list.isError ? (
        <Banner testId="readings-alert" message={errorText(list.error)} />
      ) : items.length === 0 ? (
        <Alert severity="info" data-testid="readings-empty">
          {anyFilter ? "No readings match these filters." : "No readings yet."}{" "}
          {anyFilter ? (
            <Button size="small" onClick={clear}>
              Clear filters
            </Button>
          ) : null}
        </Alert>
      ) : (
        <>
          <ReadingRows rows={items} plates={plates} showVan />
          <Stack direction="row" alignItems="center" spacing={2} data-testid="readings-pagination" sx={{ mt: 2 }}>
            <Button disabled={page <= 1} onClick={() => goToPage(page - 1)}>
              Previous
            </Button>
            <Typography className="pf-pagination-status" variant="body2">
              Page {page}
            </Typography>
            <Button disabled={offset + PAGE_SIZE >= total} onClick={() => goToPage(page + 1)}>
              Next
            </Button>
          </Stack>
        </>
      )}
    </Box>
  );
}

export function ReadingDetail() {
  const { id = "" } = useParams();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [confirming, setConfirming] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const { plates } = useVanPlates();

  const reading = useQuery({
    queryKey: ["readings", "one", id],
    queryFn: () => api<Reading>("GET", `/readings/${id}`),
  });

  const remove = useMutation({
    mutationFn: () => api<void>("DELETE", `/readings/${id}`),
    onSuccess: async () => {
      queryClient.removeQueries({ queryKey: ["readings", "one", id] });
      await queryClient.invalidateQueries({ queryKey: ["readings"] });
      await queryClient.invalidateQueries({ queryKey: ["vans"] });
      navigate("/readings");
    },
    onError: (err) => {
      setConfirming(false);
      setActionError(errorText(err));
    },
  });

  if (reading.isPending) {
    return <LoadingBlock />;
  }
  if (reading.isError) {
    return <Banner testId="readings-alert" message={errorText(reading.error)} />;
  }
  const r = reading.data;

  return (
    <Box>
      <PageHeader
        title={`Reading of ${r.readAt}`}
        actions={
          <>
            <Button variant="outlined" data-testid="readings-edit" onClick={() => navigate(`/readings/${id}/edit`)}>
              Edit
            </Button>
            <Button variant="outlined" color="error" data-testid="readings-delete" onClick={() => setConfirming(true)}>
              Delete
            </Button>
          </>
        }
      />
      {actionError ? <Banner testId="readings-alert" message={actionError} /> : null}
      <Details
        testId="readings-detail"
        rows={[
          ["Id", r.id],
          ["Van", plates.get(r.vanId) ?? r.vanId],
          ["Read at", r.readAt],
          ["Odometer km", String(r.odometerKm)],
          ["Litres", txt(r.litres)],
          ["Cost", txt(r.cost)],
          ["Driver", r.driver],
        ]}
      />
      <ConfirmDialog
        open={confirming}
        testId="readings-confirm-delete"
        busy={remove.isPending}
        onConfirm={() => remove.mutate()}
        onCancel={() => setConfirming(false)}
      />
    </Box>
  );
}

export function ReadingForm({ mode }: { mode: "new" | "edit" }) {
  const { id = "" } = useParams();
  const navigate = useNavigate();
  const existing = useQuery({
    queryKey: ["readings", "one", id],
    queryFn: () => api<Reading>("GET", `/readings/${id}`),
    enabled: mode === "edit",
  });
  const { vans, plates } = useVanPlates();

  if (mode === "edit" && existing.isPending) {
    return <LoadingBlock />;
  }
  if (mode === "edit" && existing.isError) {
    return <Banner testId="readings-alert" message={errorText(existing.error)} />;
  }
  return (
    <ReadingFormBody
      key={mode === "edit" ? id : "new"}
      mode={mode}
      initial={mode === "edit" ? existing.data : undefined}
      vanOptions={(vans.data ?? []).map((van) => ({ value: van.id, label: plates.get(van.id) ?? van.plate }))}
      onCancel={() => navigate(-1)}
    />
  );
}

function ReadingFormBody({
  mode,
  initial,
  vanOptions,
  onCancel,
}: {
  mode: "new" | "edit";
  initial?: Reading;
  vanOptions: { value: string; label: string }[];
  onCancel: () => void;
}) {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const [vanId, setVanId] = useState(initial?.vanId ?? "");
  const [readAt, setReadAt] = useState(initial?.readAt ?? "");
  const [odometer, setOdometer] = useState(initial ? String(initial.odometerKm) : "");
  const [litres, setLitres] = useState(initial?.litres == null ? "" : String(initial.litres));
  const [cost, setCost] = useState(initial?.cost == null ? "" : String(initial.cost));
  const [driver, setDriver] = useState(initial?.driver ?? "");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);

  const save = useMutation({
    mutationFn: (body: object) =>
      mode === "new" ? api<Reading>("POST", "/readings", body) : api<Reading>("PATCH", `/readings/${initial?.id}`, body),
    onSuccess: async (reading) => {
      await queryClient.invalidateQueries({ queryKey: ["readings"] });
      await queryClient.invalidateQueries({ queryKey: ["vans"] });
      navigate(`/readings/${reading.id}`);
    },
    onError: (err) => setFormError(errorText(err)),
  });

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const found: Record<string, string> = {};
    if (!vanId) {
      found.vanId = "Choose a van";
    }
    if (!readAt.trim()) {
      found.readAt = "Enter the time with its zone, like 2026-03-02T07:45:00Z";
    }
    if (!/^\d+$/.test(odometer.trim()) || Number(odometer) > 2000000) {
      found.odometerKm = "Enter whole kilometres, 0 to 2000000";
    }
    if (litres.trim() !== "" && (!/^\d+(\.\d+)?$/.test(litres.trim()) || Number(litres) <= 0)) {
      found.litres = "Enter litres, more than zero";
    }
    if (cost.trim() !== "" && (!/^\d+(\.\d+)?$/.test(cost.trim()) || Number(cost) > 1000)) {
      found.cost = "Enter euros, 0 to 1000";
    }
    if (driver.length < 2 || driver.length > 80) {
      found.driver = "Use 2 to 80 characters";
    }
    setErrors(found);
    setFormError(null);
    if (Object.keys(found).length > 0) {
      return;
    }
    save.mutate({
      vanId,
      readAt: readAt.trim(),
      odometerKm: Number(odometer),
      litres: litres.trim() === "" ? null : Number(litres),
      cost: cost.trim() === "" ? null : Number(cost),
      driver,
    });
  }

  return (
    <Box component="form" onSubmit={submit} noValidate>
      <PageHeader title={mode === "new" ? "New reading" : "Edit reading"} actions={<Button onClick={onCancel}>Cancel</Button>} />
      {formError ? <Banner testId="readings-form-error" message={formError} /> : null}
      <Stack spacing={2} sx={{ maxWidth: 520 }}>
        <SelectControl id="readings-field-vanId" label="Van" value={vanId} onChange={setVanId} options={vanOptions} error={errors.vanId} />
        <TextControl id="readings-field-readAt" label="Read at" value={readAt} onChange={setReadAt} error={errors.readAt} />
        <TextControl id="readings-field-odometerKm" label="Odometer km" value={odometer} onChange={setOdometer} error={errors.odometerKm} />
        <TextControl id="readings-field-litres" label="Litres" value={litres} onChange={setLitres} error={errors.litres} />
        <TextControl id="readings-field-cost" label="Cost" value={cost} onChange={setCost} error={errors.cost} />
        <TextControl id="readings-field-driver" label="Driver" value={driver} onChange={setDriver} error={errors.driver} />
        <Stack direction="row" spacing={1}>
          <Button type="submit" variant="contained" data-testid="readings-submit" disabled={save.isPending}>
            {mode === "new" ? "Create" : "Save"}
          </Button>
        </Stack>
      </Stack>
    </Box>
  );
}
