import { after, before, describe, it } from "node:test";
import assert from "node:assert/strict";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import { openDb } from "../src/db/client.ts";
import { createApp } from "../src/server/app.ts";

let server: Server;
let base = "";
let close: () => Promise<void>;

const coord = { "x-user-id": "boss", "x-user-role": "coordinator" };
const as = (user: string) => ({ "x-user-id": user });

async function call(method: string, path: string, body?: unknown, headers: Record<string, string> = {}) {
  const res = await fetch(base + path, {
    method,
    headers: { ...(body !== undefined ? { "content-type": "application/json" } : {}), ...headers },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  return { status: res.status, body: text ? JSON.parse(text) : null };
}

const future = (hours: number) => {
  const d = new Date(Date.UTC(2031, 4, 3, 9, 0, 0) + hours * 3600_000);
  return d.toISOString().replace(".000Z", "Z");
};

before(async () => {
  const opened = await openDb();
  close = opened.close;
  server = createApp(opened.db).listen(0);
  await new Promise((r) => server.once("listening", r));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

after(async () => {
  await new Promise((r) => server.close(r));
  await close();
});

describe("volunteer rota API", () => {
  it("redirects / to /ui/", async () => {
    const res = await fetch(base + "/", { redirect: "manual" });
    assert.equal(res.status, 302);
    assert.equal(res.headers.get("location"), "/ui/");
  });

  it("serves the built UI and JSON errors", async () => {
    for (const path of ["/ui/", "/ui/shifts/new", "/ui/volunteers/abc/edit"]) {
      const res = await fetch(base + path);
      assert.equal(res.status, 200, path);
      assert.match(res.headers.get("content-type") ?? "", /html/);
      assert.match(await res.text(), /panel-frame-theme/);
    }
    const missing = await call("GET", "/nowhere");
    assert.equal(missing.status, 404);
    assert.equal(typeof missing.body.error, "string");
    const res = await fetch(base + "/signups", {
      method: "POST",
      headers: { "content-type": "application/json", "x-user-id": "a" },
      body: "{bad",
    });
    assert.equal(res.status, 400);
    assert.equal(typeof (await res.json()).error, "string");
  });

  it("adds volunteers with the right permissions", async () => {
    const body = { fullName: "Ada Park", phone: "+44 7700 900123", userName: "ada" };
    assert.equal((await call("POST", "/volunteers", body)).status, 401);
    assert.equal((await call("POST", "/volunteers", body, as("bob"))).status, 403);
    const ok = await call("POST", "/volunteers", body, as("ada"));
    assert.equal(ok.status, 201);
    assert.equal(ok.body.shiftCount, 0);
    assert.equal((await call("POST", "/volunteers", body, coord)).status, 409);
    assert.equal((await call("POST", "/volunteers", { ...body, fullName: "A", userName: "x" }, coord)).status, 400);
    const err = await call("GET", "/volunteers/nope");
    assert.equal(err.status, 404);
    assert.equal(typeof err.body.error, "string");
  });

  it("runs shifts and sign-ups by the rules", async () => {
    const a = await call("POST", "/volunteers", { fullName: "Bea Lin", phone: "0123 456789", userName: "bea" }, coord);
    const b = await call("POST", "/volunteers", { fullName: "Cy Moss", phone: "0123 456780", userName: "cy" }, coord);
    assert.equal((await call("POST", "/shifts", { title: "Sort", startsAt: future(0), endsAt: future(2), cap: 1 }, as("bea"))).status, 403);
    assert.equal((await call("POST", "/shifts", { title: "Sort", startsAt: "2031-05-03T09:00:00", endsAt: future(2), cap: 1 }, coord)).status, 400);
    assert.equal((await call("POST", "/shifts", { title: "Sort", startsAt: future(0), endsAt: future(13), cap: 1 }, coord)).status, 400);
    assert.equal((await call("POST", "/shifts", { title: "Old", startsAt: "2020-01-01T09:00:00Z", endsAt: "2020-01-01T10:00:00Z", cap: 1 }, coord)).status, 400);
    const s1 = await call("POST", "/shifts", { title: "Sort", startsAt: "2031-05-03T11:00:00+02:00", endsAt: future(2), cap: 1, status: "cancelled" }, coord);
    assert.equal(s1.status, 201);
    assert.equal(s1.body.startsAt, future(0));
    assert.equal(s1.body.status, "open");
    assert.equal(s1.body.spotsLeft, 1);
    const s2 = await call("POST", "/shifts", { title: "Drive", startsAt: future(2), endsAt: future(4), cap: 3 }, coord);
    const s3 = await call("POST", "/shifts", { title: "Overlap", startsAt: future(1), endsAt: future(3), cap: 3 }, coord);

    assert.equal((await call("POST", "/signups", { shiftId: s1.body.id, volunteerId: a.body.id }, as("cy"))).status, 403);
    const su = await call("POST", "/signups", { shiftId: s1.body.id, volunteerId: a.body.id }, as("bea"));
    assert.equal(su.status, 201);
    assert.equal(su.body.signedUpBy, "bea");
    assert.equal((await call("POST", "/signups", { shiftId: s1.body.id, volunteerId: b.body.id }, coord)).status, 409);
    assert.equal((await call("POST", "/signups", { shiftId: s2.body.id, volunteerId: a.body.id }, as("bea"))).status, 201);
    assert.equal((await call("POST", "/signups", { shiftId: s3.body.id, volunteerId: a.body.id }, as("bea"))).status, 409);
    assert.equal((await call("POST", "/signups", { shiftId: "nope", volunteerId: a.body.id }, coord)).status, 400);

    assert.equal((await call("PATCH", `/shifts/${s1.body.id}`, { endsAt: future(3) }, coord)).status, 409);
    assert.equal((await call("PATCH", `/shifts/${s2.body.id}`, { cap: 0 }, coord)).status, 400);
    assert.equal((await call("PATCH", `/shifts/${s2.body.id}`, { title: "Drive van" }, coord)).body.title, "Drive van");
    assert.equal((await call("DELETE", `/shifts/${s1.body.id}`, undefined, coord)).status, 409);

    const vol = await call("GET", `/volunteers/${a.body.id}`);
    assert.equal(vol.body.shiftCount, 2);

    const cancelled = await call("POST", `/signups/${su.body.id}/cancel`, undefined, as("bea"));
    assert.equal(cancelled.status, 200);
    assert.equal(cancelled.body.status, "cancelled");
    assert.equal((await call("POST", `/signups/${su.body.id}/cancel`, undefined, as("bea"))).status, 409);
    assert.equal((await call("GET", `/shifts/${s1.body.id}`)).body.spotsLeft, 1);

    const sc = await call("POST", `/shifts/${s2.body.id}/cancel`, undefined, coord);
    assert.equal(sc.body.status, "cancelled");
    const left = await call("GET", `/signups?shiftId=${s2.body.id}&status=confirmed`);
    assert.deepEqual(left.body, []);
    assert.equal((await call("POST", "/signups", { shiftId: s2.body.id, volunteerId: b.body.id }, coord)).status, 409);

    const open = await call("GET", "/shifts?status=open&spotsLeft.gte=1");
    assert.deepEqual(open.body.map((s: { title: string }) => s.title), ["Sort", "Overlap"]);
    assert.equal((await call("GET", "/shifts/nope/signups")).status, 404);

    assert.equal((await call("DELETE", `/volunteers/${a.body.id}`, undefined, coord)).status, 204);
    assert.deepEqual((await call("GET", `/signups?volunteerId=${a.body.id}`)).body, []);
  });
});
