import { useState, type FormEvent, type ReactNode } from "react";
import { useMutation } from "@tanstack/react-query";
import { Button, Form } from "panel-frame-ui";
import type { z } from "zod";
import { fieldErrors } from "../../src/shared/common.ts";
import { ApiError, api, errorMessage, queryClient } from "./api.ts";
import { navigate } from "./router.tsx";

/**
 * A create or edit form: checks the values with the shared zod schema first (nothing is sent
 * when they fail), then sends them, and lands on the row's detail page.
 */
export function useResourceForm<S extends z.ZodType>(opts: {
  path: string;
  schema: S;
  method: "POST" | "PATCH";
  url: string;
  build: () => unknown;
  onSaved?: () => void;
}) {
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const mutation = useMutation({
    mutationFn: (body: unknown) => api<{ id: string }>(opts.method, opts.url, body),
    onSuccess: async (row) => {
      queryClient.setQueryData([opts.path, row.id], row);
      await queryClient.invalidateQueries();
      opts.onSaved?.();
      navigate(`/${opts.path}/${row.id}`);
    },
    onError: (e) => {
      setFormError(e instanceof ApiError || e instanceof Error ? e.message : errorMessage(e));
    },
  });

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    setFormError(null);
    const body = opts.build();
    const result = opts.schema.safeParse(body);
    if (!result.success) {
      setErrors(fieldErrors(result.error));
      return;
    }
    setErrors({});
    mutation.mutate(body);
  }

  return { errors, formError, onSubmit, pending: mutation.isPending };
}

export function ResourceForm({
  path,
  mode,
  formError,
  pending,
  onSubmit,
  children,
}: {
  path: string;
  mode: "new" | "edit";
  formError: string | null;
  pending: boolean;
  onSubmit: (e: FormEvent) => void;
  children: ReactNode;
}) {
  return (
    <Form
      noValidate
      onSubmit={onSubmit}
      busy={pending}
      error={formError ? <span data-testid={`${path}-form-error`}>{formError}</span> : undefined}
      actions={
        <>
          <Button type="submit" data-testid={`${path}-submit`} disabled={pending}>
            {mode === "new" ? "Create" : "Save"}
          </Button>
          <Button type="button" variant="secondary" onClick={() => window.history.back()}>
            Cancel
          </Button>
        </>
      }
    >
      {children}
    </Form>
  );
}

/** Parses a whole number typed as text; anything else is passed on as typed so the schema reports it. */
export function numberOrRaw(text: string): unknown {
  const t = text.trim();
  if (t === "") return undefined;
  return /^-?\d+$/.test(t) ? Number(t) : t;
}

export const orNull = (text: string) => (text.trim() === "" ? null : text.trim());
