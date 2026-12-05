import { useState, type FormEvent } from "react";
import { Alert, Box, Button, Stack } from "@mui/material";
import type { Reading, ReadingInput, Van } from "../api";
import { Loading, PageHeader, Problem, SelectBox, TextBox, errorText } from "../components";
import { useReading, useSaveReading, useVans } from "../data";
import { navigate } from "../router";

interface Draft {
  vanId: string;
  readAt: string;
  odometerKm: string;
  litres: string;
  cost: string;
  driver: string;
}

type Errors = Partial<Record<keyof Draft, string>>;

function draftFrom(reading: Reading | undefined): Draft {
  return {
    vanId: reading?.vanId ?? "",
    readAt: reading?.readAt ?? "",
    odometerKm: reading ? String(reading.odometerKm) : "",
    litres: reading?.litres == null ? "" : String(reading.litres),
    cost: reading?.cost == null ? "" : String(reading.cost),
    driver: reading?.driver ?? "",
  };
}

function validate(d: Draft, vans: Van[]): Errors {
  const errors: Errors = {};
  if (!vans.some((van) => van.id === d.vanId)) errors.vanId = "Choose the van";
  if (!/(Z|[+-]\d{2}:?\d{2})$/i.test(d.readAt.trim())) {
    errors.readAt = "Give the date and time with a zone, like 2026-03-02T07:45:00Z";
  }
  const odometer = d.odometerKm.trim();
  if (!/^\d+$/.test(odometer) || Number(odometer) > 2_000_000) {
    errors.odometerKm = "Odometer: whole kilometres, 0 to 2000000";
  }
  const litres = d.litres.trim();
  const cost = d.cost.trim();
  if (litres !== "" && !(/^\d+(\.\d+)?$/.test(litres) && Number(litres) > 0)) {
    errors.litres = "Litres: a number above zero";
  }
  if (cost !== "" && !(/^\d+(\.\d{1,2})?$/.test(cost) && Number(cost) <= 1000)) {
    errors.cost = "Cost in euros, up to 2 decimals, 0 to 1000";
  }
  if (litres === "" && cost !== "") errors.litres = "Enter the litres when the driver filled up";
  if (cost === "" && litres !== "") errors.cost = "Enter the cost when the driver filled up";
  const driver = d.driver.trim().length;
  if (driver < 2 || driver > 80) errors.driver = "Driver: 2 to 80 characters";
  return errors;
}

function ReadingForm({ reading, vans }: { reading?: Reading; vans: Van[] }) {
  const [draft, setDraft] = useState<Draft>(() => draftFrom(reading));
  const [errors, setErrors] = useState<Errors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const save = useSaveReading(reading?.id);

  const update = (key: keyof Draft) => (value: string) => setDraft((current) => ({ ...current, [key]: value }) as Draft);

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const found = validate(draft, vans);
    setErrors(found);
    setFormError(null);
    if (Object.keys(found).length > 0) return;
    const payload: ReadingInput = {
      vanId: draft.vanId,
      readAt: draft.readAt.trim(),
      odometerKm: Number(draft.odometerKm.trim()),
      litres: draft.litres.trim() === "" ? null : Number(draft.litres.trim()),
      cost: draft.cost.trim() === "" ? null : Number(draft.cost.trim()),
      driver: draft.driver.trim(),
    };
    save.mutate(payload, {
      onSuccess: (saved) => navigate(`/ui/readings/${saved.id}`),
      onError: (err) => setFormError(errorText(err)),
    });
  };

  const isNew = reading === undefined;
  const vanOptions = vans.map((van) => ({ value: van.id, label: van.plate }));
  return (
    <>
      <PageHeader title={isNew ? "New reading" : "Edit reading"} />
      <Box component="form" onSubmit={submit} noValidate sx={{ maxWidth: 480 }}>
        {formError ? (
          <Alert severity="error" data-testid="readings-form-error" sx={{ mb: 2 }}>
            {formError}
          </Alert>
        ) : null}
        <SelectBox
          id="readings-field-vanId"
          label="Van"
          value={draft.vanId}
          onChange={update("vanId")}
          options={vanOptions}
          emptyLabel=""
          error={errors.vanId}
        />
        <TextBox
          id="readings-field-readAt"
          label="Read at"
          value={draft.readAt}
          onChange={update("readAt")}
          error={errors.readAt}
          placeholder="2026-03-02T07:45:00Z"
        />
        <TextBox
          id="readings-field-odometerKm"
          label="Odometer km"
          value={draft.odometerKm}
          onChange={update("odometerKm")}
          error={errors.odometerKm}
        />
        <TextBox
          id="readings-field-litres"
          label="Litres"
          value={draft.litres}
          onChange={update("litres")}
          error={errors.litres}
        />
        <TextBox id="readings-field-cost" label="Cost" value={draft.cost} onChange={update("cost")} error={errors.cost} />
        <TextBox
          id="readings-field-driver"
          label="Driver"
          value={draft.driver}
          onChange={update("driver")}
          error={errors.driver}
        />
        <Stack direction="row" spacing={1} sx={{ mt: 1 }}>
          <Button type="submit" variant="contained" data-testid="readings-submit" disabled={save.isPending}>
            {isNew ? "Create" : "Save"}
          </Button>
          <Button
            variant="outlined"
            color="inherit"
            onClick={() => navigate(reading === undefined ? "/ui/readings" : `/ui/readings/${reading.id}`)}
          >
            Cancel
          </Button>
        </Stack>
      </Box>
    </>
  );
}

export function ReadingNewPage() {
  const vans = useVans();
  if (vans.error) return <Problem testId="readings-alert" error={vans.error} />;
  if (!vans.data) return <Loading />;
  return <ReadingForm vans={vans.data} />;
}

export function ReadingEditPage({ id }: { id: string }) {
  const reading = useReading(id);
  const vans = useVans();
  if (reading.error) return <Problem testId="readings-alert" error={reading.error} />;
  if (vans.error) return <Problem testId="readings-alert" error={vans.error} />;
  if (!reading.data || !vans.data) return <Loading />;
  return <ReadingForm key={reading.data.id} reading={reading.data} vans={vans.data} />;
}
