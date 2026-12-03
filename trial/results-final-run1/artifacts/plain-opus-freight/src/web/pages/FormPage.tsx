import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { motion } from "motion/react";
import { useEffect, useRef, type FormEvent } from "react";
import { useAllRows } from "../components/data";
import { Alert, Button, Card, Checkbox, Input, Label, NativeSelect } from "../components/ui";
import { LoadingBlock } from "../components/data";
import { api, errorMessage, type Row } from "../lib/api";
import { navigate } from "../lib/router";
import { RESOURCES, fieldLabel, type FieldDef, type ResourceDef } from "../resources";
import { useFormStore } from "../stores";
import { PageHeader } from "./PageHeader";

type Values = Record<string, string | boolean>;
const NUMBER = /^\d+(\.\d+)?$/;

function editable(def: ResourceDef): FieldDef[] {
  return def.fields.filter((f) => !f.computed);
}

function emptyValues(def: ResourceDef): Values {
  return Object.fromEntries(editable(def).map((f) => [f.name, f.kind === "boolean" ? false : ""]));
}

function rowValues(def: ResourceDef, row: Row): Values {
  return Object.fromEntries(
    editable(def).map((f) => {
      const v = row[f.name];
      if (f.kind === "boolean") return [f.name, Boolean(v)];
      return [f.name, v === null || v === undefined ? "" : String(v)];
    }),
  );
}

function validate(def: ResourceDef, values: Values): { errors: Record<string, string>; body: Record<string, unknown> } {
  const errors: Record<string, string> = {};
  const body: Record<string, unknown> = {};
  for (const f of editable(def)) {
    const label = fieldLabel(f);
    const raw = values[f.name];
    if (f.kind === "boolean") {
      body[f.name] = Boolean(raw);
      continue;
    }
    const text = typeof raw === "string" ? raw.trim() : "";
    if (!text) {
      if (f.required) errors[f.name] = `${label} is required`;
      continue;
    }
    if (f.kind === "number") {
      if (!NUMBER.test(text)) errors[f.name] = `${label} must be a number`;
      else if (Number(text) <= 0) errors[f.name] = `${label} must be greater than 0`;
      else body[f.name] = Number(text);
    } else if (f.kind === "enum" && f.options && !f.options.includes(text)) {
      errors[f.name] = `${label} must be one of ${f.options.join(", ")}`;
    } else {
      body[f.name] = text;
    }
  }
  return { errors, body };
}

function RefOptions({ field }: { field: FieldDef }) {
  const all = useAllRows(field.ref);
  const display = field.ref ? RESOURCES[field.ref].display : "id";
  return (
    <>
      <option value=""></option>
      {all.data?.map((r) => (
        <option key={r.id} value={r.id}>
          {String(r[display] ?? r.id)}
        </option>
      ))}
    </>
  );
}

