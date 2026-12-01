import { test } from "node:test";
import assert from "node:assert/strict";
import type { Server } from "node:http";
import { openDatabase } from "../src/db/client.ts";
import { createApp } from "../src/server/app.ts";

async function start(): Promise<{ base: string; close: () => Promise<void> }> {
  const { client, db } = await openDatabase();
  const app = createApp(db);
  const server: Server = await new Promise((resolve) => {
    const s: Server = app.listen(0, () => resolve(s));
  });
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("no address");
  return {
    base: `http://127.0.0.1:${address.port}`,
    close: async () => {
      await new Promise<void>((resolve) => server.close(() => resolve()));
      await client.close();
    },
  };
}

async function post(base: string, body: unknown) {
  return fetch(`${base}/contacts`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

test("creates, reads and deletes a contact", async () => {
  const s = await start();
  try {
    const created = await post(s.base, { name: "Ada Park", email: "ada@example.com", phone: "555" });
    assert.equal(created.status, 201);
    const contact = (await created.json()) as { id: string; name: string; email: string; phone: string | null };
    assert.ok(contact.id);
    assert.equal(contact.name, "Ada Park");
    assert.equal(contact.email, "ada@example.com");
    assert.equal(contact.phone, "555");

    const found = await fetch(`${s.base}/contacts/${contact.id}`);
    assert.equal(found.status, 200);
    assert.deepEqual(await found.json(), contact);

    const deleted = await fetch(`${s.base}/contacts/${contact.id}`, { method: "DELETE" });
    assert.equal(deleted.status, 204);

    const gone = await fetch(`${s.base}/contacts/${contact.id}`);
    assert.equal(gone.status, 404);
    assert.deepEqual(await gone.json(), { error: "not found" });
  } finally {
    await s.close();
  }
});

test("phone is optional and an unknown id is not found", async () => {
  const s = await start();
  try {
    const created = await post(s.base, { name: "Bob", email: "bob@example.com" });
    assert.equal(created.status, 201);
    const contact = (await created.json()) as { phone: string | null };
    assert.equal(contact.phone, null);

    const missing = await fetch(`${s.base}/contacts/nope`);
    assert.equal(missing.status, 404);

    const missingDelete = await fetch(`${s.base}/contacts/nope`, { method: "DELETE" });
    assert.equal(missingDelete.status, 404);
  } finally {
    await s.close();
  }
});

test("rejects a blank name and a bad email with 400", async () => {
  const s = await start();
  try {
    for (const body of [
      { name: "   ", email: "a@b.co" },
      { name: "", email: "a@b.co" },
      { email: "a@b.co" },
      { name: "Cy", email: "not-an-email" },
      { name: "Cy", email: "cy@nodot" },
      { name: "Cy" },
      undefined,
    ]) {
      const res = await post(s.base, body);
      assert.equal(res.status, 400, JSON.stringify(body));
      const json = (await res.json()) as { error: string };
      assert.match(json.error, /^bad request: /);
    }
  } finally {
    await s.close();
  }
});

test("lists sorted by name ignoring case, with paging and totals", async () => {
  const s = await start();
  try {
    for (const name of ["carol", "Bob", "alice", "Dave", "Eve"]) {
      const res = await post(s.base, { name, email: `${name}@example.com` });
      assert.equal(res.status, 201);
    }

    const all = (await (await fetch(`${s.base}/contacts`)).json()) as {
      items: { name: string }[];
      total: number;
      limit: number;
      offset: number;
    };
    assert.equal(all.total, 5);
    assert.equal(all.limit, 20);
    assert.equal(all.offset, 0);
    assert.deepEqual(
      all.items.map((c) => c.name),
      ["alice", "Bob", "carol", "Dave", "Eve"],
    );

    const page = (await (await fetch(`${s.base}/contacts?limit=2&offset=2`)).json()) as {
      items: { name: string }[];
      total: number;
    };
    assert.equal(page.total, 5);
    assert.deepEqual(page.items.map((c) => c.name), ["carol", "Dave"]);

    const none = (await (await fetch(`${s.base}/contacts?limit=0`)).json()) as {
      items: unknown[];
      total: number;
    };
    assert.equal(none.items.length, 0);
    assert.equal(none.total, 5);
  } finally {
    await s.close();
  }
});

test("bad paging values are 400", async () => {
  const s = await start();
  try {
    for (const query of [
      "limit=101",
      "limit=-1",
      "limit=1.5",
      "limit=abc",
      "limit=",
      "offset=-2",
      "offset=x",
      "limit=1&limit=2",
    ]) {
      const res = await fetch(`${s.base}/contacts?${query}`);
      assert.equal(res.status, 400, query);
      const json = (await res.json()) as { error: string };
      assert.match(json.error, /^bad request: /);
    }
    const max = await fetch(`${s.base}/contacts?limit=100`);
    assert.equal(max.status, 200);
  } finally {
    await s.close();
  }
});

test("bad JSON and unknown routes answer JSON", async () => {
  const s = await start();
  try {
    const broken = await fetch(`${s.base}/contacts`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: "{not json",
    });
    assert.equal(broken.status, 400);
    assert.equal(((await broken.json()) as { error: string }).error.startsWith("bad request"), true);

    const unknown = await fetch(`${s.base}/nothing-here`);
    assert.equal(unknown.status, 404);
    assert.deepEqual(await unknown.json(), { error: "not found" });

    const root = await fetch(`${s.base}/`, { redirect: "manual" });
    assert.equal(root.status, 302);
    assert.equal(root.headers.get("location"), "/ui/");
  } finally {
    await s.close();
  }
});
