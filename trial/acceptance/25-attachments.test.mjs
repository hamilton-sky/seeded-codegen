// Written from targets/attachments/requests.md only. Uploads and the CSV download are not JSON, so those checks use
// fetch on app.base.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startApp, APP_DIR } from './harness.mjs';
let app; before(async () => { app = await startApp(APP_DIR, '/projects'); }); after(() => app?.stop());

let n = 0;
const hasError = (r) => assert.ok(typeof r.body?.error === 'string' && r.body.error.length > 0, `expected {"error": <message>}, got ${JSON.stringify(r.body)}`);
const ok = (r, status) => { assert.equal(r.status, status, JSON.stringify(r.body)); return r.body; };

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');
const PDF = Buffer.from('%PDF-1.4\n1 0 obj\n<< /Type /Catalog >>\nendobj\ntrailer\n<< /Root 1 0 R >>\n%%EOF\n');
/** Uploads one file as a multipart form, under `file`. */
const upload = async (bytes, name, type) => {
  const form = new FormData();
  form.append('file', new Blob([bytes], { type }), name);
  const r = await fetch(app.base + '/files', { method: 'POST', body: form });
  const text = await r.text();
  let body; try { body = text ? JSON.parse(text) : undefined; } catch { body = undefined; }
  return { status: r.status, body };
};
const padded = (bytes, size) => Buffer.concat([bytes, Buffer.alloc(size - bytes.length)]);
const sendCsv = async (path, text, type = 'text/csv') => {
  const r = await fetch(app.base + path, { method: 'POST', headers: { 'content-type': type }, body: text });
  const raw = await r.text();
  let body; try { body = raw ? JSON.parse(raw) : undefined; } catch { body = undefined; }
  return { status: r.status, body };
};
const getCsv = async (query = '', path = '/claims.csv') => {
  const r = await fetch(`${app.base}${path}${query}`);
  return { status: r.status, type: r.headers.get('content-type') ?? '', text: await r.text() };
};
/** Splits CSV text into lines of plain cells (the test's values hold no commas or quotes). */
const rows = (text) => text.trim().split(/\r?\n/).map((l) => l.split(','));

const project = async () => ok(await app.call('POST', '/projects', { name: `Project ${++n} ${Date.now()}` }), 201);
const claim = (projectId, extra = {}) => app.call('POST', '/claims', { projectId, summary: `Taxi ${++n}`, amount: 20, ...extra });

test('a claim keeps the receipt and the photo that were uploaded for it, and both download', async () => {
  const p = await project();
  const receipt = ok(await upload(PDF, 'receipt.pdf', 'application/pdf'), 201);
  assert.equal(receipt.name, 'receipt.pdf'); assert.equal(receipt.size, PDF.length); assert.equal(receipt.contentType, 'application/pdf');
  const photo = ok(await upload(PNG, 'taxi.png', 'image/png'), 201);
  const c = ok(await claim(p.id, { receipt: receipt.id, photo: photo.id }), 201);
  assert.equal(c.receipt, receipt.id); assert.equal(c.photo, photo.id);
  assert.equal(ok(await app.call('GET', `/claims/${c.id}`), 200).photo, photo.id);
  const got = await fetch(`${app.base}/files/${receipt.id}`);
  assert.equal(got.status, 200); assert.equal(got.headers.get('content-type'), 'application/pdf');
  assert.deepEqual(Buffer.from(await got.arrayBuffer()), PDF);
  assert.match(got.headers.get('content-disposition') ?? '', /receipt\.pdf/);
  const picture = await fetch(`${app.base}/files/${photo.id}`);
  assert.equal(picture.headers.get('content-type'), 'image/png');
  assert.equal((await fetch(`${app.base}/files/nope`)).status, 404);
});

test('neither the receipt nor the photo is required, and one can be added to a claim later', async () => {
  const p = await project();
  const c = ok(await claim(p.id), 201);
  assert.ok(c.receipt == null && c.photo == null);
  const photo = ok(await upload(PNG, 'a.png', 'image/png'), 201);
  assert.equal(ok(await app.call('PATCH', `/claims/${c.id}`, { photo: photo.id }), 200).photo, photo.id);
  assert.equal(ok(await app.call('GET', `/claims/${c.id}`), 200).photo, photo.id);
});

