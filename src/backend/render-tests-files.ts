// The generated tests of attachments and CSV (the `file` and `image` field kinds, POST /files, `csv` on a resource),
// appended to test/app.test.ts by render-tests.ts. The Python app's tests (python/render-pytest-files.ts) carry the same
// titles, so the gate proves both backends keep one contract.
import { hasWorkspaces, type ApiModel, type ModelResource } from "../model/api-model";
import {
  appAccept,
  appType,
  appMaxBytes,
  csvBlankField,
  csvColumnsOf,
  csvFilterOf,
  csvRuleOf,
  fileFieldsOf,
  opensToEveryone,
  overLimitFor,
  SAMPLE_FILES,
  sampleTypeOf,
  typeFieldRefuses,
  uploadRule,
  usesFiles,
  userFor,
} from "../model/files";
import { tableConst } from "./names";

const q = (s: string): string => JSON.stringify(s);

function block(title: string, body: string[]): string[] {
  return [``, `test(${q(title)}, async () => {`, ...body.map((l) => `  ${l}`), `});`];
}

/** The first sample type no field of the app takes (the upload of it is refused). */
const typeNobodyTakes = (model: ApiModel): string | undefined =>
  ["application/pdf", "image/png", "image/jpeg", "image/gif", "image/webp", "text/plain", "text/csv"].find((t) => !appAccept(model).some((a) => a === t || (a.endsWith("/*") && t.startsWith(a.slice(0, -1)))));

/** The sample files a model's tests upload, as the table the helpers read. */
function sampleTable(model: ApiModel): string[] {
  const types = new Set<string>();
  for (const r of model.resources) for (const f of fileFieldsOf(r)) types.add(sampleTypeOf(f));
  for (const t of appAccept(model)) if (t in SAMPLE_FILES) types.add(t);
  types.add("image/png");
  types.add("text/plain");
  const nobody = typeNobodyTakes(model);
  if (nobody) types.add(nobody);
  return [...types].filter((t) => t in SAMPLE_FILES).sort().map((t) => `  ${q(t)}: { ext: ${q(SAMPLE_FILES[t]!.ext)}, base64: ${q(SAMPLE_FILES[t]!.base64)} },`);
}

/** The helpers the file and CSV tests share, after the CRUD helpers. */
export function filesHelpers(model: ApiModel): string[] {
  const out: string[] = [];
  if (usesFiles(model)) {
    out.push(
      ``,
      `/** Small valid files, by type, for the tests to upload. */`,
      `const SAMPLE_FILES: Record<string, { ext: string; base64: string }> = {`,
      ...sampleTable(model),
      `};`,
      ``,
      `/** Who uploads: ${model.auth ? "the user the app's upload rule lets in" : "nobody in particular"}. */`,
      `const FILE_USER: Record<string, string> = ${JSON.stringify(userFor(model, uploadRule(model)))};`,
      ``,
      `/** POSTs \`bytes\` to /files as multipart form data under \`file\`, as \`headers\`. */`,
      `async function upload(bytes: Buffer, name: string, type: string, headers: Record<string, string> = FILE_USER): Promise<{ status: number; body: Record<string, unknown> }> {`,
      `  const form = new FormData();`,
      `  form.append("file", new Blob([new Uint8Array(bytes)], { type }), name);`,
      `  const r = await fetch(\`\${base}/files\`, { method: "POST", body: form, headers });`,
      `  const text = await r.text();`,
      `  return { status: r.status, body: text ? JSON.parse(text) : {} };`,
      `}`,
      ``,
      `/** Uploads a small valid file of this type and returns its id. */`,
      `async function sampleFile(type: string): Promise<string> {`,
      `  const sample = SAMPLE_FILES[type] ?? { ext: "bin", base64: Buffer.from("sample").toString("base64") };`,
      `  const r = await upload(Buffer.from(sample.base64, "base64"), \`sample.\${sample.ext}\`, type);`,
      `  assert.equal(r.status, 201, JSON.stringify(r.body));`,
      `  return r.body.id as string;`,
      `}`,
    );
  }
  if (model.resources.some((r) => r.csv)) {
    out.push(
      ``,
      `/** A CSV text: the header, then each body's values for \`columns\` (an empty cell for a value a body leaves out). */`,
      `function csvText(columns: string[], bodies: Record<string, unknown>[]): string {`,
      `  const cell = (v: unknown): string => {`,
      `    const text = v === undefined || v === null ? "" : String(v);`,
      `    return /[",\\r\\n]/.test(text) ? \`"\${text.replace(/"/g, '""')}"\` : text;`,
      `  };`,
      `  return \`\${[columns, ...bodies.map((b) => columns.map((c) => cell(b[c])))].map((row) => row.map((c) => cell(c)).join(",")).join("\\r\\n")}\\r\\n\`;`,
      `}`,
      ``,
      `/** Sends a CSV text as \`type\` with \`headers\` and answers its status and JSON body (or text). */`,
      `async function sendCsv(path: string, text: string, headers: Record<string, string> = {}, type = "text/csv"): Promise<{ status: number; body: Record<string, unknown> }> {`,
      `  const r = await fetch(base + path, { method: "POST", headers: { ...headers, "content-type": type }, body: text });`,
      `  const raw = await r.text();`,
      `  return { status: r.status, body: raw ? JSON.parse(raw) : {} };`,
      `}`,
    );
  }
  return out;
}

