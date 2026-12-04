---
id: custom-rule
title: A rule the spec cannot say
use_when: no key says the rule (a calendar, a third-party call, a check across other records)
triggers: [weekend, working day, holiday, third party, external, send an email, check with, calculate the price, discount, tax, integration, custom]
keys: [hooks, actions, effect]
---
1. `find_topic "<the rule in your words>"`: confirm no key says it (limits, guard, whileParent, permissions).
2. `book hooks`.
3. Add the smallest hook: `beforeCreate` or `beforeUpdate` to refuse, `afterCreate` to follow up; or an `action` for a button.
4. `check_spec`: `hook_overrides_default` warns when the hook sets a field whose default the generated tests expect.
5. `build`; then write the stub's body when asked. Throw `HttpError(409, "<sentence>")` to refuse.

**Pitfall:** exporting a function the spec does not declare fails the gate (`gate_custom_exports`).
