import { useState, type FormEvent } from "react";
import { Alert, Box, Button, Stack } from "@mui/material";
import type { Fuel, Van, VanInput } from "../api";
import { Loading, PageHeader, Problem, SelectBox, TextBox, errorText } from "../components";
import { useSaveVan, useVan } from "../data";
import { navigate } from "../router";

interface Draft {
  plate: string;
  make: string;
  fuel: string;
  tank: string;
}

type Errors = Partial<Record<keyof Draft, string>>;

const FUELS = ["diesel", "petrol", "electric"];

const FUEL_OPTIONS = FUELS.map((fuel) => ({ value: fuel, label: fuel }));

function draftFrom(van: Van | undefined): Draft {
  const tank = van?.tankLitres;
  return {
    plate: van?.plate ?? "",
    make: van?.make ?? "",
    fuel: van?.fuel ?? "",
    tank: tank === null || tank === undefined ? "" : String(tank),
  };
}

function validate(draft: Draft): Errors {
  const errors: Errors = {};
  if (!/^[A-Z0-9-]{2,10}$/.test(draft.plate.trim())) {
    errors.plate = "Plate: 2 to 10 capital letters, digits or dashes, like AB-123-CD";
  }
  const makeLength = draft.make.trim().length;
  if (makeLength < 1 || makeLength > 60) errors.make = "Make: 1 to 60 characters";
  if (!FUELS.includes(draft.fuel)) errors.fuel = "Choose diesel, petrol or electric";
  const tank = draft.tank.trim();
  if (draft.fuel === "electric") {
    if (tank !== "") errors.tank = "An electric van has no tank: leave this empty";
  } else if (!/^\d+$/.test(tank) || Number(tank) < 20 || Number(tank) > 200) {
    errors.tank = "Tank in litres: a whole number from 20 to 200";
  }
  return errors;
}

function VanForm({ van }: { van?: Van }) {
  const [draft, setDraft] = useState<Draft>(() => draftFrom(van));
  const [errors, setErrors] = useState<Errors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const save = useSaveVan(van?.id);

  const update = (key: keyof Draft) => (value: string) => setDraft((current) => ({ ...current, [key]: value }) as Draft);

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const found = validate(draft);
    setErrors(found);
    setFormError(null);
    if (Object.keys(found).length > 0) return;
    const payload: VanInput = {
      plate: draft.plate.trim(),
      make: draft.make.trim(),
      fuel: draft.fuel as Fuel,
      tankLitres: draft.fuel === "electric" ? null : Number(draft.tank),
    };
    save.mutate(payload, {
      onSuccess: (saved) => navigate(`/ui/vans/${saved.id}`),
      onError: (err) => setFormError(errorText(err)),
    });
  };

  const isNew = van === undefined;
  return (
    <>
      <PageHeader title={van === undefined ? "New van" : `Edit ${van.plate}`} />
      <Box component="form" onSubmit={submit} noValidate sx={{ maxWidth: 480 }}>
        {formError ? (
          <Alert severity="error" data-testid="vans-form-error" sx={{ mb: 2 }}>
            {formError}
          </Alert>
        ) : null}
        <TextBox id="vans-field-plate" label="Plate" value={draft.plate} onChange={update("plate")} error={errors.plate} />
        <TextBox id="vans-field-make" label="Make" value={draft.make} onChange={update("make")} error={errors.make} />
        <SelectBox
          id="vans-field-fuel"
          label="Fuel"
          value={draft.fuel}
          onChange={update("fuel")}
          options={FUEL_OPTIONS}
          emptyLabel=""
          error={errors.fuel}
        />
        <TextBox
          id="vans-field-tankLitres"
          label="Tank litres"
          value={draft.tank}
          onChange={update("tank")}
          error={errors.tank}
        />
        <Stack direction="row" spacing={1} sx={{ mt: 1 }}>
          <Button type="submit" variant="contained" data-testid="vans-submit" disabled={save.isPending}>
            {isNew ? "Create" : "Save"}
          </Button>
          <Button
            variant="outlined"
            color="inherit"
            onClick={() => navigate(van === undefined ? "/ui/vans" : `/ui/vans/${van.id}`)}
          >
            Cancel
          </Button>
        </Stack>
      </Box>
    </>
  );
}

export function VanNewPage() {
  return <VanForm />;
}

export function VanEditPage({ id }: { id: string }) {
  const van = useVan(id);
  if (van.error) return <Problem testId="vans-alert" error={van.error} />;
  if (!van.data) return <Loading />;
  return <VanForm key={van.data.id} van={van.data} />;
}
