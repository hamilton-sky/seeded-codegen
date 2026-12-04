// What the spec agent is sent: only spec-owned failures, grouped by page, hint and chapter on each, the chapters' text
// once, at most two screenshots that fit the API's limits.
import { test } from "node:test";
import { strict as assert } from "node:assert";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { agentMessage, imageFits, MAX_IMAGE_SIDE, pngSize, worstScreenshots } from "./feedback";
import { countByOwner, reportLines, specOwned, type Failure, type FinishReport } from "./report";

const dir = mkdtempSync(join(tmpdir(), "finish-fb-"));
process.on("exit", () => rmSync(dir, { recursive: true, force: true }));
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==", "base64");
const png = (name: string, width = 1, height = 1, pad = 0): string => {
  const b = Buffer.concat([Buffer.from(PNG), Buffer.alloc(pad)]);
  b.writeUInt32BE(width, 16);
  b.writeUInt32BE(height, 20);
  const f = join(dir, name);
  writeFileSync(f, b);
  return f;
};

const f = (over: Partial<Failure>): Failure => ({ kind: "probe", owner: "spec", message: "m", ...over });
const report = (...failures: Failure[]): FinishReport => ({ ok: failures.length === 0, rounds: 1, failures });

test("nothing spec-owned: no message at all", () => {
  assert.equal(agentMessage(report()), null);
  assert.equal(agentMessage(report(f({ owner: "generator" }), f({ owner: "custom" }))), null);
});

test("the message holds spec-owned failures only, grouped by page, each with its hint and chapter; the chapter text once", () => {
  const m = agentMessage(report(
    f({ page: "a-list", message: "first", hint: "do X", chapter: "fields" }),
    f({ page: "a-list", message: "second", hint: "do Y", chapter: "fields" }),
    f({ page: "b-detail", message: "third", hint: "do Z", chapter: "checks", cell: "kit/default phone dark" }),
    f({ owner: "generator", page: "c-list", message: "GENERATOR-SECRET" }),
    f({ owner: "custom", message: "CUSTOM-SECRET" }),
  ), { bookText: (id) => `TEXT OF ${id}` })!;
  assert.deepEqual(m.chapters, ["fields", "checks"]);
  assert.ok(m.text.indexOf("### a-list") < m.text.indexOf("### b-detail"));
  assert.equal(m.text.split("### a-list").length, 2, "a page is one heading");
  for (const s of ["first", "second", "third", "Change: do X (book chapter: fields)", "Change: do Z (book chapter: checks)", "[kit/default phone dark]"]) assert.ok(m.text.includes(s), s);
  assert.ok(!m.text.includes("GENERATOR-SECRET") && !m.text.includes("CUSTOM-SECRET"), "other owners are never sent");
  assert.equal(m.text.split("TEXT OF fields").length, 2);
  assert.ok(m.text.includes("TEXT OF checks"));
  assert.match(m.text, /Return the ApiSpec, whole, as your structured output/);
  assert.deepEqual(m.images, []);
});

test("without a book the chapters are only named; chapter text is cut", () => {
  const m = agentMessage(report(f({ hint: "h", chapter: "fields" })))!;
  assert.ok(!m.text.includes("### book"));
  const cut = agentMessage(report(f({ hint: "h", chapter: "fields" })), { bookText: () => "x".repeat(100), chapterChars: 10 })!;
  assert.ok(cut.text.includes("x".repeat(10)) && !cut.text.includes("x".repeat(11)));
});

test("images: off by default; on, the two worst (phone first, one per page, files that fit)", () => {
  const a = png("a.png"), b = png("b.png"), c = png("c.png"), d = png("d.png");
  const r = report(
    f({ page: "p1", screenshot: a, cell: "k desktop light" }),
    f({ page: "p2", screenshot: b, cell: "k phone light" }),
    f({ page: "p2", screenshot: d, cell: "k phone dark" }),
    f({ page: "p3", screenshot: c, cell: "k phone dark" }),
  );
  assert.deepEqual(agentMessage(r)!.images, []);
  assert.deepEqual(agentMessage(r, { images: true })!.images, [b, c], "phone cells first, a page only once, at most two");
  assert.match(agentMessage(r, { images: true })!.text, /Screenshots of the 2 worst pages are attached/);
});

test("an image the API would refuse is left out: too tall, too big, missing, not a PNG", () => {
  const ok = png("ok.png");
  const tall = png("tall.png", 1280, MAX_IMAGE_SIDE + 1);
  const big = png("big.png", 10, 10, 3_600_000);
  const text = join(dir, "t.png");
  writeFileSync(text, "not a png at all, just text");
  assert.equal(imageFits(ok), true);
  assert.deepEqual([tall, big, join(dir, "missing.png"), text].map(imageFits), [false, false, false, false]);
  assert.deepEqual(pngSize(ok), { width: 1, height: 1 });
  assert.equal(pngSize(text), null);
  assert.deepEqual(worstScreenshots([f({ page: "a", screenshot: tall }), f({ page: "b", screenshot: ok })]), [ok]);
});

test("report helpers: counts by owner, the spec-owned subset, and terminal lines with the spec first", () => {
  const r = report(f({ owner: "generator", message: "G" }), f({ message: "S", hint: "fix it", chapter: "fields", page: "p" }), f({ owner: "custom", message: "C" }));
  assert.deepEqual(countByOwner(r.failures), { spec: 1, generator: 1, custom: 1 });
  assert.equal(specOwned(r).length, 1);
  const lines = reportLines(r);
  assert.match(lines[0]!, /3 failure\(s\): 1 spec, 1 generator, 1 custom/);
  assert.match(lines[1]!, /^- \[spec\/probe\] p: S/);
  assert.equal(lines[2], "    fix: fix it (book fields)");
  assert.deepEqual(reportLines(report()), ["finish gate: ok"]);
});
