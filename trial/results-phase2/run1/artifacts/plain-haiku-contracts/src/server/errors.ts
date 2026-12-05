export class HttpError extends Error {
  status: number;
  fields?: Record<string, string>;

  constructor(status: number, message: string, fields?: Record<string, string>) {
    super(message);
    this.status = status;
    this.fields = fields;
  }
}

export interface ZodIssueLike {
  path: ReadonlyArray<PropertyKey>;
  message: string;
}

// Maps zod issues to { "<field>": "<message>" }, keeping the first message per field.
export function fieldsOf(issues: ReadonlyArray<ZodIssueLike>): Record<string, string> {
  const fields: Record<string, string> = {};
  for (const issue of issues) {
    const key = issue.path.map(String).join(".");
    if (key && !(key in fields)) fields[key] = issue.message;
  }
  return fields;
}

export function invalid(fields: Record<string, string>): HttpError {
  const first = Object.values(fields)[0];
  return new HttpError(400, first ?? "Invalid input", fields);
}

export function conflict(message: string): HttpError {
  return new HttpError(409, message);
}

export function pgErrorCode(err: unknown): string | undefined {
  if (typeof err !== "object" || err === null) return undefined;
  const direct = (err as { code?: unknown }).code;
  if (typeof direct === "string") return direct;
  const cause = (err as { cause?: unknown }).cause;
  return pgErrorCode(cause);
}
