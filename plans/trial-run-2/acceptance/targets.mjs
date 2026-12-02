// Checks shared by the three new targets' story files (stories 6, 7 and 8). Not a test file itself.
import assert from 'node:assert/strict';
import { existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { REPO, namedInBackticks, readJson, requestsOf } from './helpers.mjs';

/**
 * targets/<t>/ is wired like booking (spec.md Story 6): requests.md, target.json naming targets/<t>/spec.json and the
 * acceptance file, spec.json, custom/src/server/*.custom.ts, and workflows/<workflow>.json, a workflow with steps and
 * no top-level domain key.
 */
export function assertTargetFiles(t, { acceptance, workflow }) {
  const dir = join(REPO, 'targets', t);
  for (const f of ['requests.md', 'target.json', 'spec.json']) assert.ok(existsSync(join(dir, f)), `targets/${t}/${f} should exist`);
  assert.deepEqual(readJson(join(dir, 'target.json')), { spec: `targets/${t}/spec.json`, acceptance });
  assert.ok(existsSync(join(REPO, acceptance)), `${acceptance} should exist`);
  const server = join(dir, 'custom', 'src', 'server');
  assert.ok(existsSync(server) && readdirSync(server).some((f) => f.endsWith('.custom.ts')), `targets/${t}/custom/src/server/ should hold a *.custom.ts`);
  const wf = join(dir, 'workflows', `${workflow}.json`);
  assert.ok(existsSync(wf), `targets/${t}/workflows/${workflow}.json should exist`);
  const w = readJson(wf);
  assert.ok(Array.isArray(w.steps) && w.steps.length > 0, `${workflow} should have steps`);
  assert.ok(!Object.hasOwn(w, 'domain'), `${workflow} should have no top-level domain key`);
}

/** targets/<t>/requests.md names each of `names` in backticks. */
export function assertRequestsName(t, names) {
  assert.ok(existsSync(join(REPO, 'targets', t, 'requests.md')), `targets/${t}/requests.md should exist`);
  const text = requestsOf(t);
  const missing = names.filter((n) => !namedInBackticks(text, n));
  assert.deepEqual(missing, [], `targets/${t}/requests.md should name these in backticks: ${missing.join(', ')}`);
}

/** targets/<t>/requests.md states each status. */
export function assertStatusesNamed(t, statuses) {
  const text = requestsOf(t);
  const missing = statuses.filter((s) => !new RegExp(`\\b${s}\\b`).test(text));
  assert.deepEqual(missing, [], `targets/${t}/requests.md should state these statuses: ${missing.join(', ')}`);
}