test('an id nobody uploaded, a picture where a PDF is needed and a photo that is not a picture are refused with the field named', async () => {
  const p = await project();
  const r = await claim(p.id, { receipt: '00000000-0000-4000-8000-000000000000' });
  assert.equal(r.status, 400, JSON.stringify(r.body)); hasError(r); assert.equal(r.body.field, 'receipt');
  const pdf = ok(await upload(PDF, 'x.pdf', 'application/pdf'), 201);
  const bad = await claim(p.id, { photo: pdf.id });
  assert.equal(bad.status, 400, JSON.stringify(bad.body)); assert.equal(bad.body.field, 'photo');
});

test('a receipt over 2 MB is refused when it is attached, and an upload over 10 MB is refused outright', async () => {
  const p = await project();
  const big = ok(await upload(padded(PDF, 2 * 1048576 + 10), 'big.pdf', 'application/pdf'), 201);
  const r = await claim(p.id, { receipt: big.id });
  assert.equal(r.status, 400, JSON.stringify(r.body)); assert.equal(r.body.field, 'receipt'); hasError(r);
  const huge = await upload(padded(PDF, 11 * 1048576), 'huge.pdf', 'application/pdf');
  assert.equal(huge.status, 413, JSON.stringify(huge.body));
});

test('a file that is not what its name says, and a request with no file, are 400', async () => {
  const fake = await upload(Buffer.from('just words'), 'fake.png', 'image/png');
  assert.equal(fake.status, 400, JSON.stringify(fake.body));
  const form = new FormData(); form.append('other', 'x');
  const none = await fetch(app.base + '/files', { method: 'POST', body: form });
  assert.equal(none.status, 400);
});

test('a contract needs its signed PDF: without one, or with a picture, or over 1 MB it is refused', async () => {
  const title = `Contract ${++n}`;
  const missing = await app.call('POST', '/contracts', { title });
  assert.equal(missing.status, 400, JSON.stringify(missing.body)); hasError(missing); assert.equal(missing.body.field, 'document');
  const png = ok(await upload(PNG, 'scan.png', 'image/png'), 201);
  assert.equal((await app.call('POST', '/contracts', { title, document: png.id })).status, 400);
  const big = ok(await upload(padded(PDF, 1048576 + 10), 'big.pdf', 'application/pdf'), 201);
  assert.equal((await app.call('POST', '/contracts', { title, document: big.id })).status, 400);
  const pdf = ok(await upload(PDF, 'signed.pdf', 'application/pdf'), 201);
  assert.equal(ok(await app.call('POST', '/contracts', { title, document: pdf.id }), 201).document, pdf.id);
});

test('the claims download as a spreadsheet, narrowed the way the list is', async () => {
  const a = await project(); const b = await project();
  const meal = ok(await claim(a.id, { kind: 'meals', summary: 'Lunch with client' }), 201);
  const trip = ok(await claim(b.id, { kind: 'travel', summary: 'Train to Leeds' }), 201);
  const all = await getCsv();
  assert.equal(all.status, 200); assert.match(all.type, /^text\/csv/);
  const table = rows(all.text);
  for (const col of ['id', 'summary', 'kind', 'amount', 'projectId']) assert.ok(table[0].includes(col), `${col} is a column`);
  const id = table[0].indexOf('id');
  assert.ok(table.some((r) => r[id] === meal.id) && table.some((r) => r[id] === trip.id));
  const byProject = rows((await getCsv(`?projectId=${a.id}`)).text);
  assert.deepEqual(byProject.slice(1).map((r) => r[id]), [meal.id]);
  const byKind = rows((await getCsv('?kind=travel')).text).slice(1).map((r) => r[id]);
  assert.ok(byKind.includes(trip.id) && !byKind.includes(meal.id));
  assert.equal(ok(await app.call('GET', '/projects'), 200).length >= 2, true);
});

