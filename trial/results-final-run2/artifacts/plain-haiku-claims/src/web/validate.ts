import type { Resource } from './resources.ts';

/**
 * Turns the form's text into the request body. Checks each field the way the form shows it,
 * then runs the same zod schema the server uses, so both agree on what is valid.
 */
export function buildPayload(
  res: Resource,
  values: Record<string, string>,
  isEdit: boolean,
): { errors: Record<string, string>; payload: Record<string, unknown> } {
  const errors: Record<string, string> = {};
  const payload: Record<string, unknown> = {};

  for (const f of res.fields) {
    if (f.kind === 'computed') continue;
    if (isEdit && f.fixed) continue;
    const raw = (values[f.name] ?? '').trim();
    if (raw === '') {
      if (f.required) errors[f.name] = 'Required';
      else payload[f.name] = null;
      continue;
    }
    if (f.kind === 'number') {
      if (!/^-?\d+(\.\d+)?$/.test(raw)) {
        errors[f.name] = 'Must be a number';
        continue;
      }
      const n = Number(raw);
      if (f.integer && !Number.isInteger(n)) errors[f.name] = 'Must be a whole number';
      else if (f.min !== undefined && n < f.min) errors[f.name] = `Must be at least ${f.min}`;
      else payload[f.name] = n;
    } else if (f.kind === 'date') {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(raw) || Number.isNaN(Date.parse(raw))) {
        errors[f.name] = 'Must be a date as YYYY-MM-DD';
      } else {
        payload[f.name] = raw;
      }
    } else if (f.kind === 'enum') {
      if (!f.options?.includes(raw)) errors[f.name] = 'Choose one of the listed values';
      else payload[f.name] = raw;
    } else {
      payload[f.name] = raw;
    }
  }

  if (Object.keys(errors).length === 0) {
    const schema = isEdit ? res.update : res.create;
    if (schema) {
      const parsed = schema.safeParse(payload);
      if (!parsed.success) {
        for (const issue of parsed.error.issues) {
          const key = String(issue.path[0] ?? '');
          if (key && !errors[key]) errors[key] = issue.message;
        }
      }
    }
  }
  return { errors, payload };
}