/** The files tests of the app (once), then each resource's attachment and CSV tests. */
export function filesTests(model: ApiModel): string[] {
  return [...appFilesTests(model), ...model.resources.flatMap((r) => [...fieldFileTests(r, model), ...csvTests(r, model)])];
}

function appFilesTests(model: ApiModel): string[] {
  if (!usesFiles(model)) return [];
  /** With workspaces a download names who asks (the upload's workspace is the one that may read it). */
  const DL = hasWorkspaces(model) ? ", { headers: FILE_USER }" : "";
  const rule = uploadRule(model);
  const max = appMaxBytes(model);
  const main = appType(model);
  const ext = SAMPLE_FILES[main]?.ext ?? "bin";
  const sample = `SAMPLE_FILES[${q(main)}]!.base64`;
  /** Bytes that are not what the type says: words for a picture or a PDF, NUL bytes for a text type. */
  const fake = main.startsWith("text/") ? `Buffer.alloc(8)` : `Buffer.from("just words")`;
  const out: string[] = [
    ...block("files: POST /files answers 201 with the id, name, size and type, and GET /files/:id gives the bytes back", [
      `const bytes = Buffer.from(${sample}, "base64");`,
      `const r = await upload(bytes, "lunch.${ext}", ${q(main)});`,
      `assert.equal(r.status, 201, JSON.stringify(r.body));`,
      `assert.equal(typeof r.body.id, "string");`,
      `assert.equal(r.body.name, "lunch.${ext}");`,
      `assert.equal(r.body.size, bytes.length);`,
      `assert.equal(r.body.contentType, ${q(main)});`,
      `const got = await fetch(\`\${base}/files/\${r.body.id}\`${DL});`,
      `assert.equal(got.status, 200);`,
      `assert.equal(got.headers.get("content-type"), ${q(main)});`,
      `assert.deepEqual(Buffer.from(await got.arrayBuffer()), bytes);`,
    ]),
    ...block("files: GET /files/:id names the file in Content-Disposition and is not sniffed", [
      `const r = await upload(Buffer.from(${sample}, "base64"), "my lunch ü.${ext}", ${q(main)});`,
      `const got = await fetch(\`\${base}/files/\${r.body.id}\`${DL});`,
      `const disposition = got.headers.get("content-disposition") ?? "";`,
      `assert.match(disposition, /^inline; filename="/);`,
      `assert.ok(disposition.includes(encodeURIComponent("my lunch ü.${ext}")), disposition);`,
      `assert.equal(got.headers.get("x-content-type-options"), "nosniff");`,
      `const info = await fetch(\`\${base}/files/\${r.body.id}/info\`${DL});`,
      `assert.deepEqual(await info.json(), { id: r.body.id, name: "my lunch ü.${ext}", size: Buffer.from(${sample}, "base64").length, contentType: ${q(main)} });`,
    ]),
    ...block("files: an unknown file id is 404", [
      `assert.equal((await fetch(\`\${base}/files/missing\`${DL})).status, 404);`,
      `assert.equal((await fetch(\`\${base}/files/00000000-0000-4000-8000-000000000000\`${DL})).status, 404);`,
      `assert.equal((await fetch(\`\${base}/files/..%2F..%2Fpackage.json\`${DL})).status, 404);`,
    ]),
    ...block("files: an upload with no file part is 400", [
      `const form = new FormData();`,
      `form.append("other", "x");`,
      `const r = await fetch(\`\${base}/files\`, { method: "POST", body: form, headers: FILE_USER });`,
      `assert.equal(r.status, 400);`,
      `assert.equal(typeof ((await r.json()) as { error?: unknown }).error, "string");`,
      `const plain = await fetch(\`\${base}/files\`, { method: "POST", body: "x", headers: { ...FILE_USER, "content-type": "text/plain" } });`,
      `assert.equal(plain.status, 400);`,
    ]),
    ...block("files: a file whose bytes are not what its type says is 400", [
      `const r = await upload(${fake}, "fake.${ext}", ${q(main)});`,
      `assert.equal(r.status, 400, JSON.stringify(r.body));`,
      `assert.equal(typeof r.body.error, "string");`,
    ]),
    ...block(`files: a file over the largest limit (${max} bytes) is 413`, [
      `const bytes = Buffer.alloc(${max + 1});`,
      `Buffer.from(${sample}, "base64").copy(bytes);`,
      `const r = await upload(bytes, "big.${ext}", ${q(main)});`,
      `assert.equal(r.status, 413, JSON.stringify(r.body));`,
      `assert.equal(typeof r.body.error, "string");`,
    ]),
  ];
  // A type no field takes (the first of these none lists).
  const nobody = typeNobodyTakes(model);
  if (nobody)
    out.push(
      ...block(`files: a file of a type no field takes is 400`, [
        `const r = await upload(Buffer.from(SAMPLE_FILES[${q(nobody)}]!.base64, "base64"), "nope.${SAMPLE_FILES[nobody]!.ext}", ${q(nobody)});`,
        `assert.equal(r.status, 400, JSON.stringify(r.body));`,
        `assert.equal(typeof r.body.error, "string");`,
      ]),
    );
  if (rule !== undefined && !opensToEveryone(rule))
    out.push(
      ...block("files: uploading needs a user the app lets write", [
        `assert.equal((await upload(Buffer.from(${sample}, "base64"), "a.${ext}", ${q(main)}, {})).status, 401);`,
        ...(rule.some((w) => model.auth!.roles.includes(w)) ? [`assert.equal((await upload(Buffer.from(${sample}, "base64"), "a.${ext}", ${q(main)}, { "x-user-id": "nobody" })).status, 403);`] : []),
      ]),
    );
  else if (rule !== undefined)
    out.push(...block("files: uploading needs a user", [`assert.equal((await upload(Buffer.from(${sample}, "base64"), "a.${ext}", ${q(main)}, {})).status, 401);`]));
  return out;
}

