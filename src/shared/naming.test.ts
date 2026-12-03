// The shared names: the one list of JavaScript's reserved words, and exportName's answers, which must be what
// src/http/business.ts gave before it moved here (the same 48 words, the hook names and `identify` suffixed).
import { test } from "node:test";
import { strict as assert } from "node:assert";
import { exportName as businessExportName } from "../http/business";
import { HOOK_NAMES } from "../http/spec";
import * as backendNames from "../backend/names";
import { exportName, JS_RESERVED_WORDS, kebab, snake, tableConst, tableSqlName } from "./naming";

/** The words business.ts RESERVED and render-drizzle.ts TAKEN each spelled out before this module existed. */
const TODAY = (
  "break case catch class const continue debugger default delete do else enum export extends false finally for function if import in " +
  "instanceof new null return super switch this throw true try typeof var void while with yield let static implements interface package " +
  "private protected public await arguments eval"
).split(" ");

test("JS_RESERVED_WORDS is exactly today's 48 words, in today's order", () => {
  assert.equal(TODAY.length, 48);
  assert.deepEqual([...JS_RESERVED_WORDS], TODAY);
});

test("exportName suffixes every reserved word: Action by default, Job for a job", () => {
  for (const word of TODAY) {
    assert.equal(exportName(word), `${word}Action`, word);
    assert.equal(exportName(word, "Action"), `${word}Action`, word);
    assert.equal(exportName(word, "Job"), `${word}Job`, word);
  }
});

test("exportName suffixes the hook names (written kebab or camel) and identify", () => {
  assert.equal(HOOK_NAMES.length, 5);
  for (const hook of HOOK_NAMES) {
    assert.equal(exportName(kebab(hook)), `${hook}Action`, hook);
    assert.equal(exportName(hook), `${hook}Action`, hook);
    assert.equal(exportName(kebab(hook), "Job"), `${hook}Job`, hook);
  }
  assert.equal(exportName("identify"), "identifyAction");
  assert.equal(exportName("identify", "Job"), "identifyJob");
});

test("exportName camel-cases an ordinary name and leaves it unsuffixed", () => {
  assert.equal(exportName("mark-paid"), "markPaid");
  assert.equal(exportName("delete"), "deleteAction");
  assert.equal(exportName("delete", "Job"), "deleteJob");
  assert.equal(exportName("return"), "returnAction");
  assert.equal(exportName("return-action"), "returnAction");
  assert.equal(exportName("send-reminders", "Job"), "sendReminders");
  assert.equal(exportName("deleted"), "deleted");
  assert.equal(exportName("v2-sync"), "v2Sync");
});

test("business.ts and backend/names.ts re-export the shared functions themselves", () => {
  assert.equal(businessExportName, exportName);
  assert.equal(backendNames.kebab, kebab);
  assert.equal(backendNames.snake, snake);
  assert.equal(backendNames.tableConst, tableConst);
  assert.equal(backendNames.tableSqlName, tableSqlName);
});
