import { useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Alert, Box, Button, Link, Paper, Stack, Typography } from "@mui/material";
import { motion } from "motion/react";
import { ErrorAlert, errorText, FieldControl, FixedField, LoadingBlock } from "../components.tsx";
import { api } from "../lib/api.ts";
import { linkProps, navigate } from "../lib/router.ts";
import {
  buildBody,
  fieldLabel,
  formatValue,
  refPaths,
  useLookups,
  valuesFromRow,
  type ResourceDef,
  type Row,
} from "../lib/resources.ts";

const emptyRow: Row = {};

export function ResourceForm({ def, id }: { def: ResourceDef; id?: string }) {
  const qc = useQueryClient();
  const isEdit = id !== undefined;
  const existing = useQuery({
    queryKey: ["row", def.path, id],
    queryFn: () => api<Row>("GET", `/${def.path}/${id}`),
    enabled: isEdit,
  });
  const { lookups } = useLookups(refPaths(def));
  const [values, setValues] = useState<Record<string, string>>({});
  const [initialized, setInitialized] = useState(!isEdit);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);

  // Fill the form once the row being edited has loaded.
  if (isEdit && existing.data && !initialized) {
    setValues(valuesFromRow(def, existing.data));
    setInitialized(true);
  }

  const save = useMutation({
    mutationFn: (body: Row) =>
      isEdit ? api<Row>("PATCH", `/${def.path}/${id}`, body) : api<Row>("POST", `/${def.path}`, body),
    onSuccess: async (row) => {
      await qc.invalidateQueries();
      navigate(`/${def.path}/${String(row.id)}`);
    },
    onError: (error) => {
      setFormError(errorText(error));
    },
  });

  const onSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setFormError(null);
    const built = buildBody(def, values, isEdit);
    if (Object.keys(built.errors).length > 0) {
      setFieldErrors(built.errors);
      return;
    }
    const schema = isEdit ? def.editSchema : def.createSchema;
    const parsed = schema.safeParse(built.body);
    if (!parsed.success) {
      const next: Record<string, string> = {};
      let general: string | null = null;
      for (const issue of parsed.error.issues) {
        const field = String(issue.path[0] ?? "");
        if (field && def.fields.some((f) => f.name === field)) {
          next[field] = next[field] ?? issue.message;
        } else {
          general = general ?? issue.message;
        }
      }
      setFieldErrors(next);
      if (general) setFormError(general);
      return;
    }
    setFieldErrors({});
    save.mutate(built.body);
  };

  if (isEdit && existing.isError) {
    return <ErrorAlert testId={`${def.path}-alert`} message={errorText(existing.error)} />;
  }
  if (isEdit && !initialized) return <LoadingBlock />;

  const noun = def.singular.toLowerCase();
  return (
    <motion.div initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.25 }}>
      <Typography variant="h4" component="h1" sx={{ mb: 2 }}>
        {isEdit ? `Edit ${noun}` : `New ${noun}`}
      </Typography>
      <Paper sx={{ p: 3 }}>
        <Box component="form" noValidate onSubmit={onSubmit} sx={{ display: "flex", flexDirection: "column", gap: 2.5 }}>
          {def.fields
            .filter((f) => !f.readOnly)
            .map((f) => {
              const controlId = `${def.path}-field-${f.name}`;
              if (isEdit && f.fixedOnEdit) {
                return (
                  <FixedField
                    key={f.name}
                    id={controlId}
                    label={fieldLabel(f)}
                    text={formatValue(f, existing.data ?? emptyRow, lookups)}
                  />
                );
              }
              return (
                <FieldControl
                  key={f.name}
                  field={f}
                  id={controlId}
                  value={values[f.name] ?? ""}
                  error={fieldErrors[f.name]}
                  lookups={lookups}
                  onChange={(value) => setValues((prev) => ({ ...prev, [f.name]: value }))}
                />
              );
            })}
          {formError && (
            <Alert severity="error" data-testid={`${def.path}-form-error`}>
              {formError}
            </Alert>
          )}
          <Stack direction="row" gap={1} sx={{ alignItems: "center" }}>
            <Button type="submit" variant="contained" data-testid={`${def.path}-submit`} disabled={save.isPending}>
              {isEdit ? "Save" : "Create"}
            </Button>
            <Link {...linkProps(isEdit ? `/${def.path}/${id}` : `/${def.path}`)} sx={{ ml: 1 }}>
              Cancel
            </Link>
          </Stack>
        </Box>
      </Paper>
    </motion.div>
  );
}
