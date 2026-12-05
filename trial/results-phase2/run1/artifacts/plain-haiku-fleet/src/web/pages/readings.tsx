import {
  Button,
  Link,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  Typography,
} from "@mui/material";
import { useEffect, useState, type ChangeEvent, type FormEvent } from "react";
import { Link as RouterLink, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { fmt, importReadings, messageOf, request, type Reading, type ReadingBody } from "../api";
import { useChange, useReading, useReadings, useVans } from "../hooks";
import { FILTER_KEYS, NO_FILTERS, filtersFrom, useReadingDraft, type ReadingFilters } from "../stores";
import { ConfirmDialog, Details, Empty, Field, Loading, Page, PageAlert, Pager, SelectField } from "../ui";

const PAGE_SIZE = 50;
const ISO_TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:\d{2})$/;

function usePlateOf() {
  const vans = useVans("");
  return (vanId: string) => vans.data?.find((van) => van.id === vanId)?.plate ?? "";
}

export function ReadingTable({
  readings,
  plateOf,
  hideVan = false,
}: {
  readings: Reading[];
  plateOf: (vanId: string) => string;
  hideVan?: boolean;
}) {
  return (
    <TableContainer>
      <Table size="small" data-testid="readings-table">
        <TableHead>
          <TableRow>
            <TableCell>Read at</TableCell>
            {hideVan ? null : <TableCell>Van</TableCell>}
            <TableCell>Odometer km</TableCell>
            <TableCell>Litres</TableCell>
            <TableCell>Cost</TableCell>
            <TableCell>Driver</TableCell>
          </TableRow>
        </TableHead>
        <TableBody>
          {readings.map((reading) => (
            <TableRow key={reading.id} data-testid={`readings-row-${reading.id}`} hover>
              <TableCell>
                <Link component={RouterLink} to={`/readings/${reading.id}`}>
                  {reading.readAt}
                </Link>
              </TableCell>
              {hideVan ? null : <TableCell>{plateOf(reading.vanId)}</TableCell>}
              <TableCell>{reading.odometerKm}</TableCell>
              <TableCell>{fmt(reading.litres)}</TableCell>
              <TableCell>{fmt(reading.cost)}</TableCell>
              <TableCell>{reading.driver}</TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </TableContainer>
  );
}

function readingsQuery(filters: ReadingFilters, page: number): string {
  const query = new URLSearchParams();
  for (const key of FILTER_KEYS) {
    if (filters[key]) {
      query.set(key, filters[key]);
    }
  }
  query.set("limit", String(PAGE_SIZE));
  query.set("offset", String((page - 1) * PAGE_SIZE));
  return query.toString();
}

function csvCell(value: string): string {
  return /[",\n]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value;
}

export function ReadingsList() {
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const applied = filtersFrom(params);
  const page = Math.max(1, Number.parseInt(params.get("page") ?? "1", 10) || 1);
  const draft = useReadingDraft((state) => state.draft);
  const patch = useReadingDraft((state) => state.patch);
  const reset = useReadingDraft((state) => state.reset);
  const search = params.toString();
  useEffect(() => {
    reset(filtersFrom(new URLSearchParams(search)));
  }, [search, reset]);

  const plateOf = usePlateOf();
  const readings = useReadings(readingsQuery(applied, page));
  const hasFilters = FILTER_KEYS.some((key) => applied[key] !== "");
  const pageCount = Math.max(1, Math.ceil((readings.data?.total ?? 0) / PAGE_SIZE));

  const [notice, setNotice] = useState<string | null>(null);
  const [importError, setImportError] = useState<string | null>(null);
  const importCsv = useChange((text: string) => importReadings(text));

  const onFile = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) {
      return;
    }
    void file.text().then((text) =>
      importCsv.mutate(text, {
        onSuccess: (result) => {
          setImportError(null);
          setNotice(`Imported ${result.imported} readings.`);
        },
        onError: (error) => {
          setNotice(null);
          setImportError(messageOf(error));
        },
      }),
    );
  };

  const exportCsv = () => {
    const lines = ["plate,readAt,odometerKm,litres,cost,driver"];
    for (const reading of readings.data?.items ?? []) {
      const cells = [
        plateOf(reading.vanId),
        reading.readAt,
        String(reading.odometerKm),
        fmt(reading.litres),
        fmt(reading.cost),
        reading.driver,
      ];
      lines.push(cells.map(csvCell).join(","));
    }
    const url = URL.createObjectURL(new Blob([`${lines.join("\n")}\n`], { type: "text/csv" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = "readings.csv";
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const apply = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const next = new URLSearchParams();
    for (const key of FILTER_KEYS) {
      const value = draft[key].trim();
      if (value) {
        next.set(key, value);
      }
    }
    setParams(next);
  };
  const clear = () => {
    reset(NO_FILTERS);
    setParams(new URLSearchParams());
  };
  const goToPage = (target: number) => {
    const next = new URLSearchParams(params);
    next.set("page", String(target));
    setParams(next);
  };

  return (
    <Page
      title="Readings"
      actions={
        <>
          <Button variant="contained" data-testid="readings-new" onClick={() => navigate("/readings/new")}>
            New
          </Button>
          <Button component="label" variant="outlined" data-testid="readings-import">
            Import CSV
            <input type="file" accept=".csv,text/csv" hidden onChange={onFile} />
          </Button>
          <Button variant="outlined" data-testid="readings-export" onClick={exportCsv}>
            Export CSV
          </Button>
        </>
      }
    >
      <form className="inline-form" onSubmit={apply}>
        <Field id="readings-filter-vanId" label="Van" value={draft.vanId} onChange={(value) => patch({ vanId: value })} />
        <Field id="readings-filter-driver" label="Driver" value={draft.driver} onChange={(value) => patch({ driver: value })} />
        <Field
          id="readings-filter-readAt-min"
          label="Read at from"
          value={draft["readAt.gte"]}
          onChange={(value) => patch({ "readAt.gte": value })}
          placeholder="2026-03-01T00:00:00Z"
        />
        <Field
          id="readings-filter-readAt-max"
          label="Read at to"
          value={draft["readAt.lt"]}
          onChange={(value) => patch({ "readAt.lt": value })}
          placeholder="2026-04-01T00:00:00Z"
        />
        <Field
          id="readings-filter-odometerKm-min"
          label="Odometer km from"
          value={draft["odometerKm.gte"]}
          onChange={(value) => patch({ "odometerKm.gte": value })}
        />
        <Field
          id="readings-filter-odometerKm-max"
          label="Odometer km to"
          value={draft["odometerKm.lte"]}
          onChange={(value) => patch({ "odometerKm.lte": value })}
        />
        <Button type="submit" variant="outlined">
          Apply
        </Button>
        <Button type="button" data-testid="readings-clear-filters" onClick={clear}>
          Clear
        </Button>
      </form>

      {notice ? (
        <Typography data-testid="readings-csv-notice" variant="body2" sx={{ mb: 1 }}>
          {notice}
        </Typography>
      ) : null}
      {importError ? <PageAlert testid="readings-alert" message={importError} /> : null}
      {readings.isPending ? <Loading /> : null}
      {readings.isError ? <PageAlert testid="readings-alert" message={messageOf(readings.error)} /> : null}
      {readings.data && readings.data.items.length === 0 ? (
        <Empty
          testid="readings-empty"
          message={hasFilters ? "No readings match these filters." : "No readings yet."}
          onClear={hasFilters ? clear : undefined}
        />
      ) : null}
      {readings.data && readings.data.items.length > 0 ? (
        <ReadingTable readings={readings.data.items} plateOf={plateOf} />
      ) : null}
      {readings.data ? (
        <Pager testid="readings-pagination" page={page} pageCount={pageCount} onPage={goToPage} />
      ) : null}
    </Page>
  );
}

function ReadingFormBody({ initial }: { initial: Reading | undefined }) {
  const navigate = useNavigate();
  const vans = useVans("");
  const [vanId, setVanId] = useState(initial?.vanId ?? "");
  const [readAt, setReadAt] = useState(initial?.readAt ?? "");
  const [odometer, setOdometer] = useState(initial ? String(initial.odometerKm) : "");
  const [litres, setLitres] = useState(initial?.litres == null ? "" : String(initial.litres));
  const [cost, setCost] = useState(initial?.cost == null ? "" : String(initial.cost));
  const [driver, setDriver] = useState(initial?.driver ?? "");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const save = useChange((body: ReadingBody) =>
    initial
      ? request<Reading>("PATCH", `/readings/${initial.id}`, body)
      : request<Reading>("POST", "/readings", body),
  );

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setFormError(null);
    const when = readAt.trim();
    const odo = odometer.trim();
    const litre = litres.trim();
    const money = cost.trim();
    const found: Record<string, string> = {};
    if (!vanId) {
      found.vanId = "Choose a van";
    }
    if (!ISO_TIME.test(when)) {
      found.readAt = "Use a time with a zone, like 2026-03-02T07:45:00Z";
    } else if (Date.parse(when) > Date.now()) {
      found.readAt = "The time is in the future";
    }
    if (!/^\d+$/.test(odo) || Number(odo) > 2000000) {
      found.odometerKm = "Whole kilometres from 0 to 2000000";
    }
    if (litre !== "" && (!/^\d+(\.\d+)?$/.test(litre) || Number(litre) <= 0)) {
      found.litres = "More than zero, or leave empty";
    }
    if (money !== "" && (!/^\d+(\.\d{1,2})?$/.test(money) || Number(money) > 1000)) {
      found.cost = "Euros from 0 to 1000, in whole cents";
    }
    if (driver.length < 2 || driver.length > 80) {
      found.driver = "Driver must be 2 to 80 characters";
    }
    setErrors(found);
    if (Object.keys(found).length > 0) {
      return;
    }
    const body: ReadingBody = {
      vanId,
      readAt: when,
      odometerKm: Number(odo),
      litres: litre === "" ? null : Number(litre),
      cost: money === "" ? null : Number(money),
      driver,
    };
    save.mutate(body, {
      onSuccess: (saved) => navigate(`/readings/${saved.id}`),
      onError: (error) => setFormError(messageOf(error)),
    });
  };

  return (
    <Page title={initial ? "Edit reading" : "New reading"}>
      <form className="form-stack" onSubmit={submit}>
        <SelectField
          id="readings-field-vanId"
          label="Van"
          value={vanId}
          onChange={setVanId}
          error={errors.vanId}
          options={(vans.data ?? []).map((van) => ({ value: van.id, label: van.plate }))}
        />
        <Field
          id="readings-field-readAt"
          label="Read at"
          value={readAt}
          onChange={setReadAt}
          error={errors.readAt}
          placeholder="2026-03-02T07:45:00Z"
        />
        <Field
          id="readings-field-odometerKm"
          label="Odometer km"
          value={odometer}
          onChange={setOdometer}
          error={errors.odometerKm}
        />
        <Field
          id="readings-field-litres"
          label="Litres"
          value={litres}
          onChange={setLitres}
          error={errors.litres}
          helper="Only when the driver filled up"
        />
        <Field
          id="readings-field-cost"
          label="Cost"
          value={cost}
          onChange={setCost}
          error={errors.cost}
          helper="Euros, only when the driver filled up"
        />
        <Field id="readings-field-driver" label="Driver" value={driver} onChange={setDriver} error={errors.driver} />
        {formError ? <PageAlert testid="readings-form-error" message={formError} /> : null}
        <div className="actions">
          <Button type="submit" variant="contained" data-testid="readings-submit" disabled={save.isPending}>
            {initial ? "Save" : "Create"}
          </Button>
          <Button type="button" onClick={() => navigate(-1)}>
            Cancel
          </Button>
        </div>
      </form>
    </Page>
  );
}

export function ReadingForm() {
  const { id } = useParams();
  const reading = useReading(id ?? "");
  const title = id === undefined ? "New reading" : "Edit reading";
  if (id !== undefined && reading.isPending) {
    return (
      <Page title={title}>
        <Loading />
      </Page>
    );
  }
  if (id !== undefined && reading.isError) {
    return (
      <Page title={title}>
        <PageAlert testid="readings-alert" message={messageOf(reading.error)} />
      </Page>
    );
  }
  return <ReadingFormBody key={reading.data?.id ?? "new"} initial={reading.data} />;
}

export function ReadingDetail() {
  const { id = "" } = useParams();
  const navigate = useNavigate();
  const reading = useReading(id);
  const plateOf = usePlateOf();
  const remove = useChange((readingId: string) => request<void>("DELETE", `/readings/${readingId}`));
  const [confirming, setConfirming] = useState(false);
  const [refused, setRefused] = useState<string | null>(null);
  const shownError = reading.isError ? messageOf(reading.error) : refused;

  const onDelete = () =>
    remove.mutate(id, {
      onSuccess: () => navigate("/readings"),
      onError: (error) => {
        setConfirming(false);
        setRefused(messageOf(error));
      },
    });

  return (
    <Page
      title="Reading"
      actions={
        reading.data ? (
          <>
            <Button variant="outlined" data-testid="readings-edit" onClick={() => navigate(`/readings/${id}/edit`)}>
              Edit
            </Button>
            <Button color="error" data-testid="readings-delete" onClick={() => setConfirming(true)}>
              Delete
            </Button>
          </>
        ) : null
      }
    >
      {reading.isPending ? <Loading /> : null}
      {shownError ? <PageAlert testid="readings-alert" message={shownError} /> : null}
      {reading.data ? (
        <Details
          testid="readings-detail"
          rows={[
            ["Id", reading.data.id],
            ["Van", plateOf(reading.data.vanId)],
            ["Read at", reading.data.readAt],
            ["Odometer km", String(reading.data.odometerKm)],
            ["Litres", fmt(reading.data.litres)],
            ["Cost", fmt(reading.data.cost)],
            ["Driver", reading.data.driver],
          ]}
        />
      ) : null}
      <ConfirmDialog
        open={confirming}
        title="Delete this reading?"
        message="The reading is removed for good."
        testid="readings-confirm-delete"
        busy={remove.isPending}
        onConfirm={onDelete}
        onCancel={() => setConfirming(false)}
      />
    </Page>
  );
}
