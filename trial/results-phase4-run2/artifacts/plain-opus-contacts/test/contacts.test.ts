import { after, before, describe, test } from "node:test";
import assert from "node:assert/strict";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import { openDb } from "../src/db/client.ts";
import { createApp } from "../src/server/app.ts";
import { contactInputSchema } from "../src/shared/contacts.ts";

let server: Server;
let base: string;
let closeDb: () => Promise<void>;

before(async () => {
  const { db, close } = await openDb();
  closeDb = close;
  server = createApp(db).listen(0);
  await new Promise<void>((resolve) => server.once("listening", () => resolve()));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

after(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()));
  await closeDb();
});

async function post(body: unknown) {
  const response = await fetch(`${base}/contacts`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  return { status: response.status, body: (await response.json()) as any };
}

describe("shared schema", () => {
  test("accepts a valid contact and normalises an empty phone", () => {
    const parsed = contactInputSchema.parse({ name: "Ada", email: "ada@example.com", phone: "" });
    assert.deepEqual(parsed, { name: "Ada", email: "ada@example.com", phone: null });
  });
  test("rejects a blank name and a bad email", () => {
    assert.equal(contactInputSchema.safeParse({ name: "  ", email: "a@b.co" }).success, false);
    assert.equal(contactInputSchema.safeParse({ name: "A", email: "nope" }).success, false);
    assert.equal(contactInputSchema.safeParse({ name: "A", email: "a@b" }).success, false);
  });
});

describe("contacts API", () => {
  test("creates, looks up and deletes a contact", async () => {
    const created = await post({ name: "Grace", email: "grace@example.com", phone: "555-1234" });
    assert.equal(created.status, 201);
    assert.equal(typeof created.body.id, "string");
    assert.equal(created.body.phone, "555-1234");

    const found = await fetch(`${base}/contacts/${created.body.id}`);
    assert.equal(found.status, 200);
    assert.deepEqual(await found.json(), created.body);

    const deleted = await fetch(`${base}/contacts/${created.body.id}`, { method: "DELETE" });
    assert.equal(deleted.status, 204);
    assert.equal(await deleted.text(), "");

    const gone = await fetch(`${base}/contacts/${created.body.id}`);
    assert.equal(gone.status, 404);
    assert.equal(typeof (await gone.json() as any).error, "string");
  });

  test("rejects invalid bodies with 400", async () => {
    for (const body of [{}, { name: "", email: "x@y.z" }, { name: "A", email: "bad" }, { email: "x@y.z" }, [1]]) {
      const result = await post(body);
      assert.equal(result.status, 400, JSON.stringify(body));
      assert.equal(typeof result.body.error, "string");
    }
    const malformed = await fetch(`${base}/contacts`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: "{",
    });
    assert.equal(malformed.status, 400);
    assert.equal(typeof (await malformed.json() as any).error, "string");
  });

  test("unknown ids and routes are 404 JSON", async () => {
    const missing = await fetch(`${base}/contacts/nope`);
    assert.equal(missing.status, 404);
    assert.equal(typeof (await missing.json() as any).error, "string");
    const del = await fetch(`${base}/contacts/nope`, { method: "DELETE" });
    assert.equal(del.status, 404);
    const route = await fetch(`${base}/nowhere`);
    assert.equal(route.status, 404);
    assert.equal(typeof (await route.json() as any).error, "string");
  });

  test("lists sorted case-insensitively with paging", async () => {
    for (const name of ["charlie", "Bravo", "alpha", "Delta"]) {
      await post({ name, email: `${name.toLowerCase()}@example.com` });
    }
    const all = (await (await fetch(`${base}/contacts`)).json()) as any;
    assert.equal(all.total, 4);
    assert.deepEqual(
      all.items.map((c: { name: string }) => c.name),
      ["alpha", "Bravo", "charlie", "Delta"],
    );
    const page = (await (await fetch(`${base}/contacts?limit=2&offset=1`)).json()) as any;
    assert.equal(page.total, 4);
    assert.deepEqual(
      page.items.map((c: { name: string }) => c.name),
      ["Bravo", "charlie"],
    );
  });

  test("rejects bad paging parameters", async () => {
    for (const query of ["limit=101", "limit=-1", "limit=1.5", "limit=abc", "offset=-2", "offset=x", "limit="]) {
      const response = await fetch(`${base}/contacts?${query}`);
      assert.equal(response.status, 400, query);
      assert.equal(typeof (await response.json() as any).error, "string");
    }
    assert.equal((await fetch(`${base}/contacts?limit=100&offset=0`)).status, 200);
  });

  test("/ redirects to /ui/", async () => {
    const response = await fetch(`${base}/`, { redirect: "manual" });
    assert.equal(response.status, 302);
    assert.equal(response.headers.get("location"), "/ui/");
  });
});
