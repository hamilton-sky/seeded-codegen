import { after, before, describe, it } from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import { openDatabase } from "../src/db/client.ts";
import { createApp } from "../src/server/app.ts";

describe("contacts API", () => {
  let server: Server;
  let base = "";

  before(async () => {
    const db = await openDatabase();
    server = createApp(db).listen(0);
    await once(server, "listening");
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });

  after(async () => {
    server.closeAllConnections();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  });

  async function api(method: string, path: string, body?: unknown) {
    const res = await fetch(base + path, {
      method,
      headers: body === undefined ? {} : { "content-type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
      redirect: "manual",
    });
    const text = await res.text();
    return {
      status: res.status,
      json: text ? (JSON.parse(text) as any) : null,
      location: res.headers.get("location"),
    };
  }

  it("redirects / to /ui/", async () => {
    const r = await api("GET", "/");
    assert.equal(r.status, 302);
    assert.equal(r.location, "/ui/");
  });

  it("creates, reads and deletes a contact", async () => {
    const created = await api("POST", "/contacts", { name: "Ada Park", email: "ada@example.com", phone: "555" });
    assert.equal(created.status, 201);
    assert.equal(created.json.name, "Ada Park");
    assert.equal(created.json.phone, "555");

    const got = await api("GET", `/contacts/${created.json.id}`);
    assert.equal(got.status, 200);
    assert.equal(got.json.email, "ada@example.com");

    const del = await api("DELETE", `/contacts/${created.json.id}`);
    assert.equal(del.status, 204);
    assert.equal(del.json, null);

    const gone = await api("GET", `/contacts/${created.json.id}`);
    assert.equal(gone.status, 404);
    assert.equal(typeof gone.json.error, "string");
  });

  it("creates a contact without a phone", async () => {
    const r = await api("POST", "/contacts", { name: "No Phone", email: "np@example.com" });
    assert.equal(r.status, 201);
    assert.equal(r.json.phone, null);
  });

  it("rejects bad contact input with 400", async () => {
    const bodies = [
      { name: "   ", email: "a@b.co" },
      { name: "X", email: "not-an-email" },
      { name: "X", email: "a@b" },
      { email: "a@b.co" },
    ];
    for (const body of bodies) {
      const r = await api("POST", "/contacts", body);
      assert.equal(r.status, 400, JSON.stringify(body));
      assert.equal(typeof r.json.error, "string");
    }
    const noBody = await api("POST", "/contacts");
    assert.equal(noBody.status, 400);
  });

  it("rejects malformed JSON with 400", async () => {
    const res = await fetch(`${base}/contacts`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: "{",
    });
    assert.equal(res.status, 400);
    assert.equal(typeof ((await res.json()) as { error: unknown }).error, "string");
  });

  it("lists sorted by name ignoring case, with paging and total", async () => {
    for (const name of ["bob", "Alice", "carol", "Dave"]) {
      await api("POST", "/contacts", { name, email: `${name}@example.com` });
    }
    const all = await api("GET", "/contacts?limit=100");
    assert.equal(all.status, 200);
    assert.equal(all.json.total, all.json.items.length);
    const lower = all.json.items.map((c: { name: string }) => c.name.toLowerCase());
    assert.deepEqual(lower, [...lower].sort());

    const page = await api("GET", "/contacts?limit=2&offset=1");
    assert.equal(page.status, 200);
    assert.equal(page.json.total, all.json.total);
    assert.deepEqual(page.json.items, all.json.items.slice(1, 3));

    const defaults = await api("GET", "/contacts");
    assert.ok(defaults.json.items.length <= 20);
  });

  it("rejects bad paging parameters with 400", async () => {
    for (const q of ["limit=-1", "limit=1.5", "limit=101", "limit=", "offset=abc", "offset=-2"]) {
      const r = await api("GET", `/contacts?${q}`);
      assert.equal(r.status, 400, q);
      assert.equal(typeof r.json.error, "string");
    }
  });

  it("answers 404 JSON for unknown ids and routes", async () => {
    const got = await api("GET", "/contacts/nope");
    assert.equal(got.status, 404);
    assert.equal(typeof got.json.error, "string");

    const del = await api("DELETE", "/contacts/nope");
    assert.equal(del.status, 404);

    const route = await api("GET", "/nothing-here");
    assert.equal(route.status, 404);
    assert.equal(typeof route.json.error, "string");
  });
});
