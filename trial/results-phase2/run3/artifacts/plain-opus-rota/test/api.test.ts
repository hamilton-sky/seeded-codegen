import { after, before, describe, it } from "node:test";
import assert from "node:assert/strict";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import { openDb } from "../src/db/client.ts";
import { createApp } from "../src/server/app.ts";

let server: Server;
let base = "";

before(async () => {
  const { db } = await openDb();
  server = createApp(db).listen(0);
  await new Promise((r) => server.once("listening", r));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
after(() => server.close());

const coord = { "x-user-id": "boss", "x-user-role": "coordinator" };

async function call(method: string, path: string, body?: unknown, headers: Record<string, string> = coord) {
  const res = await fetch(base + path, {
    method,
    headers: { "content-type": "application/json", ...headers },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  return { status: res.status, body: text ? JSON.parse(text) : null };
}

const shift = (startH: number, endH: number, cap = 2) => ({
  title: "Sorting",
  startsAt: `2031-05-03T${String(startH).padStart(2, "0")}:00:00Z`,
  endsAt: `2031-05-03T${String(endH).padStart(2, "0")}:00:00Z`,
  cap,
});

describe("volunteer rota API", () => {
  it("adds volunteers with the right permissions", async () => {
    const anon = await call("POST", "/volunteers", { fullName: "Ann", phone: "555 0100", userName: "ann" }, {});
    assert.equal(anon.status, 401);
    const other = await call("POST", "/volunteers", { fullName: "Ann", phone: "555 0100", userName: "ann" }, { "x-user-id": "bob" });
    assert.equal(other.status, 403);
    const self = await call("POST", "/volunteers", { fullName: "Ann Lee", phone: "555 0100", userName: "ann" }, { "x-user-id": "ann" });
    assert.equal(self.status, 201);
    assert.equal(self.body.shiftCount, 0);
    const dup = await call("POST", "/volunteers", { fullName: "Ann Two", phone: "555 0100", userName: "ann" });
    assert.equal(dup.status, 409);
    const bad = await call("POST", "/volunteers", { fullName: "A", phone: "555", userName: "x" });
    assert.equal(bad.status, 400);
    assert.ok(bad.body.error);
  });

  it("validates shifts", async () => {
    assert.equal((await call("POST", "/shifts", { ...shift(9, 12), startsAt: "2031-05-03T09:00:00" })).status, 400);
    assert.equal((await call("POST", "/shifts", shift(6, 19))).status, 400);
    assert.equal((await call("POST", "/shifts", { ...shift(9, 12), startsAt: "2020-01-01T09:00:00Z", endsAt: "2020-01-01T10:00:00Z" })).status, 400);
    assert.equal((await call("POST", "/shifts", shift(9, 12), { "x-user-id": "ann" })).status, 403);
    const ok = await call("POST", "/shifts", { ...shift(9, 12), startsAt: "2031-05-03T11:00:00+02:00", status: "cancelled" });
    assert.equal(ok.status, 201);
    assert.equal(ok.body.startsAt, "2031-05-03T09:00:00Z");
    assert.equal(ok.body.status, "open");
    assert.equal(ok.body.spotsLeft, 2);
  });

  it("enforces sign-up rules", async () => {
    const v1 = (await call("POST", "/volunteers", { fullName: "Cat Ng", phone: "555 0101", userName: "cat" })).body;
    const v2 = (await call("POST", "/volunteers", { fullName: "Dan Ox", phone: "555 0102", userName: "dan" })).body;
    const v3 = (await call("POST", "/volunteers", { fullName: "Eve Po", phone: "555 0103", userName: "eve" })).body;
    const s1 = (await call("POST", "/shifts", { ...shift(13, 15, 2), title: "Van" })).body;
    const s2 = (await call("POST", "/shifts", { ...shift(14, 16, 2), title: "Overlap" })).body;
    const s3 = (await call("POST", "/shifts", { ...shift(15, 17, 2), title: "Next" })).body;

    assert.equal((await call("POST", "/signups", { shiftId: s1.id, volunteerId: v1.id }, { "x-user-id": "dan" })).status, 403);
    const a = await call("POST", "/signups", { shiftId: s1.id, volunteerId: v1.id }, { "x-user-id": "cat" });
    assert.equal(a.status, 201);
    assert.equal(a.body.signedUpBy, "cat");
    assert.equal((await call("POST", "/signups", { shiftId: s1.id, volunteerId: v1.id })).status, 409);
    assert.equal((await call("POST", "/signups", { shiftId: s2.id, volunteerId: v1.id })).status, 409);
    assert.equal((await call("POST", "/signups", { shiftId: s3.id, volunteerId: v1.id })).status, 201);
    assert.equal((await call("POST", "/signups", { shiftId: "nope", volunteerId: v1.id })).status, 400);
    assert.equal((await call("POST", "/signups", { shiftId: s1.id, volunteerId: v2.id })).status, 201);
    assert.equal((await call("POST", "/signups", { shiftId: s1.id, volunteerId: v3.id })).status, 409);

    const s1now = (await call("GET", `/shifts/${s1.id}`)).body;
    assert.equal(s1now.filled, 2);
    assert.equal(s1now.spotsLeft, 0);
    assert.equal((await call("PATCH", `/shifts/${s1.id}`, { cap: 1 })).status, 409);
    assert.equal((await call("PATCH", `/shifts/${s1.id}`, { endsAt: "2031-05-03T16:00:00Z" })).status, 409);
    assert.equal((await call("DELETE", `/shifts/${s1.id}`)).status, 409);

    const cancel = await call("POST", `/signups/${a.body.id}/cancel`, undefined, { "x-user-id": "cat" });
    assert.equal(cancel.status, 200);
    assert.equal(cancel.body.status, "cancelled");
    assert.equal((await call("POST", "/signups", { shiftId: s1.id, volunteerId: v3.id })).status, 201);

    const cancelled = await call("POST", `/shifts/${s1.id}/cancel`);
    assert.equal(cancelled.status, 200);
    assert.equal(cancelled.body.status, "cancelled");
    assert.equal(cancelled.body.filled, 0);
    const list = (await call("GET", `/signups?shiftId=${s1.id}&status=confirmed`)).body;
    assert.equal(list.length, 0);
    assert.equal((await call("POST", "/signups", { shiftId: s1.id, volunteerId: v1.id })).status, 409);

    const vol = (await call("GET", `/volunteers/${v1.id}`)).body;
    assert.equal(vol.shiftCount, 1);
    assert.equal((await call("GET", "/shifts/nope/signups")).status, 404);
    assert.equal((await call("DELETE", `/volunteers/${v1.id}`)).status, 204);
    assert.equal((await call("GET", `/signups?volunteerId=${v1.id}`)).body.length, 0);
  });

  it("redirects / to the UI and serves client routes", async () => {
    const res = await fetch(base + "/", { redirect: "manual" });
    assert.ok(res.status >= 300 && res.status < 400);
    assert.equal(res.headers.get("location"), "/ui/");
    const page = await fetch(base + "/ui/shifts/new");
    if (page.status === 200) {
      assert.match(await page.text(), /<div id="root">/);
    } else {
      assert.equal(page.status, 503); // the UI has not been built in this checkout
      await page.text();
    }
    const missing = await fetch(base + "/ui/assets/nope.js");
    assert.equal(missing.status, 404);
    assert.ok(((await missing.json()) as { error: string }).error);
    const bad = await fetch(base + "/shifts", {
      method: "POST",
      headers: { "content-type": "application/json", ...coord },
      body: "{bad",
    });
    assert.equal(bad.status, 400);
    assert.ok(((await bad.json()) as { error: string }).error);
  });

  it("filters shifts in time order", async () => {
    const open = (await call("GET", "/shifts?status=open&spotsLeft.gte=1&startsAt.gte=2031-05-03T12:00:00Z")).body;
    assert.ok(open.length > 0);
    for (const s of open) assert.ok(s.status === "open" && s.spotsLeft >= 1);
    const times = open.map((s: { startsAt: string }) => s.startsAt);
    assert.deepEqual([...times].sort(), times);
    assert.equal((await call("GET", "/nope")).status, 404);
  });
});
