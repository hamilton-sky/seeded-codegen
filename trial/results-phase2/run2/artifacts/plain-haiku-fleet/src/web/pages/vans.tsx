import { useEffect, useState, type FormEvent } from "react";
import { Link as RouterLink, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { Alert, Box, Button, Paper, Stack, Table, TableBody, TableCell, TableHead, TableRow, Typography } from "@mui/material";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api, errorText } from "../api";
import { FUEL_OPTIONS, type Reading, type Van } from "../types";
import { useVanFuelDraft } from "../stores";
import { Banner, ConfirmDialog, Details, LoadingBlock, PageHeader, SelectControl, TextControl, txt } from "../ui";
import { ReadingRows } from "./readings";

const VAN_HEADERS = ["Plate", "Make", "Fuel", "Tank litres", "Odometer km", "Reading count", "Litres total", "Cost total"];

export function VansList() {
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const applied = params.get("fuel") ?? "";
  const draft = useVanFuelDraft();

  useEffect(() => {
    draft.setFuel(applied);
    // Only the applied filter (from the URL) drives the draft.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [applied]);

  const vans = useQuery({
    queryKey: ["vans", "list", applied],
    queryFn: () => api<Van[]>("GET", `/vans${applied ? `?fuel=${encodeURIComponent(applied)}` : ""}`),
  });

  function apply(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const next = new URLSearchParams();
    if (draft.fuel.trim()) {
      next.set("fuel", draft.fuel.trim());
    }
    setParams(next);
  }

  function clear() {
    draft.setFuel("");
    setParams(new URLSearchParams());
  }

  const rows = vans.data ?? [];

  return (
    <Box>
      <PageHeader
        title="Vans"
        actions={
          <Button variant="contained" data-testid="vans-new" onClick={() => navigate("/vans/new")}>
            New
          </Button>
        }
      />
      <Box component="form" role="search" onSubmit={apply} sx={{ display: "flex", gap: 1.5, alignItems: "flex-end", flexWrap: "wrap", mb: 2 }}>
        <TextControl id="vans-filter-fuel" label="Fuel" value={draft.fuel} onChange={draft.setFuel} />
        <Button type="submit" variant="outlined">
          Apply
        </Button>
        <Button data-testid="vans-clear-filters" onClick={clear}>
          Clear
        </Button>
      </Box>

      {vans.isPending ? (
        <LoadingBlock />
      ) : vans.isError ? (
        <Banner testId="vans-alert" message={errorText(vans.error)} />
      ) : rows.length === 0 ? (
        <Alert severity="info" data-testid="vans-empty">
          {applied ? "No vans match this fuel." : "No vans yet."}{" "}
          {applied ? (
            <Button size="small" onClick={clear}>
              Clear filters
            </Button>
          ) : null}
        </Alert>
      ) : (
        <Paper variant="outlined" data-testid="vans-table" sx={{ overflowX: "auto" }}>
          <Table size="small">
            <TableHead>
              <TableRow>
                {VAN_HEADERS.map((header) => (
                  <TableCell key={header}>{header}</TableCell>
                ))}
              </TableRow>
            </TableHead>
            <TableBody>
              {rows.map((van) => (
                <TableRow key={van.id} data-testid={`vans-row-${van.id}`} hover>
                  <TableCell>
                    <RouterLink to={`/vans/${van.id}`}>{van.plate}</RouterLink>
                  </TableCell>
                  <TableCell>{van.make}</TableCell>
                  <TableCell>{van.fuel}</TableCell>
                  <TableCell>{txt(van.tankLitres)}</TableCell>
                  <TableCell>{txt(van.odometerKm)}</TableCell>
                  <TableCell>{van.readingCount}</TableCell>
                  <TableCell>{van.litresTotal}</TableCell>
                  <TableCell>{van.costTotal}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </Paper>
      )}
    </Box>
  );
}

export function VanDetail() {
  const { id = "" } = useParams();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [confirming, setConfirming] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  const van = useQuery({
    queryKey: ["vans", "one", id],
    queryFn: () => api<Van>("GET", `/vans/${id}`),
  });
  const readings = useQuery({
    queryKey: ["vans", "readings", id],
    queryFn: () => api<Reading[]>("GET", `/vans/${id}/readings`),
    enabled: van.isSuccess,
  });

  const remove = useMutation({
    mutationFn: () => api<void>("DELETE", `/vans/${id}`),
    onSuccess: async () => {
      queryClient.removeQueries({ queryKey: ["vans", "one", id] });
      await queryClient.invalidateQueries({ queryKey: ["vans"] });
      navigate("/vans");
    },
    onError: (err) => {
      setConfirming(false);
      setActionError(errorText(err));
    },
  });

  if (van.isPending) {
    return <LoadingBlock />;
  }
  if (van.isError) {
    return <Banner testId="vans-alert" message={errorText(van.error)} />;
  }
  const v = van.data;

  return (
    <Box>
      <PageHeader
        title={v.plate}
        actions={
          <>
            <Button variant="outlined" data-testid="vans-edit" onClick={() => navigate(`/vans/${id}/edit`)}>
              Edit
            </Button>
            <Button variant="outlined" color="error" data-testid="vans-delete" onClick={() => setConfirming(true)}>
              Delete
            </Button>
          </>
        }
      />
      {actionError ? <Banner testId="vans-alert" message={actionError} /> : null}
      <Details
        testId="vans-detail"
        rows={[
          ["Id", v.id],
          ["Plate", v.plate],
          ["Make", v.make],
          ["Fuel", v.fuel],
          ["Tank litres", txt(v.tankLitres)],
          ["Odometer km", txt(v.odometerKm)],
          ["Reading count", String(v.readingCount)],
          ["Litres total", String(v.litresTotal)],
          ["Cost total", String(v.costTotal)],
        ]}
      />
      <Typography variant="h6" component="h2" sx={{ mt: 3, mb: 1 }}>
        Readings
      </Typography>
      {readings.isError ? (
        <Banner testId="vans-alert" message={errorText(readings.error)} />
      ) : readings.isPending ? (
        <LoadingBlock />
      ) : (
        <ReadingRows rows={readings.data ?? []} plates={new Map([[v.id, v.plate]])} showVan={false} />
      )}
      <ConfirmDialog
        open={confirming}
        testId="vans-confirm-delete"
        busy={remove.isPending}
        onConfirm={() => remove.mutate()}
        onCancel={() => setConfirming(false)}
      />
    </Box>
  );
}

export function VanForm({ mode }: { mode: "new" | "edit" }) {
  const { id = "" } = useParams();
  const navigate = useNavigate();
  const existing = useQuery({
    queryKey: ["vans", "one", id],
    queryFn: () => api<Van>("GET", `/vans/${id}`),
    enabled: mode === "edit",
  });

  if (mode === "edit" && existing.isPending) {
    return <LoadingBlock />;
  }
  if (mode === "edit" && existing.isError) {
    return <Banner testId="vans-alert" message={errorText(existing.error)} />;
  }
  return (
    <VanFormBody
      key={mode === "edit" ? id : "new"}
      mode={mode}
      initial={mode === "edit" ? existing.data : undefined}
      onCancel={() => navigate(-1)}
    />
  );
}

function VanFormBody({ mode, initial, onCancel }: { mode: "new" | "edit"; initial?: Van; onCancel: () => void }) {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [plate, setPlate] = useState(initial?.plate ?? "");
  const [make, setMake] = useState(initial?.make ?? "");
  const [fuel, setFuel] = useState<string>(initial?.fuel ?? "");
  const [tank, setTank] = useState(initial?.tankLitres == null ? "" : String(initial.tankLitres));
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);

  const save = useMutation({
    mutationFn: (body: object) =>
      mode === "new" ? api<Van>("POST", "/vans", body) : api<Van>("PATCH", `/vans/${initial?.id}`, body),
    onSuccess: async (van) => {
      await queryClient.invalidateQueries({ queryKey: ["vans"] });
      navigate(`/vans/${van.id}`);
    },
    onError: (err) => setFormError(errorText(err)),
  });

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const found: Record<string, string> = {};
    if (!/^[A-Z0-9-]{2,10}$/.test(plate)) {
      found.plate = "Use 2 to 10 capitals, digits or dashes, like AB-123-CD";
    }
    if (make.length < 1 || make.length > 60) {
      found.make = "Use 1 to 60 characters";
    }
    if (!fuel) {
      found.fuel = "Choose diesel, petrol or electric";
    }
    const electric = fuel === "electric";
    if (electric && tank.trim() !== "") {
      found.tankLitres = "An electric van has no tank: leave this empty";
    } else if (!electric) {
      const litres = Number(tank);
      if (!/^\d+$/.test(tank.trim())) {
        found.tankLitres = "Enter a whole number of litres";
      } else if (litres < 20 || litres > 200) {
        found.tankLitres = "Use 20 to 200 litres";
      }
    }
    setErrors(found);
    setFormError(null);
    if (Object.keys(found).length > 0) {
      return;
    }
    save.mutate({ plate, make, fuel, tankLitres: electric ? null : Number(tank) });
  }

  return (
    <Box component="form" onSubmit={submit} noValidate>
      <PageHeader title={mode === "new" ? "New van" : `Edit ${initial?.plate ?? ""}`} actions={<Button onClick={onCancel}>Cancel</Button>} />
      {formError ? <Banner testId="vans-form-error" message={formError} /> : null}
      <Stack spacing={2} sx={{ maxWidth: 520 }}>
        <TextControl id="vans-field-plate" label="Plate" value={plate} onChange={setPlate} error={errors.plate} />
        <TextControl id="vans-field-make" label="Make" value={make} onChange={setMake} error={errors.make} />
        <SelectControl id="vans-field-fuel" label="Fuel" value={fuel} onChange={setFuel} options={FUEL_OPTIONS} error={errors.fuel} />
        <TextControl id="vans-field-tankLitres" label="Tank litres" value={tank} onChange={setTank} error={errors.tankLitres} />
        <Stack direction="row" spacing={1}>
          <Button type="submit" variant="contained" data-testid="vans-submit" disabled={save.isPending}>
            {mode === "new" ? "Create" : "Save"}
          </Button>
        </Stack>
      </Stack>
    </Box>
  );
}
