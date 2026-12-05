// The Python app's tests of attachments and CSV: the counterpart of src/backend/render-tests-files.ts, test for test,
// the title of each its docstring, so the gate proves both backends keep one contract. The Python backend has no auth, so
// the tests of the rules a user must pass (401 and 403) are the TypeScript app's alone.
import { hasWorkspaces, type ApiModel, type ModelResource } from "../../model/api-model";
import {
  appAccept,
  appType,
  appMaxBytes,
  csvRuleOf,
  csvBlankField,
  csvColumnsOf,
  csvFilterOf,
  fileFieldsOf,
  overLimitFor,
  SAMPLE_FILES,
  sampleTypeOf,
  typeFieldRefuses,
  uploadRule,
  usesFiles,
  userFor,
} from "../../model/files";
import { moduleName, pyStr, tableVar } from "./names";
import type { pyTest as PyTest } from "./render-pytest-rules";

const tableRef = (r: ModelResource): string => `${moduleName(r)}_table.${tableVar(r)}`;

/** A sample type no field of the app takes (an upload of it is refused whatever the field), or undefined. */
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
  return [...types]
    .filter((t) => t in SAMPLE_FILES)
    .sort()
    .map((t) => `    ${pyStr(t)}: (${pyStr(SAMPLE_FILES[t]!.ext)}, base64.b64decode(${pyStr(SAMPLE_FILES[t]!.base64)})),`);
}

/** The imports the file and CSV tests need at the top of tests/test_app.py. */
export function filesImports(model: ApiModel): string[] {
  // Module names: the caller merges them with its own and sorts.
  return usesFiles(model) ? ["atexit", "base64", "os", "shutil", "tempfile"] : [];
}

/** The statements that point the file store at a folder of its own, run before the app is built. */
export function filesSetup(model: ApiModel): string[] {
  if (!usesFiles(model)) return [];
  return [
    ``,
    `FILES_DIR = tempfile.mkdtemp(prefix="app-test-files-")`,
    `os.environ["FILES_DIR"] = FILES_DIR`,
    `atexit.register(shutil.rmtree, FILES_DIR, ignore_errors=True)`,
  ];
}

/** The helpers the file and CSV tests share, after the CRUD helpers. */
export function filesHelpersPy(model: ApiModel): string[] {
  const out: string[] = [];
  const W = hasWorkspaces(model);
  if (usesFiles(model)) {
    out.push(
      ``,
      ``,
      `#: Small valid files, by type, for the tests to upload: the extension and the bytes.`,
      `SAMPLE_FILES: dict[str, tuple[str, bytes]] = {`,
      ...sampleTable(model),
      `}`,
      ``,
      ``,
      ...(W
        ? [
            `#: Who uploads and downloads: the user the app's upload rule lets in (a file is its workspace's).`,
            `FILE_USER: dict[str, str] = ${JSON.stringify(userFor(model, uploadRule(model)))}`,
            ``,
            ``,
            `def upload(client: TestClient, data: bytes, name: str, content_type: str, user: dict[str, str] | None = None) -> Reply:`,
            `    """POSTs \`data\` to /files as multipart form data under \`file\`, as \`user\` (the file user by default)."""`,
            `    r = client.post("/files", files={"file": (name, data, content_type)}, headers=headers_of(client, FILE_USER if user is None else user))`,
          ]
        : [
            `def upload(client: TestClient, data: bytes, name: str, content_type: str) -> Reply:`,
            `    """POSTs \`data\` to /files as multipart form data under \`file\`."""`,
            `    r = client.post("/files", files={"file": (name, data, content_type)})`,
          ]),
      `    return Reply(r.status_code, r.json() if r.content else None)`,
      ``,
      ``,
      `def sample_file(client: TestClient, content_type: str) -> str:`,
      `    """Uploads a small valid file of this type and returns its id."""`,
      `    ext, data = SAMPLE_FILES.get(content_type, ("bin", b"sample"))`,
      `    r = upload(client, data, "sample." + ext, content_type)`,
      `    assert r.status == 201, r.body`,
      `    file_id: str = r.body["id"]`,
      `    return file_id`,
    );
  }
  if (model.resources.some((r) => r.csv)) {
    out.push(
      ``,
      ``,
      `def csv_text(columns: list[str], bodies: list[Row]) -> str:`,
      `    """A CSV text: the header, then each body's values for \`columns\` (an empty cell for a value a body leaves out)."""`,
      ``,
      `    def cell(v: object) -> str:`,
      `        text = "" if v is None else str(v)`,
      `        return '"' + text.replace('"', '""') + '"' if any(c in text for c in '",\\r\\n') else text`,
      ``,
      `    rows = [columns, *[[cell(b.get(c)) for c in columns] for b in bodies]]`,
      `    return "".join(",".join(cell(c) for c in row) + "\\r\\n" for row in rows)`,
      ``,
      ``,
      ...(W
        ? [
            `def send_csv(client: TestClient, path: str, text: str, content_type: str = "text/csv", user: dict[str, str] | None = None) -> Reply:`,
            `    """Sends a CSV text as \`content_type\`, as \`user\`, and answers its status and JSON body."""`,
            `    r = client.post(path, content=text.encode(), headers={**headers_of(client, user or {}), "content-type": content_type})`,
          ]
        : [
            `def send_csv(client: TestClient, path: str, text: str, content_type: str = "text/csv") -> Reply:`,
            `    """Sends a CSV text as \`content_type\` and answers its status and JSON body."""`,
            `    r = client.post(path, content=text.encode(), headers={"content-type": content_type})`,
          ]),
      `    return Reply(r.status_code, r.json() if r.content else None)`,
    );
  }
  return out;
}

