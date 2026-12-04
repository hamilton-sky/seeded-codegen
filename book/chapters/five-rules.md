---
id: five-rules
order: 12
title: The five rules
read_when: before you return any spec
keys: []
triggers: [rules, before you return]
related: [start-here, mistakes]
tokens: 450
---
# The five rules

1. **Say it in the spec before you say it in code.** Limits, states, guards, "only while", owners, roles, totals, timers and notifications are all keys. `find_topic` with the request's sentence finds the key. A hook is for what is left.
2. **Every number has a bound, and every optional field says so.** Read "at least one", "more than nothing" and "up to" literally (`limits`). A field without `optional` or `default` is required.
3. **Name each record.** The first required short text field names a row in every heading, link and dropdown. Put `name`, `title` or `reference` first. Never lead with a long-text field (`summary`, `notes`) or a fixed list.
4. **Write for the person who reads the screen.** Button labels and guard messages are sentences a user reads. A guard with no message answers a bare 409.
5. **Check before you build.** Run `check_spec`. An error means the build will refuse the spec. A warning means it will build a screen or a rule you probably did not mean. Read each warning's `see` chapter.
