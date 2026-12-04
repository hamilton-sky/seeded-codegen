---
id: crud-basic
title: A plain list of things
use_when: a simple list of things people add, change and look up (contacts, books, assets)
triggers: [list of, contacts, address book, catalogue, catalog, directory, register of, keep track of]
keys: [name, path, fields, operations, filters, sort]
---
1. `book start-here`, then `book fields`.
2. Write one resource: PascalCase `name`, kebab `path`, operations `create, list, get, update, delete`.
3. Write the field that names a row **first**: a required, short `string` (`name`, `title`, `reference`). Never start with a long-text name.
4. Write the other fields. Mark optional ones `optional`, give an email `format: "email"`, and bound every number (`book limits`).
5. Add `filters` for fields with `values` or booleans; add `sort` on the naming field.
6. `check_spec`: fix every error, and read each warning's `see` chapter.
7. `build --ui <name>`.

**Pitfall:** `filters` are exact match, so a filter on free text finds nothing unless the user types the whole value (lint `filter_free_text`).