test('projects load from a spreadsheet, every line or none', async () => {
  const tag = `${Date.now()}`;
  const good = `name\r\nCSV ${tag} one\r\nCSV ${tag} two\r\n`;
  assert.deepEqual(ok(await sendCsv('/projects/import', good), 201), { imported: 2 });
  const names = ok(await app.call('GET', '/projects'), 200).map((p) => p.name);
  assert.ok(names.includes(`CSV ${tag} one`) && names.includes(`CSV ${tag} two`));
  const bad = await sendCsv('/projects/import', `name\r\nCSV ${tag} three\r\nCSV ${tag} one\r\n`);
  assert.ok(bad.status === 409 || bad.status === 400, JSON.stringify(bad.body)); hasError(bad);
  assert.match(bad.body.error, /^Line 3\b/);
  assert.ok(!ok(await app.call('GET', '/projects'), 200).some((p) => p.name === `CSV ${tag} three`), 'the good line before the bad one was not kept');
  assert.equal((await sendCsv('/projects/import', 'nonsense\r\nx\r\n')).status, 400);
  assert.equal((await sendCsv('/projects/import', 'name\r\nx\r\n', 'application/json')).status, 400);
});

test('claims load from a spreadsheet with the project given by name; a bad line names its line and field and nothing is kept', async () => {
  const p = await project();
  const text = `projectId,summary,kind,amount\r\n${p.name},Parking,travel,12.5\r\n${p.name},Coffee,meals,3\r\n`;
  assert.deepEqual(ok(await sendCsv('/claims/import', text), 201), { imported: 2 });
  const mine = ok(await app.call('GET', `/projects/${p.id}/claims`), 200);
  assert.deepEqual(mine.map((c) => c.summary).sort(), ['Coffee', 'Parking']);
  assert.equal(mine.find((c) => c.summary === 'Parking').amount, 12.5);
  const bad = await sendCsv('/claims/import', `projectId,summary,kind,amount\r\n${p.name},Fine,travel,4\r\n${p.name},Broken,travel,lots\r\n`);
  assert.equal(bad.status, 400, JSON.stringify(bad.body));
  assert.match(bad.body.error, /^Line 3, amount/); assert.equal(bad.body.field, 'amount');
  const unknown = await sendCsv('/claims/import', `projectId,summary,amount\r\nNo such project ${Date.now()},Lost,3\r\n`);
  assert.equal(unknown.status, 400, JSON.stringify(unknown.body)); assert.match(unknown.body.error, /^Line 2/);
  assert.equal(ok(await app.call('GET', `/projects/${p.id}/claims`), 200).length, 2, 'the failed files left nothing behind');
});

test('a spreadsheet file as Excel writes it loads: a byte order mark, quoted commas, a line break inside a cell, a doubled quote', async () => {
  const p = await project();
  const text = `﻿projectId,summary,notes,amount\r\n"${p.name}","Dinner, with ""client""","line one\nline two",30\r\n`;
  assert.deepEqual(ok(await sendCsv('/claims/import', text), 201), { imported: 1 });
  const [c] = ok(await app.call('GET', `/projects/${p.id}/claims`), 200);
  assert.equal(c.summary, 'Dinner, with "client"'); assert.equal(c.notes, 'line one\nline two');
});

test('a text that a spreadsheet would run as a formula is exported with a quote in front, and comes back without it', async () => {
  const p = await project();
  const made = ok(await claim(p.id, { summary: '=SUM(A1:A9)' }), 201);
  const out = (await getCsv(`?projectId=${p.id}`)).text;
  assert.ok(out.includes("'=SUM(A1:A9)"), out);
  const again = await project();
  const back = `projectId,summary,amount\r\n${again.name},'=SUM(A1:A9),5\r\n`;
  assert.deepEqual(ok(await sendCsv('/claims/import', back), 201), { imported: 1 });
  assert.equal(ok(await app.call('GET', `/projects/${again.id}/claims`), 200)[0].summary, '=SUM(A1:A9)');
  assert.ok(made.id);
});
