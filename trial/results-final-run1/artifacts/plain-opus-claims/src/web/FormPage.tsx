import { useEffect, useRef } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Alert, Box, Button, FormHelperText, Paper, Stack, TextField, Typography } from "@mui/material";
import { api, queryClient, useAllRows } from "./api.ts";
import { ErrorAlert, Loading, PageHeader } from "./components.tsx";
import { RESOURCES, displayOf, fieldLabel, type FieldDef, type ResourceDef, type Row } from "./resources.ts";
import { navigate, useLocation } from "./router.tsx";
import { formStore } from "./stores.ts";

const NUMBER_RE = /^-?\d+(\.\d+)?$/;

function toFormValue(v: unknown): string {
  return v === null || v === undefined ? "" : String(v);
}

function RefSelect(props: { field: FieldDef; id: string; value: string; error?: string; onChange: (v: string) => void }) {
  const refDef = RESOURCES[props.field.ref!];
  const q = useAllRows(props.field.ref);
  return (
    <TextField
      select
      id={props.id}
      label={fieldLabel(props.field)}
      value={props.value}
      error={!!props.error}
      onChange={(e) => props.onChange(e.target.value)}
      fullWidth
      slotProps={{
        select: { native: true },
        htmlInput: { "data-testid": props.id, id: props.id },
        inputLabel: { shrink: true, htmlFor: props.id },
      }}
    >
      <option value="" />
      {(q.data ?? []).map((row) => (
        <option key={row.id} value={row.id}>
          {displayOf(refDef, row)}
        </option>
      ))}
    </TextField>
  );
}

function FixedValue(props: { field: FieldDef; id: string; value: string }) {
  const q = useAllRows(props.field.ref);
  const text =
    props.field.kind === "ref" && props.field.ref
      ? displayOf(RESOURCES[props.field.ref], q.data?.find((r) => r.id === props.value)) || props.value
      : props.value;
  return (
    <Box>
      <Typography component="label" htmlFor={props.id} variant="caption" color="text.secondary" sx={{ display: "block" }}>
        {fieldLabel(props.field)}
      </Typography>
      <Typography id={props.id} data-testid={props.id} sx={{ py: 0.5 }}>
        {text}
      </Typography>
    </Box>
  );
}