/** The files tests of the app (once), then each resource's attachment and CSV tests. */
export function filesTestsPy(model: ApiModel, used: Set<string>, pyTest: typeof PyTest): string[] {
  return [...appFilesTests(model, used, pyTest), ...model.resources.flatMap((r) => [...fieldFileTests(r, model, used, pyTest), ...csvTests(r, model, used, pyTest)])];
}

function appFilesTests(model: ApiModel, used: Set<string>, pyTest: typeof PyTest): string[] {
  if (!usesFiles(model)) return [];
  const W = hasWorkspaces(model);
  /** With workspaces a request names who asks (the upload's workspace is the one that may read it). */
  const DL = W ? ", headers=headers_of(client, FILE_USER)" : "";
  const max = appMaxBytes(model);
  const main = appType(model);
  const ext = SAMPLE_FILES[main]?.ext ?? "bin";
  const sample = `SAMPLE_FILES[${pyStr(main)}][1]`;
  /** Bytes that are not what the type says: words for a picture or a PDF, NUL bytes for a text type. */
  const fake = main.startsWith("text/") ? `bytes(8)` : `b"just words"`;
  const out: string[] = [
    ...pyTest("files: POST /files answers 201 with the id, name, size and type, and GET /files/:id gives the bytes back", ["client"], [
      `data = ${sample}`,
      `r = upload(client, data, "lunch.${ext}", ${pyStr(main)})`,
      `assert r.status == 201, r.body`,
      `assert isinstance(r.body["id"], str)`,
      `assert r.body["name"] == "lunch.${ext}"`,
      `assert r.body["size"] == len(data)`,
      `assert r.body["contentType"] == ${pyStr(main)}`,
      `got = client.get("/files/" + r.body["id"]${DL})`,
      `assert got.status_code == 200`,
      `assert got.headers["content-type"] == ${pyStr(main)}`,
      `assert got.content == data`,
    ], used),
    ...pyTest("files: GET /files/:id names the file in Content-Disposition and is not sniffed", ["client"], [
      `r = upload(client, ${sample}, "my lunch ü.${ext}", ${pyStr(main)})`,
      `got = client.get("/files/" + r.body["id"]${DL})`,
      `disposition = got.headers.get("content-disposition", "")`,
      `assert disposition.startswith('inline; filename="')`,
      `assert "my%20lunch%20%C3%BC.${ext}" in disposition, disposition`,
      `assert got.headers.get("x-content-type-options") == "nosniff"`,
      `info = client.get("/files/" + r.body["id"] + "/info"${DL})`,
      `assert info.json() == {"id": r.body["id"], "name": "my lunch ü.${ext}", "size": len(${sample}), "contentType": ${pyStr(main)}}`,
    ], used),
    ...pyTest("files: an unknown file id is 404", ["client"], [
      `assert client.get("/files/missing"${DL}).status_code == 404`,
      `assert client.get("/files/00000000-0000-4000-8000-000000000000"${DL}).status_code == 404`,
      `assert client.get("/files/..%2F..%2Fpackage.json"${DL}).status_code == 404`,
    ], used),
    ...pyTest("files: an upload with no file part is 400", ["client"], [
      `r = client.post("/files", files={"other": (None, "x")}${DL})`,
      `assert r.status_code == 400`,
      `assert isinstance(r.json().get("error"), str)`,
      `plain = client.post("/files", content=b"x", headers={${W ? "**headers_of(client, FILE_USER), " : ""}"content-type": "text/plain"})`,
      `assert plain.status_code == 400`,
    ], used),
    ...pyTest("files: a file whose bytes are not what its type says is 400", ["client"], [
      `r = upload(client, ${fake}, "fake.${ext}", ${pyStr(main)})`,
      `assert r.status == 400, r.body`,
      `assert isinstance(r.body["error"], str)`,
    ], used),
    ...pyTest(`files: a file over the largest limit (${max} bytes) is 413`, ["client"], [
      `data = ${sample}`,
      `r = upload(client, data + bytes(${max + 1} - len(data)), "big.${ext}", ${pyStr(main)})`,
      `assert r.status == 413, r.body`,
      `assert isinstance(r.body["error"], str)`,
    ], used),
  ];
  const nobody = typeNobodyTakes(model);
  if (nobody)
    out.push(
      ...pyTest(`files: a file of a type no field takes is 400`, ["client"], [
        `r = upload(client, SAMPLE_FILES[${pyStr(nobody)}][1], "nope.${SAMPLE_FILES[nobody]!.ext}", ${pyStr(nobody)})`,
        `assert r.status == 400, r.body`,
        `assert isinstance(r.body["error"], str)`,
      ], used),
    );
  return out;
}

