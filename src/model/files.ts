// What `file` and `image` fields and an app's uploads share, in one place for both backends: the defaults, the types a
// field takes in words, the messages that refuse a file, and what the app's /files route takes (the union of its fields).
import { filterName } from "../http/filters";
import type { ApiModel, ModelField, ModelResource } from "./api-model";
import { fieldLabel } from "./messages";

/** The largest file a field takes unless `maxBytes` says another (10 MiB), and the most it may be set to (100 MiB). */
export const DEFAULT_MAX_BYTES = 10 * 1048576;
export const MAX_BYTES_LIMIT = 100 * 1048576;

/** The pictures the server can tell from their bytes. */
export const RASTER_TYPES: readonly string[] = ["image/png", "image/jpeg", "image/gif", "image/webp"];
/** What a `file` field takes unless `accept` says another: PDFs, pictures and plain text. */
export const DEFAULT_FILE_ACCEPT: readonly string[] = ["application/pdf", ...RASTER_TYPES, "text/plain", "text/csv"];

export const isFileField = (f: Pick<ModelField, "type">): boolean => f.type === "file" || f.type === "image";

/** The types a field takes: its `accept`, else its kind's default. */
export const acceptOf = (f: Pick<ModelField, "type" | "accept">): string[] => f.accept ?? [...(f.type === "image" ? RASTER_TYPES : DEFAULT_FILE_ACCEPT)];

/** The largest file a field takes, in bytes. */
export const maxBytesOf = (f: Pick<ModelField, "maxBytes">): number => f.maxBytes ?? DEFAULT_MAX_BYTES;

/** The file and image fields a client sends. */
export const fileFieldsOf = (r: ModelResource): ModelField[] => r.allFields.filter(isFileField);

/** Whether any resource has a file or image field: the app then has /files. */
export const usesFiles = (model: ApiModel): boolean => model.resources.some((r) => fileFieldsOf(r).length > 0);

/** The types any field of the app takes, in the order the fields list them, without repeats: what POST /files takes at all. */
export const appAccept = (model: ApiModel): string[] => [...new Set(model.resources.flatMap((r) => fileFieldsOf(r).flatMap(acceptOf)))];

/**
 * The type the app-level tests upload: the first type some field takes that has a sample (a PDF-only app uploads a PDF, not a
 * PNG that no field takes), else the sample of the first family, else a PNG.
 */
export function appType(model: ApiModel): string {
  const accept = appAccept(model);
  const concrete = accept.find((t) => t in SAMPLE_FILES);
  if (concrete) return concrete;
  const family = accept.find((t) => t.endsWith("/*"));
  if (family) return family === "text/*" ? "text/plain" : "image/png";
  return "image/png";
}

/** The largest file any field takes. */
export const appMaxBytes = (model: ApiModel): number => Math.max(...model.resources.flatMap((r) => fileFieldsOf(r).map(maxBytesOf)));