export function FormPage({ def, id }: { def: ResourceDef; id?: string }) {
  const mode = id ? "edit" : "new";
  const useForm = formStore(`${def.path}:${mode}`);
  const values = useForm((s) => s.values);
  const fieldErrors = useForm((s) => s.fieldErrors);
  const formError = useForm((s) => s.formError);
  const { setValue, reset, setErrors } = useForm.getState();
  const search = useLocation((s) => s.search);
  const inputs = def.fields.filter((f) => f.input);

  const row = useQuery({
    queryKey: [def.path, "detail", id],
    enabled: mode === "edit",
    queryFn: () => api<Row>("GET", `/${def.path}/${id}`),
  });

  // Start each visit to the form afresh: empty (or prefilled from the URL) for New, the row's values for Edit.
  const loadedFor = useRef<string | null>(null);
  useEffect(() => {
    if (mode === "new") {
      const params = new URLSearchParams(search);
      const initial: Record<string, string> = {};
      for (const f of inputs) initial[f.name] = params.get(f.name) ?? "";
      reset(initial);
      loadedFor.current = "new";
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [def.path, mode]);
  useEffect(() => {
    if (mode === "edit" && row.data && loadedFor.current !== row.data.id) {
      const initial: Record<string, string> = {};
      for (const f of inputs) initial[f.name] = toFormValue(row.data[f.name]);
      reset(initial);
      loadedFor.current = row.data.id;
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode, row.data]);

  const save = useMutation({
    mutationFn: (payload: Record<string, unknown>) =>
      mode === "new" ? api<Row>("POST", `/${def.path}`, payload) : api<Row>("PATCH", `/${def.path}/${id}`, payload),
    onSuccess: (saved) => {
      queryClient.setQueryData([def.path, "detail", saved.id], saved);
      void queryClient.invalidateQueries();
      reset({});
      loadedFor.current = null;
      navigate(`/${def.path}/${saved.id}`);
    },
    onError: (err) => setErrors({}, err.message),
  });

  const submit = () => {
    const payload: Record<string, unknown> = {};
    const errors: Record<string, string> = {};
    for (const f of inputs) {
      if (mode === "edit" && f.fixed) continue;
      const raw = values[f.name] ?? "";
      const t = raw.trim();
      if (!t && !f.optional) {
        errors[f.name] = `${fieldLabel(f)} is required`;
        continue;
      }
      if (f.kind === "number" || f.kind === "integer") payload[f.name] = t === "" ? null : NUMBER_RE.test(t) ? Number(t) : t;
      else if (f.optional) payload[f.name] = t === "" ? null : raw;
      else payload[f.name] = raw;
    }
    const schema = mode === "new" ? def.createSchema : def.updateSchema ?? def.createSchema;
    const parsed = schema.safeParse(payload);
    if (!parsed.success) {
      for (const issue of parsed.error.issues) {
        const key = String(issue.path[0] ?? "");
        if (key && !errors[key]) errors[key] = issue.message;
      }
    }
    if (Object.keys(errors).length > 0) {
      setErrors(errors, null);
      return;
    }
    setErrors({}, null);
    save.mutate(payload);
  };

  if (mode === "edit" && row.isLoading) return <Loading rows={5} />;
  if (mode === "edit" && row.isError) return <ErrorAlert testId={`${def.path}-alert`} message={row.error.message} />;

  const title = mode === "new" ? `New ${def.singular}` : `Edit ${def.singular}`;
  return (
    <Box>
      <PageHeader title={title} subtitle={mode === "edit" && row.data ? displayOf(def, row.data) : def.blurb} />
      <Paper variant="outlined" sx={{ p: { xs: 2, sm: 3 }, maxWidth: 720 }}>
        <Box
          component="form"
          noValidate
          onSubmit={(e) => {
            e.preventDefault();
            submit();
          }}
        >
          {formError && (
            <Alert severity="error" data-testid={`${def.path}-form-error`} role="alert" sx={{ mb: 2 }}>
              {formError}
            </Alert>
          )}
          <Stack spacing={2.5}>
            {inputs.map((f) => {
              const cid = `${def.path}-field-${f.name}`;
              const value = values[f.name] ?? "";
              const error = fieldErrors[f.name];
              if (mode === "edit" && f.fixed) return <FixedValue key={f.name} field={f} id={cid} value={value} />;
              return (
                <Box key={f.name}>
                  {f.kind === "ref" ? (
                    <RefSelect field={f} id={cid} value={value} error={error} onChange={(v) => setValue(f.name, v)} />
                  ) : (
                    <TextField
                      id={cid}
                      label={fieldLabel(f)}
                      value={value}
                      error={!!error}
                      onChange={(e) => setValue(f.name, e.target.value)}
                      fullWidth
                      multiline={f.kind === "longtext"}
                      minRows={f.kind === "longtext" ? 3 : undefined}
                      placeholder={f.kind === "date" ? "YYYY-MM-DD" : f.options ? f.options.join(" / ") : undefined}
                      slotProps={{
                        htmlInput: {
                          "data-testid": cid,
                          ...(f.kind === "longtext" ? {} : { type: "text" }),
                          inputMode: f.kind === "number" ? "decimal" : f.kind === "integer" ? "numeric" : undefined,
                        },
                        inputLabel: { shrink: true },
                      }}
                    />
                  )}
                  {error ? (
                    <FormHelperText id={`${cid}-error`} error>
                      {error}
                    </FormHelperText>
                  ) : f.options ? (
                    <FormHelperText>One of: {f.options.join(", ")}</FormHelperText>
                  ) : f.optional ? (
                    <FormHelperText>Optional</FormHelperText>
                  ) : null}
                </Box>
              );
            })}
          </Stack>
          <Stack direction="row" spacing={1} sx={{ mt: 3 }}>
            <Button type="submit" variant="contained" data-testid={`${def.path}-submit`} disabled={save.isPending}>
              {mode === "new" ? "Create" : "Save"}
            </Button>
            <Button onClick={() => window.history.back()}>Cancel</Button>
          </Stack>
        </Box>
      </Paper>
    </Box>
  );
}
