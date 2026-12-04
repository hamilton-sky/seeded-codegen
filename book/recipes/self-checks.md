---
id: self-checks
title: Prove the request's rules
use_when: you want a browser or API check for a rule a generated test cannot know
triggers: [test, prove, verify, check that, make sure, end to end, regression]
keys: [checks, steps, action, extra]
---
1. `book checks`.
2. One check per rule that a generated test cannot know: a refusal by a hook, a guard, a permission across two users.
3. Each step uses a block by label and value, never a selector; the API side uses the `http_*` blocks, and `extra` holds a block's params.
4. `check_spec`: it checks the shape, and with `STEPPER_DIR` also runs the stepper's validation, which names an unknown block or a missing param.
5. `build --ui <name>`: checks are written into the app's stepper site.

**Pitfall:** a spec with `checks` refuses to build without `--ui` (error `checks_need_ui`).
