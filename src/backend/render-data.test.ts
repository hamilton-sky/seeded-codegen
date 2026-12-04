import { test } from "node:test";
import { strict as assert } from "node:assert";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { validateApiSpec, type ApiSpec } from "../http/spec";
import { buildApiModel, type ApiModel } from "../http/generate";
import { kebab, snake, tableConst, tableSqlName } from "./names";
import { renderZod } from "./render-zod";
import { renderDrizzle, renderSchemaIndex } from "./render-drizzle";

const examples = join(__dirname, "..", "..", "examples", "http");

function load(name: string): ApiModel {
  const spec = JSON.parse(readFileSync(join(examples, `${name}.spec.json`), "utf8")) as ApiSpec;
  assert.deepEqual(validateApiSpec(spec), [], `${name} spec is valid`);
  return buildApiModel(spec);
}

function renderAll(model: ApiModel): Map<string, string> {
  const files = new Map<string, string>();
  for (const r of model.resources) {
    files.set(`src/shared/${kebab(r.name)}.ts`, renderZod(r, model));
    files.set(`src/db/${kebab(r.name)}-schema.ts`, renderDrizzle(r, model));
  }
  files.set("src/db/schema.ts", renderSchemaIndex(model));
  return files;
}

function file(files: Map<string, string>, path: string): string {
  const text = files.get(path);
  assert.ok(text !== undefined, `${path} is rendered`);
  return text;
}

/** The text of `export const <name> = z.object({ ... });`. */
function block(text: string, name: string): string {
  const start = text.indexOf(`export const ${name} = z.object({`);
  assert.ok(start >= 0, `${name} is exported`);
  return text.slice(start, text.indexOf("});", start) + 3);
}

const EXAMPLES = ["todos", "books", "contacts", "inventory", "blog"];

test("names", () => {
  assert.equal(kebab("BlogPost"), "blog-post");
  assert.equal(kebab("Item"), "item");
  assert.equal(snake("authorId"), "author_id");
  assert.equal(snake("title"), "title");
  assert.equal(tableConst("authors"), "authors");
  assert.equal(tableConst("blog-posts"), "blogPosts");
  assert.equal(tableSqlName("blog-posts"), "blog_posts");
});