/** `10 MB`, `1.5 MB`, `300 KB`: a size in a message, as the runtimes write it. */
export function megabytes(bytes: number): string {
  if (bytes >= 1048576) return `${Math.round((bytes / 1048576) * 10) / 10} MB`;
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

const WORDS: Record<string, string> = {
  "application/pdf": "a PDF",
  "image/png": "a PNG image",
  "image/jpeg": "a JPEG image",
  "image/gif": "a GIF image",
  "image/webp": "a WebP image",
  "text/plain": "a text file",
  "text/csv": "a CSV file",
  "text/*": "a text file",
  "image/*": "an image",
};

/** The types in words: `a PDF or an image`, `a PNG image, a JPEG image or a PDF`. A family or every raster type is one "an image". */
export function acceptWords(accept: readonly string[]): string {
  const rasterAll = RASTER_TYPES.every((t) => accept.includes(t)) || accept.includes("image/*");
  const kept = accept.filter((t) => !(rasterAll && (RASTER_TYPES.includes(t) || t === "image/*")));
  const words = [...(rasterAll ? ["an image"] : []), ...kept].map((t) => WORDS[t] ?? `a ${t} file`);
  const unique = [...new Set(words)];
  // PDFs first, as people say them: "a PDF or an image".
  unique.sort((a, b) => Number(b === "a PDF") - Number(a === "a PDF"));
  return unique.length < 2 ? unique.join("") : `${unique.slice(0, -1).join(", ")} or ${unique[unique.length - 1]}`;
}

/** A value that is not an uploaded file's id. */
export const fileId = (f: Pick<ModelField, "name" | "label" | "isRef">): string => `${fieldLabel(f)} must be the id of an uploaded file`;
/** An id no upload has. */
export const fileUnknown = (f: Pick<ModelField, "name" | "label" | "isRef">): string => `${fieldLabel(f)} must be a file that was uploaded first`;
/** A file of a type the field does not take. */
export const fileWrongType = (f: ModelField): string => `${fieldLabel(f)} must be ${acceptWords(acceptOf(f))}`;
/** A file over the field's limit. */
export const fileTooBig = (f: ModelField): string => `${fieldLabel(f)} can be at most ${megabytes(maxBytesOf(f))}`;

/**
 * Who may upload, as a permissions rule, from the rules of the resources that hold files: their create and update rules
 * together (a resource with `owner` needs a signed-in user to create, so "owner" is "user"). Undefined when the app has no
 * `auth`, or when any of those operations is open to anyone: then anyone may upload.
 */
export function uploadRule(model: ApiModel): string[] | undefined {
  if (!model.auth) return undefined;
  const rules: string[][] = [];
  for (const r of model.resources.filter((x) => fileFieldsOf(x).length > 0)) {
    const edits = r.operations.includes("update") || r.operations.includes("replace");
    // An operation with no rule is open to anyone; one the resource does not have asks nothing.
    const asked = [r.permissions?.create ?? (r.owner ? ["user"] : undefined), ...(edits ? [r.permissions?.update] : [])];
    for (const rule of asked) {
      if (rule === undefined) return undefined;
      rules.push(rule);
    }
  }
  const union = [...new Set(rules.flat().map((x) => (x === "owner" ? "user" : x)))];
  return union.includes("anyone") ? undefined : union;
}

/**
 * Small valid files, one per type the server can tell from its bytes (base64), for the generated tests and the UI's
 * samples to upload: a 1x1 picture, a one-page PDF stub, a line of text. `ext` is the file name's extension.
 */
export const SAMPLE_FILES: Record<string, { ext: string; base64: string }> = {
  "image/png": { ext: "png", base64: "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==" },
  "image/jpeg": { ext: "jpg", base64: "/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wgALCAABAAEBAREA/8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABPxA=" },
  "image/gif": { ext: "gif", base64: "R0lGODlhAQABAAAAACw=" },
  "image/webp": { ext: "webp", base64: "UklGRhoAAABXRUJQVlA4TA0AAAAvAAAAEAcQERGIiP4HAA==" },
  "application/pdf": { ext: "pdf", base64: Buffer.from("%PDF-1.4\n1 0 obj\n<< /Type /Catalog >>\nendobj\ntrailer\n<< /Root 1 0 R >>\n%%EOF\n").toString("base64") },
  "text/plain": { ext: "txt", base64: Buffer.from("sample text\n").toString("base64") },
  "text/csv": { ext: "csv", base64: Buffer.from("a,b\n1,2\n").toString("base64") },
};

/** The type of the file a test uploads for a field: the first type it takes that has a sample, else the first it names (sent as it is, with some text). */
export function sampleTypeOf(f: Pick<ModelField, "type" | "accept">): string {
  const accept = acceptOf(f);
  const concrete = accept.find((t) => t in SAMPLE_FILES);
  if (concrete) return concrete;
  const family = accept.find((t) => t.endsWith("/*"));
  if (family) return family === "text/*" ? "text/plain" : "image/png";
  return accept[0] ?? "application/octet-stream";
}

/** The id a sample row shows for a file it never uploaded: no upload has it, so the UI's samples upload first (see Sample.files). */
export const SAMPLE_FILE_ID = "00000000-0000-4000-8000-000000000000";

/** One column of a CSV export, and of an import when `import` is set: the field it is, how its cell is written, and the header names an import also takes. */
export type CsvColumn = { name: string; type: "string" | "number" | "integer" | "boolean" | "date"; import: boolean; required: boolean; aliases: string[] };

/**
 * The columns of a resource's CSV, in the order an export writes them: `id`, the fields a client sends (a ref is its
 * parent's id), the server-set ones (state, owner, computed) and `createdAt`. An import reads only the client fields: the
 * rest of an export's columns are skipped, so an export can be imported back. A ref column also answers to the title
 * field of its parent when one field names it (`plate` for `vanId`), unless another column has that name.
 */
export function csvColumnsOf(r: ModelResource, model: ApiModel): CsvColumn[] {
  const kindOfCell = (f: ModelField): CsvColumn["type"] => (f.type === "number" || f.type === "integer" || f.type === "boolean" ? f.type : "string");
  const names = new Set([...r.allFields, ...r.serverFields].map((f) => f.name));
  const client = r.allFields.map((f): CsvColumn => {
    const parent = f.isRef ? model.resources.find((p) => p.name === f.isRef!.resource) : undefined;
    const alias = parent?.titleFields.length === 1 ? parent.titleFields[0]! : undefined;
    return { name: f.name, type: kindOfCell(f), import: true, required: f.required, aliases: alias !== undefined && !names.has(alias) ? [alias] : [] };
  });
  const server = r.serverFields.map((f): CsvColumn => ({ name: f.name, type: kindOfCell(f), import: false, required: false, aliases: [] }));
  return [{ name: "id", type: "string", import: false, required: false, aliases: [] }, ...client, ...server, { name: "createdAt", type: "date", import: false, required: false, aliases: [] }];
}

/** The `FileField` literals a router checks a body's files against (see backend-runtime/optional/files.ts). */
export function fileChecks(r: ModelResource): { name: string; accept: string[]; maxBytes: number; unknown: string; wrongType: string; tooBig: string }[] {
  return fileFieldsOf(r).map((f) => ({ name: f.name, accept: acceptOf(f), maxBytes: maxBytesOf(f), unknown: fileUnknown(f), wrongType: fileWrongType(f), tooBig: fileTooBig(f) }));
}

// ---- what the generated tests of both backends choose, so their titles and their checks agree ----

/** The headers of a test user a rule lets in: "u1" with the first role the rule names, or none when it names no role. Empty without `auth`. */
export function userFor(model: ApiModel, rule: readonly string[] | undefined): Record<string, string> {
  if (!model.auth) return {};
  const role = (rule ?? []).find((w) => model.auth!.roles.includes(w));
  return role === undefined ? { "x-user-id": "u1" } : { "x-user-id": "u1", "x-user-role": role };
}

/** Whether a rule lets any signed-in user in (or anyone): a test then has nobody to refuse. */
export const opensToEveryone = (rule: readonly string[] | undefined): boolean => rule === undefined || rule.includes("anyone") || rule.includes("user");

/** The rule of a CSV export or import: its own, else the read or create rule. */
export const csvRuleOf = (r: ModelResource, which: "export" | "import"): readonly string[] | undefined =>
  which === "export" ? (r.csv?.exportRule ?? r.permissions?.read) : (r.csv?.importRule ?? r.permissions?.create ?? (r.owner ? ["user"] : undefined));

/** A sample type that the app takes (some field accepts it) and `f` does not, or undefined: the type a test uploads to be refused at attach time. */
export function typeFieldRefuses(f: ModelField, model: ApiModel): string | undefined {
  const mine = acceptOf(f);
  const accepts = (list: readonly string[], t: string): boolean => list.some((a) => a === t || (a.endsWith("/*") && t.startsWith(a.slice(0, -1))));
  return appAccept(model).filter((t) => t in SAMPLE_FILES).find((t) => !accepts(mine, t));
}

/** The size a test uploads to go over `f`'s limit but not the app's: its sample type, padded; undefined when the field's limit is the app's, or its type has no sample. */
export function overLimitFor(f: ModelField, model: ApiModel): { type: string; size: number } | undefined {
  const type = sampleTypeOf(f);
  if (!(type in SAMPLE_FILES) || maxBytesOf(f) >= appMaxBytes(model)) return undefined;
  return { type, size: maxBytesOf(f) + 1 };
}

/** The first filter of the resource a test can give a value no row has: its name and the value (text or a number). */
export function csvFilterOf(r: ModelResource): { name: string; value: string | number } | undefined {
  for (const name of r.filters.map(filterName)) {
    const f = r.allFields.find((x) => x.name === name) ?? r.serverFields.find((x) => x.name === name);
    if (!f || f.type === "boolean") continue;
    return { name, value: f.type === "number" || f.type === "integer" ? -987654 : "no-such-value" };
  }
  return undefined;
}

/** The field a test blanks to make a CSV line bad: the first one a client must send. */
export const csvBlankField = (r: ModelResource): ModelField | undefined => r.allFields.find((f) => f.required);
