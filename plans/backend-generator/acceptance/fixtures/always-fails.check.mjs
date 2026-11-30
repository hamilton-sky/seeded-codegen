// Not a test of this feature: an acceptance file for a temporary target that must fail,
// used to check that the accept script reports a failing test and exits non-zero.
import { test } from 'node:test';
import assert from 'node:assert/strict';
test('always fails', () => { assert.fail('this target is meant to fail'); });