export function FormPage({ def, id }: { def: ResourceDef; id?: string }) {
  const isEdit = id !== undefined;
  const key = `${def.path}:${id ?? "new"}`;
  const qc = useQueryClient();
  const values = useFormStore((s) => s.values[key]);
  const errors = useFormStore((s) => s.errors[key]) ?? {};
  const { setValue, init, setErrors, clear } = useFormStore.getState();
  const initialised = useRef(false);

  const existing = useQuery({
    queryKey: [def.path, "one", id],
    queryFn: () => api<Row>("GET", `/${def.path}/${id}`),
    enabled: isEdit,
  });

  useEffect(() => {
    if (initialised.current) return;
    if (!isEdit) {
      if (!useFormStore.getState().values[key]) init(key, emptyValues(def));
      initialised.current = true;
    } else if (existing.data) {
      init(key, rowValues(def, existing.data));
      initialised.current = true;
    }
  }, [isEdit, key, def, existing.data, init]);

  const save = useMutation({
    mutationFn: (body: Record<string, unknown>) =>
      isEdit ? api<Row>("PATCH", `/${def.path}/${id}`, body) : api<Row>("POST", `/${def.path}`, body),
    onSuccess: (row) => {
      qc.setQueryData([def.path, "one", row.id], row);
      void qc.invalidateQueries({
        predicate: (q) => !(q.queryKey[0] === def.path && q.queryKey[1] === "one" && q.queryKey[2] === row.id),
      });
      clear(key);
      navigate(`/${def.path}/${row.id}`);
    },
  });

  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    const { errors: found, body } = validate(def, values ?? emptyValues(def));
    setErrors(key, found);
    save.reset();
    if (Object.keys(found).length > 0) return;
    save.mutate(body);
  };

  const title = isEdit
    ? `Edit ${def.singular}${existing.data ? ` ${String(existing.data[def.display] ?? "")}` : ""}`
    : `New ${def.singular}`;

  if (isEdit && existing.isError) {
    return (
      <div className="space-y-3">
        <PageHeader title={title} back={{ to: `/${def.path}`, label: def.title }} />
        <Alert data-testid={`${def.path}-alert`}>{errorMessage(existing.error)}</Alert>
      </div>
    );
  }

  const ready = values !== undefined && (!isEdit || existing.data !== undefined);

  return (
    <div className="space-y-3">
      <PageHeader
        title={title}
        back={isEdit ? { to: `/${def.path}/${id}`, label: "Back" } : { to: `/${def.path}`, label: def.title }}
      />
      <Card className="max-w-xl p-4">
        {!ready ? (
          <LoadingBlock lines={4} />
        ) : (
          <motion.form
            noValidate
            onSubmit={onSubmit}
            className="space-y-3"
            initial={{ opacity: 0, y: 4 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.18 }}
          >
            {save.isError && (
              <Alert data-testid={`${def.path}-form-error`}>{errorMessage(save.error)}</Alert>
            )}
            {editable(def).map((f) => {
              const fid = `${def.path}-field-${f.name}`;
              const err = errors[f.name];
              const common = {
                id: fid,
                "data-testid": fid,
                "aria-invalid": err ? true : undefined,
                "aria-describedby": err ? `${fid}-error` : undefined,
              } as const;
              const value = values[f.name];
              if (f.kind === "boolean") {
                return (
                  <div key={f.name} className="space-y-1">
                    <div className="flex items-center gap-2">
                      <Checkbox
                        {...common}
                        checked={Boolean(value)}
                        onChange={(e) => setValue(key, f.name, e.target.checked)}
                      />
                      <Label htmlFor={fid} className="text-[13px] text-foreground">
                        {fieldLabel(f)}
                      </Label>
                    </div>
                    {err && (
                      <p id={`${fid}-error`} className="text-xs text-danger">
                        {err}
                      </p>
                    )}
                  </div>
                );
              }
              return (
                <div key={f.name} className="flex flex-col gap-1">
                  <Label htmlFor={fid}>{fieldLabel(f)}</Label>
                  {f.kind === "ref" ? (
                    <NativeSelect
                      {...common}
                      value={String(value ?? "")}
                      onChange={(e) => setValue(key, f.name, e.target.value)}
                    >
                      <RefOptions field={f} />
                    </NativeSelect>
                  ) : (
                    <Input
                      {...common}
                      type="text"
                      inputMode={f.kind === "number" ? "decimal" : undefined}
                      placeholder={f.kind === "enum" ? f.options?.join(" / ") : undefined}
                      value={String(value ?? "")}
                      onChange={(e) => setValue(key, f.name, e.target.value)}
                    />
                  )}
                  {err && (
                    <p id={`${fid}-error`} className="text-xs text-danger">
                      {err}
                    </p>
                  )}
                </div>
              );
            })}
            <div className="flex gap-2 pt-1">
              <Button type="submit" data-testid={`${def.path}-submit`} disabled={save.isPending}>
                {isEdit ? "Save" : "Create"}
              </Button>
              <Button
                variant="ghost"
                onClick={() => navigate(isEdit ? `/${def.path}/${id}` : `/${def.path}`)}
              >
                Cancel
              </Button>
            </div>
          </motion.form>
        )}
      </Card>
    </div>
  );
}
