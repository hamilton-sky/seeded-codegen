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
import { useEffect, useState, type FormEvent } from "react";
import { Link as RouterLink, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { fmt, messageOf, request, type Van, type VanBody } from "../api";
import { useChange, useVan, useVanReadings, useVans } from "../hooks";
import { useVanFilterDraft } from "../stores";
import { ConfirmDialog, Details, Empty, Field, Loading, Page, PageAlert, SelectField } from "../ui";
import { ReadingTable } from "./readings";

const VAN_COLUMNS = ["Plate", "Make", "Fuel", "Tank litres", "Odometer km", "Reading count", "Litres total", "Cost total"];
const FUELS = ["diesel", "petrol", "electric"];

export function VansList() {
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const fuel = params.get("fuel") ?? "";
  const draft = useVanFilterDraft((state) => state.fuel);
  const setDraft = useVanFilterDraft((state) => state.setFuel);
  useEffect(() => {
    setDraft(fuel);
  }, [fuel, setDraft]);
  const vans = useVans(fuel);

  const apply = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const next = new URLSearchParams();
    if (draft.trim()) {
      next.set("fuel", draft.trim());
    }
    setParams(next);
  };
  const clear = () => {
    setDraft("");
    setParams(new URLSearchParams());
  };

  return (
    <Page
      title="Vans"
      actions={
        <Button variant="contained" data-testid="vans-new" onClick={() => navigate("/vans/new")}>
          New
        </Button>
      }
    >
      <form className="inline-form" onSubmit={apply}>
        <Field
          id="vans-filter-fuel"
          label="Fuel"
          value={draft}
          onChange={setDraft}
          helper="diesel, petrol or electric"
        />
        <Button type="submit" variant="outlined">
          Apply
        </Button>
        <Button type="button" data-testid="vans-clear-filters" onClick={clear}>
          Clear
        </Button>
      </form>

      {vans.isPending ? <Loading /> : null}
      {vans.isError ? <PageAlert testid="vans-alert" message={messageOf(vans.error)} /> : null}
      {vans.data && vans.data.length === 0 ? (
        <Empty
          testid="vans-empty"
          message={fuel ? "No vans run on this fuel." : "No vans yet."}
          onClear={fuel ? clear : undefined}
        />
      ) : null}
      {vans.data && vans.data.length > 0 ? (
        <TableContainer>
          <Table size="small" data-testid="vans-table">
            <TableHead>
              <TableRow>
                {VAN_COLUMNS.map((column) => (
                  <TableCell key={column}>{column}</TableCell>
                ))}
              </TableRow>
            </TableHead>
            <TableBody>
              {vans.data.map((van) => (
                <TableRow key={van.id} data-testid={`vans-row-${van.id}`} hover>
                  <TableCell>
                    <Link component={RouterLink} to={`/vans/${van.id}`}>
                      {van.plate}
                    </Link>
                  </TableCell>
                  <TableCell>{van.make}</TableCell>
                  <TableCell>{van.fuel}</TableCell>
                  <TableCell>{fmt(van.tankLitres)}</TableCell>
                  <TableCell>{fmt(van.odometerKm)}</TableCell>
                  <TableCell>{van.readingCount}</TableCell>
                  <TableCell>{van.litresTotal}</TableCell>
                  <TableCell>{van.costTotal}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </TableContainer>
      ) : null}
    </Page>
  );
}

export function VanDetail() {
  const { id = "" } = useParams();
  const navigate = useNavigate();
  const van = useVan(id);
  const readings = useVanReadings(id);
  const remove = useChange((vanId: string) => request<void>("DELETE", `/vans/${vanId}`));
  const [confirming, setConfirming] = useState(false);
  const [refused, setRefused] = useState<string | null>(null);
  const shownError = van.isError ? messageOf(van.error) : refused;

  const onDelete = () =>
    remove.mutate(id, {
      onSuccess: () => navigate("/vans"),
      onError: (error) => {
        setConfirming(false);
        setRefused(messageOf(error));
      },
    });

  return (
    <Page
      title={van.data?.plate ?? "Van"}
      actions={
        van.data ? (
          <>
            <Button variant="outlined" data-testid="vans-edit" onClick={() => navigate(`/vans/${id}/edit`)}>
              Edit
            </Button>
            <Button color="error" data-testid="vans-delete" onClick={() => setConfirming(true)}>
              Delete
            </Button>
          </>
        ) : null
      }
    >
      {van.isPending ? <Loading /> : null}
      {shownError ? <PageAlert testid="vans-alert" message={shownError} /> : null}
      {van.data ? (
        <>
          <Details
            testid="vans-detail"
            rows={[
              ["Id", van.data.id],
              ["Plate", van.data.plate],
              ["Make", van.data.make],
              ["Fuel", van.data.fuel],
              ["Tank litres", fmt(van.data.tankLitres)],
              ["Odometer km", fmt(van.data.odometerKm)],
              ["Reading count", String(van.data.readingCount)],
              ["Litres total", String(van.data.litresTotal)],
              ["Cost total", String(van.data.costTotal)],
            ]}
          />
          <Typography variant="h6" sx={{ mt: 3, mb: 1 }}>
            Readings
          </Typography>
          {readings.data && readings.data.length > 0 ? (
            <ReadingTable readings={readings.data} plateOf={() => ""} hideVan />
          ) : null}
          {readings.data && readings.data.length === 0 ? (
            <Empty testid="readings-empty" message="No readings for this van yet." />
          ) : null}
        </>
      ) : null}
      <ConfirmDialog
        open={confirming}
        title="Delete this van?"
        message="A van with readings can't be removed; the server will refuse it."
        testid="vans-confirm-delete"
        busy={remove.isPending}
        onConfirm={onDelete}
        onCancel={() => setConfirming(false)}
      />
    </Page>
  );
}

function validateVan(plate: string, make: string, fuel: string, tank: string) {
  const errors: Record<string, string> = {};
  if (!/^[A-Z0-9-]{2,10}$/.test(plate)) {
    errors.plate = "Use 2 to 10 capital letters, digits or dashes, like AB-123-CD";
  }
  if (make.length < 1 || make.length > 60) {
    errors.make = "Make must be 1 to 60 characters";
  }
  if (!FUELS.includes(fuel)) {
    errors.fuel = "Choose diesel, petrol or electric";
  }
  const litres = tank.trim();
  if (fuel === "electric") {
    if (litres !== "") {
      errors.tankLitres = "An electric van has no tank: leave this empty";
    }
  } else if (!/^\d+(\.\d+)?$/.test(litres) || Number(litres) < 20 || Number(litres) > 200) {
    errors.tankLitres = "Tank size is a number from 20 to 200";
  }
  return errors;
}

export function VanForm() {
  const { id } = useParams();
  const van = useVan(id ?? "");
  const title = id === undefined ? "New van" : "Edit van";
  if (id !== undefined && van.isPending) {
    return (
      <Page title={title}>
        <Loading />
      </Page>
    );
  }
  if (id !== undefined && van.isError) {
    return (
      <Page title={title}>
        <PageAlert testid="vans-alert" message={messageOf(van.error)} />
      </Page>
    );
  }
  return <VanFormBody key={van.data?.id ?? "new"} initial={van.data} />;
}

function VanFormBody({ initial }: { initial: Van | undefined }) {
  const navigate = useNavigate();
  const [plate, setPlate] = useState(initial?.plate ?? "");
  const [make, setMake] = useState(initial?.make ?? "");
  const [fuel, setFuel] = useState(initial?.fuel ?? "");
  const [tank, setTank] = useState(initial?.tankLitres == null ? "" : String(initial.tankLitres));
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const save = useChange((body: VanBody) =>
    initial
      ? request<Van>("PATCH", `/vans/${initial.id}`, body)
      : request<Van>("POST", "/vans", body),
  );

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setFormError(null);
    const found = validateVan(plate, make, fuel, tank);
    setErrors(found);
    if (Object.keys(found).length > 0) {
      return;
    }
    const body: VanBody = {
      plate,
      make,
      fuel,
      tankLitres: fuel === "electric" ? null : Number(tank.trim()),
    };
    save.mutate(body, {
      onSuccess: (saved) => navigate(`/vans/${saved.id}`),
      onError: (error) => setFormError(messageOf(error)),
    });
  };

  return (
    <Page title={initial ? "Edit van" : "New van"}>
      <form className="form-stack" onSubmit={submit}>
        <Field id="vans-field-plate" label="Plate" value={plate} onChange={setPlate} error={errors.plate} />
        <Field id="vans-field-make" label="Make" value={make} onChange={setMake} error={errors.make} />
        <SelectField
          id="vans-field-fuel"
          label="Fuel"
          value={fuel}
          onChange={setFuel}
          options={FUELS.map((value) => ({ value, label: value }))}
          error={errors.fuel}
        />
        <Field
          id="vans-field-tankLitres"
          label="Tank litres"
          value={tank}
          onChange={setTank}
          error={errors.tankLitres}
          helper="Leave empty for an electric van"
        />
        {formError ? <PageAlert testid="vans-form-error" message={formError} /> : null}
        <div className="actions">
          <Button type="submit" variant="contained" data-testid="vans-submit" disabled={save.isPending}>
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
