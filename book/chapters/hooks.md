---
id: hooks
order: 41
title: Hooks, and the tests that must not fight them
read_when: a resource has hooks (beforeCreate, afterCreate, beforeUpdate, afterUpdate, beforeDelete) or you wonder why a generated test was skipped
---

# Hooks, and the tests that must not fight them

A hook is hand-written code the generated router calls (`src/server/<resource>.custom.ts`, or
`server/<module>_custom.py`). It may change what is stored (a `beforeCreate` that seats a student sets `status`) or
refuse the request (an `HttpError` with a 4xx status). The generated tests have to be true whatever the hook does, so
they know about hooks.

## Say what a hook sets: `hookSets`

```json
{
  "name": "Enrolment",
  "hooks": ["beforeCreate", "afterCreate"],
  "hookSets": ["status"]
}
```

`hookSets` lists the fields the resource's hooks set or change. Rules:

- it needs a hook that writes (`beforeCreate`, `afterCreate`, `beforeUpdate` or `afterUpdate`);
- each name must be a field, a ref field, the `owner` or a computed value;
- `[]` says "no hook sets a field", which is a real answer: the courses `Course` has an `afterUpdate` that promotes
  other resources' rows and sets nothing on its own.

A field in `hookSets` is asserted for **presence and type only** by the generated tests ("a status sent on create is
ignored" checks that `status` is there and is a string, not that it is `"enrolled"`).

When `hookSets` is absent the answer is conservative: every server-set field (state, read-only) and every field with a
default is treated as one a hook may change. Declare `hookSets` to get the strict tests back.

## A refusal is skipped, not hidden

A before-hook may refuse a request the generated test expected to succeed (one live application per candidate per
opening). Tests that create or update on a resource with a before-hook, or on a child of one, are listed in
`HOOK_TOLERANT`. In those tests only, a 4xx answer carrying `{ "error": ... }` where a 2xx was expected ends the test
as skipped, with the hook's message:

```
ok 5 - Seat: create is 201 with a string id # SKIP hook refused: The room is full
```

Every other answer is still a failure: a 500, a 4xx with no `error`, or a wrong status in a test that is not in the set.
A test whose starting state a hook has already changed (a state-machine test that expects `requested` and finds
`seated`) is skipped with "a hook set status to seated, so this test's starting state does not hold".

Both backends do the same (TypeScript through `t.skip`, Python through `pytest.skip`), with identical test titles.

## Your own tests for your hooks

For each resource with hooks the generator writes, once and never again:

| Backend | File |
|---|---|
| TypeScript | `test/<kebab>.custom.test.ts` |
| Python | `tests/test_<module>_custom.py` |

The stub holds a ready harness (the app on an in-memory database), one smoke test, and a commented example. Edit it
freely: regeneration keeps it like any other custom file, and the gate runs it (`npm test` / `pytest`), so a hook that
stops doing what you pinned fails the gate.