/** The tests of one resource's file fields. */
function fieldFileTests(r: ModelResource, model: ApiModel, used: Set<string>, pyTest: typeof PyTest): string[] {
  const DL = hasWorkspaces(model) ? ", headers=headers_of(client, FILE_USER)" : "";
  const T = r.name;
  const m = moduleName(r);
  const P = pyStr(`/${r.path}`);
  const out: string[] = [];
  for (const f of fileFieldsOf(r)) {
    const k = `[${pyStr(f.name)}]`;
    out.push(
      ...pyTest(`${T}: ${f.name} keeps the id of its upload, and the file downloads`, ["client"], [
        `b = input_${m}(client)`,
        `b${k} = sample_file(client, ${pyStr(sampleTypeOf(f))})`,
        `row = post(client, ${P}, b)`,
        `assert row${k} == b${k}`,
        `assert client.get("/files/" + row${k}${DL}).status_code == 200`,
      ], used),
    );
    const wrong = typeFieldRefuses(f, model);
    if (wrong)
      out.push(
        ...pyTest(`${T}: ${f.name} refuses an upload of the wrong type`, ["client"], [
          `b = input_${m}(client)`,
          `b${k} = sample_file(client, ${pyStr(wrong)})`,
          `r = call(client, "POST", ${P}, b)`,
          `assert r.status == 400, r.body`,
          `assert r.body["field"] == ${pyStr(f.name)}`,
        ], used),
      );
    const over = overLimitFor(f, model);
    if (over)
      out.push(
        ...pyTest(`${T}: ${f.name} refuses an upload over its limit`, ["client"], [
          `sample = SAMPLE_FILES[${pyStr(over.type)}][1]`,
          `up = upload(client, sample + bytes(${over.size} - len(sample)), "big.${SAMPLE_FILES[over.type]!.ext}", ${pyStr(over.type)})`,
          `assert up.status == 201, up.body`,
          `b = input_${m}(client)`,
          `b${k} = up.body["id"]`,
          `r = call(client, "POST", ${P}, b)`,
          `assert r.status == 400, r.body`,
          `assert r.body["field"] == ${pyStr(f.name)}`,
        ], used),
      );
  }
  return out;
}