test("every example renders, zod files import only zod, drizzle files import with .ts extensions", () => {
  for (const name of EXAMPLES) {
    const model = load(name);
    for (const r of model.resources) {
      const zod = renderZod(r, model);
      const imports = zod.split("\n").filter((l) => l.startsWith("import "));
      assert.deepEqual(imports, [`import { z } from "zod";`], `${name}/${r.name} zod imports`);
      for (const op of ["create", "replace", "update"]) {
        assert.match(zod, new RegExp(`export const ${op}${r.name}Schema = z\\.object\\(\\{`));
        const T = `${op[0]!.toUpperCase()}${op.slice(1)}${r.name}`;
        assert.ok(zod.includes(`export type ${T} = z.infer<typeof ${op}${r.name}Schema>;`), `${T} type`);
      }
      const db = renderDrizzle(r, model);
      for (const l of db.split("\n").filter((x) => x.startsWith("import ") && x.includes(`"./`))) assert.match(l, /\.ts";$/, l);
      assert.ok(db.includes(`import { id, createdAt } from "./columns.ts";`));
      assert.ok(db.includes(`export const ${tableConst(r.path)} = pgTable(\n  "${tableSqlName(r.path)}",`), `${r.name} pgTable`);
      assert.ok(db.includes(`    id: id(),\n    createdAt: createdAt(),\n`));
      assert.ok(db.includes(`export type ${r.name} = typeof ${tableConst(r.path)}.$inferSelect;`));
    }
  }
});

test("books: isbn is unique, price has a >= 0 check and a zod minimum", () => {
  const files = renderAll(load("books"));
  const db = file(files, "src/db/book-schema.ts");
  assert.ok(db.includes(`    isbn: text("isbn").notNull().unique(),`), db);
  assert.ok(db.includes(`    price: doublePrecision("price").notNull(),`), db);
  assert.ok(db.includes("check(\"books_price_min\", sql`${t.price} >= 0`)"), db);
  assert.ok(!db.includes("books_price_max"));
  const zod = file(files, "src/shared/book.ts");
  assert.ok(zod.includes(`.min(0, { error: "Price must be 0 or more" })`), zod);
  assert.ok(zod.includes(`"Enter a title"`) && zod.includes(`"Title must be text"`), zod);
  assert.ok(zod.includes(`.refine((v) => v.trim() !== "", { error: "Enter a title" })`), zod);
});

test("inventory: quantity is an integer column with default 0, sku is refused on update and replace", () => {
  const files = renderAll(load("inventory"));
  const db = file(files, "src/db/item-schema.ts");
  assert.ok(db.includes(`    quantity: integer("quantity").notNull().default(0),`), db);
  assert.ok(db.includes("check(\"items_quantity_min\", sql`${t.quantity} >= 0`)"), db);
  assert.ok(db.includes(`    sku: text("sku").notNull().unique(),`), db);
  const zod = file(files, "src/shared/item.ts");
  assert.ok(zod.includes(`.int({ error: "Quantity must be a whole number" })`), zod);
  const refused = `  sku: z.never({ error: "Sku can't be changed" }).optional(),`;
  assert.ok(block(zod, "updateItemSchema").includes(refused), zod);
  assert.ok(block(zod, "replaceItemSchema").includes(refused), zod);
  assert.ok(block(zod, "createItemSchema").includes(`  sku: fields.sku,`), zod);
  // default: may be left out on create, required on replace, optional on update
  assert.ok(block(zod, "createItemSchema").includes(`  quantity: fields.quantity.optional(),`), zod);
  assert.ok(block(zod, "replaceItemSchema").includes(`  quantity: fields.quantity,`), zod);
  assert.ok(block(zod, "updateItemSchema").includes(`  quantity: fields.quantity.optional(),`), zod);
});

test("blog: posts.author_id references authors.id with restrict, and posts imports the author table", () => {
  const files = renderAll(load("blog"));
  const db = file(files, "src/db/post-schema.ts");
  assert.ok(db.includes(`import { authors } from "./author-schema.ts";`), db);
  assert.ok(db.includes(`    authorId: text("author_id").notNull().references(() => authors.id, { onDelete: "restrict" }),`), db);
  assert.ok(db.includes(`    published: boolean("published").notNull().default(false),`), db);
  const zod = file(files, "src/shared/post.ts");
  assert.ok(zod.includes(`"Choose an author"`), zod);
  assert.ok(block(zod, "updatePostSchema").includes(`  authorId: fields.authorId.optional(),`), zod);
  assert.ok(block(zod, "createPostSchema").includes(`  authorId: fields.authorId,`), zod);
  assert.equal(file(files, "src/db/schema.ts").split("\n").filter((l) => l.startsWith("export ")).join("\n"), `export * from "./author-schema.ts";\nexport * from "./post-schema.ts";`);
});

test("contacts: phone is optional everywhere, email uses v2's regex", () => {
  const files = renderAll(load("contacts"));
  const zod = file(files, "src/shared/contact.ts");
  for (const s of ["createContactSchema", "replaceContactSchema", "updateContactSchema"]) assert.ok(block(zod, s).includes(`  phone: fields.phone.optional(),`), `${s}\n${zod}`);
  assert.ok(zod.includes(String.raw`.regex(/^[^\s@]+@[^\s@]+\.[^\s@]+$/, { error: "Email must be an email address, like name@example.com" })`), zod);
  assert.ok(!zod.includes("z.email("));
  // An optional string may be blank, as in v2.
  assert.ok(!fieldLine(zod, "phone").includes(`v.trim() !== ""`), zod);
  const db = file(files, "src/db/contact-schema.ts");
  assert.ok(db.includes(`    phone: text("phone"),`), db);
  assert.ok(db.includes(`    email: text("email").notNull(),`), db);
});

test("rendering twice gives the same text", () => {
  for (const name of EXAMPLES) assert.deepEqual(renderAll(load(name)), renderAll(load(name)), name);
});

test("a field named createdAt clashes with the generated column and is refused", () => {
  const spec: ApiSpec = { resources: [{ name: "Note", path: "notes", fields: [{ name: "createdAt", type: "string" }], refs: [], operations: ["create"], filters: [], counters: [] }] };
  const model = buildApiModel(spec);
  assert.throws(() => renderDrizzle(model.resources[0]!, model), /Note\.createdAt/);
});

test("a ref or field named id clashes with the generated primary key and is refused", () => {
  const spec: ApiSpec = {
    resources: [
      { name: "Author", path: "authors", fields: [{ name: "name", type: "string" }], refs: [], operations: ["create"], filters: [], counters: [] },
      { name: "Post", path: "posts", fields: [], refs: [{ resource: "Author", field: "id", onDelete: "restrict" }], operations: ["create"], filters: [], counters: [] },
    ],
  };
  assert.deepEqual(validateApiSpec(spec), [], "the spec schema lets a ref be called id");
  const model = buildApiModel(spec);
  assert.throws(() => renderDrizzle(model.resources[1]!, model), /Post\.id is generated/);
  assert.throws(() => renderSchemaIndex(model), /Post\.id is generated/);
});

test("a path that does not give a valid table name is refused", () => {
  for (const path of ["a--b", "posts-"]) {
    const spec: ApiSpec = { resources: [{ name: "Note", path, fields: [{ name: "title", type: "string" }], refs: [], operations: ["create"], filters: [], counters: [] }] };
    assert.deepEqual(validateApiSpec(spec), [], `the spec schema allows the path ${path}`);
    const model = buildApiModel(spec);
    assert.throws(() => renderDrizzle(model.resources[0]!, model), (e: Error) => e.message.startsWith(`Note: path "${path}"`) && e.message.includes("not a valid table name"), path);
  }
});

test("integer fields are held to Postgres integer's range unless the spec is tighter", () => {
  const zod = renderZod(load("inventory").resources.find((r) => r.name === "Item")!, load("inventory"));
  assert.ok(zod.includes(`.max(2147483647, { error: "Quantity must be 2147483647 or less" })`), zod);
  assert.ok(!zod.includes("-2147483648"), "quantity's own min 0 is kept, not widened");
  const spec: ApiSpec = { resources: [{ name: "Note", path: "notes", fields: [{ name: "rank", type: "integer", max: 10 }, { name: "score", type: "number" }], refs: [], operations: ["create"], filters: [], counters: [] }] };
  const model = buildApiModel(spec);
  const text = renderZod(model.resources[0]!, model);
  assert.ok(text.includes(`.min(-2147483648, { error: "Rank must be -2147483648 or more" }).max(10, { error: "Rank must be 10 or less" })`), text);
  assert.ok(!/score: .*2147483647/.test(text), "number fields are doublePrecision and get no integer bound");
});

// ---------- field options (spec.md § Interfaces, "The spec's field options") ----------

/** A model of one Event with two date fields and two values fields, one of them with a default. */
function eventModel(): ApiModel {
  const spec = {
    resources: [
      {
        name: "Event",
        path: "events",
        fields: [
          { name: "name", type: "string" },
          { name: "start", type: "string", format: "date" },
          { name: "end", type: "string", format: "date", optional: true },
          { name: "kind", type: "string", values: ["talk", "workshop", "panel"] },
          { name: "level", type: "string", values: ["easy", "hard"], default: "hard" },
        ],
        refs: [],
        operations: ["create", "list", "get", "update", "delete"],
        filters: [],
        counters: [],
      },
    ],
  } as unknown as ApiSpec;
  assert.deepEqual(validateApiSpec(spec), [], "the spec is valid");
  return buildApiModel(spec);
}

/** The line of `fields` that declares one field in a rendered zod module. */
function fieldLine(zod: string, name: string): string {
  const line = zod.split("\n").find((l) => l.startsWith(`  ${name}: z.`));
  assert.ok(line, `${name} is declared in fields:\n${zod}`);
  return line;
}

/** The predicate of the `.refine(...)` whose error is `message`, as a function (the generated text is plain JS). */
function refine(line: string, message: string): (v: string) => boolean {
  const tail = `, { error: ${JSON.stringify(message)} })`;
  const end = line.indexOf(tail);
  assert.ok(end > 0, `a check with the message ${JSON.stringify(message)} in:\n${line}`);
  const start = line.lastIndexOf(".refine(", end);
  assert.ok(start >= 0, `the check with ${JSON.stringify(message)} is a .refine(...):\n${line}`);
  return new Function(`return ${line.slice(start + ".refine(".length, end)};`)() as (v: string) => boolean;
}

test("format date: a pattern and calendar check answering <field> must be a date written YYYY-MM-DD", () => {
  const model = eventModel();
  const zod = renderZod(model.resources[0]!, model);
  for (const name of ["start", "end"]) {
    const isDate = refine(fieldLine(zod, name), `${name === "start" ? "Start" : "End"} must be a real date, written like 2030-01-31`);
    for (const v of ["2031-02-28", "2032-02-29", "2030-01-01", "1970-01-01", "9999-12-31"]) assert.equal(isDate(v), true, v);
    for (const v of ["2031-02-30", "2031-02-29", "2031-04-31", "2031-13-01", "2031-00-10", "2031-3-1", "01/03/2031", "2031-03-01T10:00", "tomorrow", "", "start-1"]) {
      assert.equal(isDate(v), false, v);
    }
  }
  // The check is in fields, so every schema (create, replace, update) uses it; end stays optional.
  assert.ok(block(zod, "createEventSchema").includes(`  start: fields.start,`), zod);
  assert.ok(block(zod, "createEventSchema").includes(`  end: fields.end.optional(),`), zod);
  assert.ok(block(zod, "updateEventSchema").includes(`  start: fields.start.optional(),`), zod);
});

test("values: a check answering <field> must be one of <a>, <b>, ...; the field stays a string", () => {
  const model = eventModel();
  const zod = renderZod(model.resources[0]!, model);
  const kind = fieldLine(zod, "kind");
  assert.match(kind, /^  kind: z\.string\(/, "a values field is a z.string(), so its type stays string");
  const oneOf = refine(kind, "Kind must be one of: talk, workshop, panel");
  for (const v of ["talk", "workshop", "panel"]) assert.equal(oneOf(v), true, v);
  for (const v of ["Talk", "talk ", "party", "", "talk, workshop"]) assert.equal(oneOf(v), false, v);
  const level = refine(fieldLine(zod, "level"), "Level must be one of: easy, hard");
  assert.equal(level("hard"), true);
  assert.equal(level("medium"), false);
  assert.ok(block(zod, "createEventSchema").includes(`  level: fields.level.optional(),`), "a default may be left out on create");
  assert.ok(!fieldLine(zod, "name").includes("must be one of") && !fieldLine(zod, "name").includes("must be a real date"), "a plain string gets neither check");
});

test("field options leave the five example specs' zod modules as they were", () => {
  for (const name of EXAMPLES) {
    const files = renderAll(load(name));
    for (const [path, text] of files) {
      if (!path.startsWith("src/shared/")) continue;
      assert.ok(!text.includes("must be a real date") && !text.includes("must be one of"), `${name}: ${path}`);
    }
  }
});