/** The tests of one resource's file fields. */
function fieldFileTests(r: ModelResource, model: ApiModel): string[] {
  const T = r.name;
  const DL = hasWorkspaces(model) ? ", { headers: FILE_USER }" : "";
  const out: string[] = [];
  for (const f of fileFieldsOf(r)) {
    out.push(
      ...block(`${T}: ${f.name} keeps the id of its upload, and the file downloads`, [
        `const b = await input${T}();`,
        `b.${f.name} = await sampleFile(${q(sampleTypeOf(f))});`,
        `const row = await post(${q(`/${r.path}`)}, b);`,
        `assert.equal(row.${f.name}, b.${f.name});`,
        `assert.equal((await fetch(\`\${base}/files/\${row.${f.name}}\`${DL})).status, 200);`,
      ]),
    );
    const wrong = typeFieldRefuses(f, model);
    if (wrong)
      out.push(
        ...block(`${T}: ${f.name} refuses an upload of the wrong type`, [
          `const b = await input${T}();`,
          `b.${f.name} = await sampleFile(${q(wrong)});`,
          `const r = await call("POST", ${q(`/${r.path}`)}, b);`,
          `assert.equal(r.status, 400, JSON.stringify(r.body));`,
          `assert.equal((r.body as { field?: string }).field, ${q(f.name)});`,
        ]),
      );
    const over = overLimitFor(f, model);
    if (over)
      out.push(
        ...block(`${T}: ${f.name} refuses an upload over its limit`, [
          `const bytes = Buffer.alloc(${over.size});`,
          `Buffer.from(SAMPLE_FILES[${q(over.type)}]!.base64, "base64").copy(bytes);`,
          `const up = await upload(bytes, "big.${SAMPLE_FILES[over.type]!.ext}", ${q(over.type)});`,
          `assert.equal(up.status, 201, JSON.stringify(up.body));`,
          `const b = await input${T}();`,
          `b.${f.name} = up.body.id;`,
          `const r = await call("POST", ${q(`/${r.path}`)}, b);`,
          `assert.equal(r.status, 400, JSON.stringify(r.body));`,
          `assert.equal((r.body as { field?: string }).field, ${q(f.name)});`,
        ]),
      );
  }
  return out;
}