/** The tests of one resource's CSV export and import. */
function csvTests(r: ModelResource, model: ApiModel, used: Set<string>, pyTest: typeof PyTest): string[] {
  if (!r.csv) return [];
  const W = hasWorkspaces(model);
  const CSV_EXPORT = W ? `, headers=headers_of(client, ${JSON.stringify(userFor(model, csvRuleOf(r, "export")))})` : "";
  const CSV_IMPORT = W ? `, user=${JSON.stringify(userFor(model, csvRuleOf(r, "import")))}` : "";
  const T = r.name;
  const m = moduleName(r);
  const path = `/${r.path}`;
  const out: string[] = [];
  const columns = csvColumnsOf(r, model);
  if (r.csv.export) {
    out.push(
      ...pyTest(`${T}: GET ${path}.csv is a CSV with a header line and a line per row`, ["client"], [
        `row = make_${m}(client)`,
        `r = client.get(${pyStr(`${path}.csv`)}${CSV_EXPORT})`,
        `assert r.status_code == 200, r.text`,
        `assert r.headers["content-type"].startswith("text/csv")`,
        `assert r.headers["content-disposition"] == ${pyStr(`attachment; filename="${r.path}.csv"`)}`,
        `lines = r.text.strip().splitlines()`,
        `assert lines[0].split(",") == ${JSON.stringify(columns.map((c) => c.name))}`,
        `assert len(lines) >= 2 and any(line.startswith(row["id"] + ",") for line in lines), lines`,
      ], used),
    );
    const filter = csvFilterOf(r);
    if (filter)
      out.push(
        ...pyTest(`${T}: the CSV takes the list's filters`, ["client"], [
          `make_${m}(client)`,
          `everything = client.get(${pyStr(`${path}.csv`)}${CSV_EXPORT}).text.strip().splitlines()`,
          `none = client.get(${pyStr(`${path}.csv?${filter.name}=${encodeURIComponent(String(filter.value))}`)}${CSV_EXPORT})`,
          `assert none.status_code == 200`,
          `assert len(none.text.strip().splitlines()) == 1, "only the header"`,
          `assert len(everything) >= 2`,
        ], used),
      );
  }
  if (r.csv.import && !r.hooks?.length && !r.sm) {
    const names = columns.filter((c) => c.import).map((c) => c.name);
    const header = JSON.stringify(names);
    const blank = names.length > 1 ? csvBlankField(r) : undefined;
    const importPath = pyStr(`${path}/import`);
    out.push(
      ...pyTest(`${T}: POST ${path}/import creates every line of a CSV`, ["client", "db"], [
        `text = csv_text(${header}, [input_${m}(client), input_${m}(client)])`,
        `r = send_csv(client, ${importPath}, text${CSV_IMPORT})`,
        `assert r.status == 201, r.body`,
        `assert r.body == {"imported": 2}`,
        `with db.transaction() as conn:`,
        `    assert len(conn.execute(sa.select(${tableRef(r)})).all()) == 2`,
      ], used),
      ...pyTest(`${T}: a CSV with a bad line imports nothing and names the line`, ["client", "db"], [
        `good = input_${m}(client)`,
        `bad = input_${m}(client)`,
        ...(blank ? [`del bad[${pyStr(blank.name)}]`] : []),
        `text = csv_text(${header}, [good, bad])${blank ? "" : `[:-2] + ",extra\\r\\n"`}`,
        `r = send_csv(client, ${importPath}, text${CSV_IMPORT})`,
        `assert r.status == 400, r.body`,
        `assert r.body["error"].startswith("Line 3"), r.body`,
        ...(blank ? [`assert r.body["field"] == ${pyStr(blank.name)}`] : []),
        `with db.transaction() as conn:`,
        `    assert conn.execute(sa.select(${tableRef(r)})).all() == [], "nothing was imported"`,
      ], used),
      ...pyTest(`${T}: a CSV with a column nobody knows is 400 on line 1`, ["client"], [
        `r = send_csv(client, ${importPath}, "no_such_column\\r\\nx\\r\\n"${CSV_IMPORT})`,
        `assert r.status == 400, r.body`,
        `assert r.body["error"].startswith("Line 1")`,
      ], used),
      ...pyTest(`${T}: an import that is not text/csv is 400`, ["client"], [
        `r = send_csv(client, ${importPath}, ${pyStr(`${names.join(",")}\r\n`)}, "application/json"${CSV_IMPORT})`,
        `assert r.status == 400, r.body`,
      ], used),
    );
  }
  return out;
}
