import { useEffect, useRef, useState, type ChangeEvent, type FormEvent } from "react";
import { Alert, Box, Button, Skeleton, Stack, Typography } from "@mui/material";
import { qs } from "../api";
import { PageHeader, ReadingsTable, SelectBox, TextBox, errorText } from "../components";
import { useImportReadings, useReadings, useVans } from "../data";
import { filtersFrom, type Filters } from "../filters";
import { navigate, useLocation } from "../router";
import { useReadingsDraftStore } from "../stores";

const PAGE_SIZE = 50;

export function ReadingsListPage() {
  const { search } = useLocation();
  const params = new URLSearchParams(search);
  const applied = filtersFrom(params);
  const page = Math.max(1, Number.parseInt(params.get("page") ?? "1", 10) || 1);

  const draft = useReadingsDraftStore((state) => state.draft);
  const setDraft = useReadingsDraftStore((state) => state.setDraft);
  const replaceDraft = useReadingsDraftStore((state) => state.replace);
  useEffect(() => {
    replaceDraft(filtersFrom(new URLSearchParams(search)));
  }, [search, replaceDraft]);

  const vans = useVans();
  const plates = new Map<string, string>((vans.data ?? []).map((van): [string, string] => [van.id, van.plate]));
  const vanOptions = (vans.data ?? []).map((van) => ({ value: van.id, label: van.plate }));

  const readings = useReadings({ ...applied, limit: String(PAGE_SIZE), offset: String((page - 1) * PAGE_SIZE) });
  const importer = useImportReadings();
  const [notice, setNotice] = useState<string | null>(null);
  const [importError, setImportError] = useState<string | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);

  const apply = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    navigate(`/ui/readings${qs({ ...draft })}`);
  };

  const pageHref = (target: number) => `/ui/readings${qs({ ...applied, page: String(target) })}`;

  const onFile = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    setNotice(null);
    setImportError(null);
    try {
      const text = await file.text();
      const result = await importer.mutateAsync(text);
      setNotice(`Imported ${result.imported} readings.`);
    } catch (err) {
      setImportError(errorText(err));
    }
  };

  const hasNext = readings.data ? page * PAGE_SIZE < readings.data.total : false;
  const rows = readings.data?.items ?? [];
  const setFilter = (key: keyof Filters) => (value: string) => setDraft(key, value);

  return (
    <>
      <PageHeader title="Readings">
        <Button data-testid="readings-import" variant="outlined" onClick={() => fileInput.current?.click()}>
          Import CSV
        </Button>
        <input
          ref={fileInput}
          type="file"
          accept=".csv,text/csv"
          hidden
          data-testid="readings-import-file"
          onChange={onFile}
        />
        <Button data-testid="readings-new" variant="contained" onClick={() => navigate("/ui/readings/new")}>
          New
        </Button>
      </PageHeader>

      {notice ? (
        <Alert severity="success" data-testid="readings-csv-notice" sx={{ mb: 2 }}>
          {notice}
        </Alert>
      ) : null}
      {importError ? (
        <Alert severity="error" data-testid="readings-alert" sx={{ mb: 2 }}>
          {importError}
        </Alert>
      ) : null}
      {readings.error ? (
        <Alert severity="error" data-testid="readings-alert" sx={{ mb: 2 }}>
          {errorText(readings.error)}
        </Alert>
      ) : null}

      <Box
        component="form"
        onSubmit={apply}
        sx={{ display: "flex", gap: 1.5, alignItems: "flex-end", flexWrap: "wrap", mb: 2 }}
      >
        <SelectBox
          id="readings-filter-vanId"
          label="Van"
          value={draft.vanId}
          onChange={setFilter("vanId")}
          options={vanOptions}
          emptyLabel="Any"
        />
        <TextBox id="readings-filter-driver" label="Driver" value={draft.driver} onChange={setFilter("driver")} />
        <TextBox
          id="readings-filter-readAt-min"
          label="Read at from"
          value={draft["readAt.gte"]}
          onChange={setFilter("readAt.gte")}
          placeholder="2026-03-01T00:00:00Z"
        />
        <TextBox
          id="readings-filter-readAt-max"
          label="Read at to"
          value={draft["readAt.lt"]}
          onChange={setFilter("readAt.lt")}
          placeholder="2026-04-01T00:00:00Z"
        />
        <TextBox
          id="readings-filter-odometerKm-min"
          label="Odometer km from"
          value={draft["odometerKm.gte"]}
          onChange={setFilter("odometerKm.gte")}
        />
        <TextBox
          id="readings-filter-odometerKm-max"
          label="Odometer km to"
          value={draft["odometerKm.lte"]}
          onChange={setFilter("odometerKm.lte")}
        />
        <Button type="submit" variant="outlined">
          Apply
        </Button>
        <Button
          data-testid="readings-clear-filters"
          onClick={() => {
            setDraft("vanId", "");
            navigate("/ui/readings");
          }}
        >
          Clear
        </Button>
      </Box>

      <Box aria-busy={readings.isFetching ? "true" : undefined}>
        {readings.isPending ? <Skeleton variant="rounded" height={160} /> : null}

        {readings.data && rows.length === 0 ? (
          <Box data-testid="readings-empty" sx={{ py: 2 }}>
            <Typography color="text.secondary">
              {search ? "No readings match these filters." : "No readings yet."}
            </Typography>
            {search ? <Button onClick={() => navigate("/ui/readings")}>Show all readings</Button> : null}
          </Box>
        ) : null}

        {rows.length > 0 ? <ReadingsTable rows={rows} plates={plates} /> : null}

        {readings.data ? (
          <Stack
            data-testid="readings-pagination"
            direction="row"
            spacing={1}
            alignItems="center"
            sx={{ mt: 2 }}
          >
            <Button disabled={page <= 1} onClick={() => navigate(pageHref(page - 1))}>
              Previous
            </Button>
            <span className="pf-pagination-status">Page {page}</span>
            <Button disabled={!hasNext} onClick={() => navigate(pageHref(page + 1))}>
              Next
            </Button>
          </Stack>
        ) : null}
      </Box>
    </>
  );
}
