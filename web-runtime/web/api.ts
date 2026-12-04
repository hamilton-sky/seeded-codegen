// The UI's API client: JSON over fetch against the app's own routes, the server's {"error"} message as an
// ApiError, and the calls every resource makes. No DOM here, so node --test can run it.
// Copied as is into every --ui app (src/web/runtime/api.ts).

/** A refused or failed request: the HTTP status (0 when the server was not reached) and the message to show. */
export class ApiError extends Error {
  readonly status: number;
  /** The field the server says the message is about (its `{ error, field }`), when it names one. */
  readonly field?: string;
  constructor(status: number, message: string, field?: string) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    if (field !== undefined) this.field = field;
  }
}

/** The text of a caught value, for an Alert. */
export const errorText = (e: unknown): string => (e instanceof Error ? e.message : String(e));

/** The server's `{"error": "<message>", "field"?: "<name>"}`, if the text is that. */
function serverMessage(text: string): { message: string; field?: string } | undefined {
  try {
    const body: unknown = JSON.parse(text);
    if (typeof body === "object" && body !== null && typeof (body as { error?: unknown }).error === "string") {
      const { error, field } = body as { error: string; field?: unknown };
      return typeof field === "string" ? { message: error, field } : { message: error };
    }
    return undefined;
  } catch (e) {
    if (e instanceof SyntaxError) return undefined;
    throw e;
  }
}

/** Where the UI keeps who it acts as, in an app whose spec has auth (see signedIn). */
export const USER_KEYS = { id: "codegen-user-id", role: "codegen-user-role" } as const;

/** The user the UI acts as: the x-user-id and x-user-role headers it sends, from localStorage; none when unset. */
export function signedIn(): Record<string, string> {
  if (typeof localStorage === "undefined") return {};
  const headers: Record<string, string> = {};
  try {
    const id = localStorage.getItem(USER_KEYS.id);
    const role = localStorage.getItem(USER_KEYS.role);
    if (id) headers["x-user-id"] = id;
    if (id && role) headers["x-user-role"] = role;
  } catch {
    // Storage the browser refuses (private browsing) signs nobody in.
  }
  return headers;
}

/** Sends `body` as JSON and returns the parsed answer (undefined for an empty one); any non-2xx is an ApiError. */
export async function request<T>(method: string, url: string, body?: unknown): Promise<T> {
  let res: Response;
  try {
    const user = signedIn();
    res = await fetch(
      url,
      body === undefined ? { method, headers: user } : { method, headers: { ...user, "content-type": "application/json" }, body: JSON.stringify(body) },
    );
  } catch (e) {
    throw new ApiError(0, `${method} ${url} did not reach the server: ${errorText(e)}`);
  }
  const text = await res.text();
  if (!res.ok) {
    const said = serverMessage(text);
    throw new ApiError(res.status, said?.message ?? `${method} ${url} answered ${res.status}`, said?.field);
  }
  if (text === "") return undefined as T;
  try {
    return JSON.parse(text) as T;
  } catch (e) {
    throw new ApiError(res.status, `${method} ${url} answered something that is not JSON: ${errorText(e)}`);
  }
}

export type Paging = { defaultLimit: number; maxLimit: number };

/** The calls the pages make for one resource. Methods, so a typed resource's API fits the untyped page config. */
export type ResourceApi<Row, Create = Record<string, unknown>, Edit = Record<string, unknown>> = {
  /**
   * One page of rows (page 1 unless the resource paginates), with the filters that have a value. A value of several
   * lines is several values of one parameter (`?status=a&status=b`).
   */
  list(filters: Record<string, string>, page: number): Promise<Row[]>;
  /** Every row: for a paginated resource, page by page with `maxLimit` rows each. */
  listAll(): Promise<Row[]>;
  get(id: string): Promise<Row>;
  create(body: Create): Promise<Row>;
  /** PUT or PATCH, whichever the resource has. */
  edit(id: string, body: Edit): Promise<Row>;
  remove(id: string): Promise<void>;
  /** A nestedList: the rows of `childPath` that refer to this row. */
  children(id: string, childPath: string): Promise<Record<string, unknown>[]>;
  counter(id: string, action: string, body: Record<string, unknown>): Promise<Row>;
};

const query = (params: [string, string][]): string => (params.length ? `?${new URLSearchParams(params).toString()}` : "");

export function resourceApi<Row, Create = Record<string, unknown>, Edit = Record<string, unknown>>(
  path: string,
  options: { edit: "PUT" | "PATCH" | null; paginate: Paging | null },
): ResourceApi<Row, Create, Edit> {
  const base = `/${path}`;
  const at = (id: string): string => `${base}/${encodeURIComponent(id)}`;
  const { paginate } = options;
  const listPage = async (params: [string, string][], limit: number, offset: number): Promise<{ items: Row[]; total: number }> =>
    request("GET", `${base}${query([...params, ["limit", String(limit)], ["offset", String(offset)]])}`);
  return {
    async list(filters, page) {
      const params = Object.entries(filters).flatMap(([k, v]) => v.split("\n").filter((x) => x !== "").map((x): [string, string] => [k, x]));
      if (!paginate) return request<Row[]>("GET", `${base}${query(params)}`);
      return (await listPage(params, paginate.defaultLimit, (page - 1) * paginate.defaultLimit)).items;
    },
    async listAll() {
      if (!paginate) return request<Row[]>("GET", base);
      const rows: Row[] = [];
      for (let offset = 0; ; offset += paginate.maxLimit) {
        const { items, total } = await listPage([], paginate.maxLimit, offset);
        rows.push(...items);
        if (items.length === 0 || offset + paginate.maxLimit >= total) return rows;
      }
    },
    get: (id) => request("GET", at(id)),
    create: (body) => request("POST", base, body),
    edit(id, body) {
      if (!options.edit) return Promise.reject(new ApiError(405, `${path} cannot be edited`));
      return request(options.edit, at(id), body);
    },
    remove: (id) => request("DELETE", at(id)),
    children: (id, childPath) => request("GET", `${at(id)}/${childPath}`),
    counter: (id, action, body) => request("POST", `${at(id)}/${action}`, body),
  };
}