/** The tests of one resource's CSV export and import. */
function csvTests(r: ModelResource, model: ApiModel): string[] {
  if (!r.csv) return [];
  const T = r.name;
  const path = `/${r.path}`;
  const out: string[] = [];
  const columns = csvColumnsOf(r, model);
  if (r.csv.export) {
    const rule = csvRuleOf(r, "export");
    const user = JSON.stringify(userFor(model, rule));
    const get = (query = "", headers = "user"): string => `fetch(\`\${base}${path}.csv${query}\`, { headers: ${headers} })`;
    out.push(
      ...block(`${T}: GET ${path}.csv is a CSV with a header line and a line per row`, [
        `const user: Record<string, string> = ${user};`,
        `const row = await make${T}();`,
        `const r = await ${get()};`,
        `assert.equal(r.status, 200, await r.clone().text());`,
        `assert.match(r.headers.get("content-type") ?? "", /^text\\/csv/);`,
        `assert.match(r.headers.get("content-disposition") ?? "", /^attachment; filename="${r.path}\\.csv"$/);`,
        `const lines = (await r.text()).trim().split(/\\r?\\n/);`,
        `assert.deepEqual(lines[0]!.split(","), ${JSON.stringify(columns.map((c) => c.name))});`,
        `assert.ok(lines.length >= 2 && lines.some((l) => l.startsWith(\`\${row.id},\`)), lines.join("\\n"));`,
      ]),
    );
    const filter = csvFilterOf(r);
    if (filter)
      out.push(
        ...block(`${T}: the CSV takes the list's filters`, [
          `const user: Record<string, string> = ${user};`,
          `await make${T}();`,
          `const all = (await (await ${get()}).text()).trim().split(/\\r?\\n/);`,
          `const none = await ${get(`?${filter.name}=${encodeURIComponent(String(filter.value))}`)};`,
          `assert.equal(none.status, 200);`,
          `assert.equal((await none.text()).trim().split(/\\r?\\n/).length, 1, "only the header");`,
          `assert.ok(all.length >= 2);`,
        ]),
      );
    if (rule !== undefined && !opensToEveryone(rule)) {
      out.push(
        ...block(`${T}: GET ${path}.csv needs a user the app lets read`, [
          `assert.equal((await fetch(\`\${base}${path}.csv\`)).status, 401);`,
          ...(rule.some((w) => model.auth!.roles.includes(w)) ? [`assert.equal((await fetch(\`\${base}${path}.csv\`, { headers: { "x-user-id": "nobody" } })).status, 403);`] : []),
        ]),
      );
    } else if (rule !== undefined && !rule.includes("anyone")) {
      out.push(...block(`${T}: GET ${path}.csv needs a user`, [`assert.equal((await fetch(\`\${base}${path}.csv\`)).status, 401);`]));
    }
  }
  if (r.csv.import && !r.hooks?.length && !r.sm) {
    const rule = csvRuleOf(r, "import");
    const user = JSON.stringify(userFor(model, rule));
    const names = columns.filter((c) => c.import).map((c) => c.name);
    const header = JSON.stringify(names);
    // A blank cell makes a bad line, unless it is the only cell of the line (a blank line is skipped): then a line with one cell too many.
    const blank = names.length > 1 ? csvBlankField(r) : undefined;
    const table = `schema.${tableConst(r.path)}`;
    out.push(
      ...block(`${T}: POST ${path}/import creates every line of a CSV`, [
        `const user: Record<string, string> = ${user};`,
        `const text = csvText(${header}, [await input${T}(), await input${T}()]);`,
        `const r = await sendCsv(${q(`${path}/import`)}, text, user);`,
        `assert.equal(r.status, 201, JSON.stringify(r.body));`,
        `assert.deepEqual(r.body, { imported: 2 });`,
        `assert.equal((await db.select().from(${table})).length, 2);`,
      ]),
      ...block(`${T}: a CSV with a bad line imports nothing and names the line`, [
        `const user: Record<string, string> = ${user};`,
        `const good = await input${T}();`,
        `const bad = await input${T}();`,
        ...(blank ? [`delete bad.${blank.name};`] : []),
        `const text = csvText(${header}, [good, bad])${blank ? "" : `.replace(/\\r\\n$/, ",extra\\r\\n")`};`,
        `const r = await sendCsv(${q(`${path}/import`)}, text, user);`,
        `assert.equal(r.status, 400, JSON.stringify(r.body));`,
        `assert.match(String(r.body.error), /^Line 3\\b/, JSON.stringify(r.body));`,
        ...(blank ? [`assert.equal(r.body.field, ${q(blank.name)});`] : []),
        `assert.equal((await db.select().from(${table})).length, 0, "nothing was imported");`,
      ]),
      ...block(`${T}: a CSV with a column nobody knows is 400 on line 1`, [
        `const user: Record<string, string> = ${user};`,
        `const r = await sendCsv(${q(`${path}/import`)}, "no_such_column\\r\\nx\\r\\n", user);`,
        `assert.equal(r.status, 400, JSON.stringify(r.body));`,
        `assert.match(String(r.body.error), /^Line 1\\b/);`,
      ]),
      ...block(`${T}: an import that is not text/csv is 400`, [
        `const user: Record<string, string> = ${user};`,
        `const r = await sendCsv(${q(`${path}/import`)}, ${JSON.stringify(`${names.join(",")}\r\n`)}, user, "application/json");`,
        `assert.equal(r.status, 400, JSON.stringify(r.body));`,
      ]),
    );
    if (rule !== undefined && !opensToEveryone(rule))
      out.push(
        ...block(`${T}: POST ${path}/import needs a user the app lets create`, [
          `assert.equal((await sendCsv(${q(`${path}/import`)}, ${JSON.stringify(`${names.join(",")}\r\n`)})).status, 401);`,
          ...(rule.some((w) => model.auth!.roles.includes(w)) ? [`assert.equal((await sendCsv(${q(`${path}/import`)}, ${JSON.stringify(`${names.join(",")}\r\n`)}, { "x-user-id": "nobody" })).status, 403);`] : []),
        ]),
      );
  }
  return out;
}
