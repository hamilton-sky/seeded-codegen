---
id: fields
order: 30
title: Fields
read_when: you list what a record holds
keys: [name, readOnly, optional, default, unique, immutable, values, format, currency]
triggers: [field, column, attribute, holds, contains, record has, each has, with a, name, title, description, optional, required, unique, set by the system, automatically]
related: [field-types, limits, resources, layout, mistakes]
tokens: 1300
---
# Fields

## What it is

A field is one named value on a record. The request lists them as "each claim has a policy number, an incident date and a summary". You write them in the order a person would fill the form, with the one that **names the record first**.

## When to use

| The request says | Field |
|---|---|
| "each X has a name / title / code" | a required `string`, first in the list |
| "optionally", "if we agree one", "may be blank" | `optional: true` |
| "starts as", "defaults to", "new ones are" | `default` (the field is then not required) |
| "each one has its own", "never shared by two" | `unique: true` |
| "set when created, can't change" | `immutable: true` |
| "set by the system", "worked out by us", a status only a button changes | `readOnly: true` with a `default` |
| one of a set, a day, an email, yes or no, a number | see `field-types` |
| a price, a fee, an amount of money | `money` with a `currency`: exact, answered as text (`"12.50"`) |
| when something starts or is due, down to the minute | `datetime`: UTC in the API, the person's zone in the form |
| notes, a description, any long prose | `text`: a text area, one clamped line in lists, up to 10,000 characters |
| a website, a phone number, a discount in percent, labels | `url`, `phone`, `percent`, `tags` |

A field with neither `optional` nor `default` is **required**: a blank string is refused. Do not give a field both.

**The first required short string names the record.** It is the heading on the detail page, the link in lists and the label in dropdowns. A long-text name (`summary`, `notes`, `description`, `body`, `content`, `text`) is never a list column, and a fixed list (`values`) makes a poor name. Start with `name`, `title` or `reference`.

## Spec example

```spec
{ "resources": [ { "name": "Claim", "path": "claims",
  "fields": [
    { "name": "reference", "type": "string", "unique": true, "immutable": true },
    { "name": "policyNumber", "type": "string" },
    { "name": "incidentDate", "type": "string", "format": "date" },
    { "name": "status", "type": "string", "values": ["open", "closed"], "default": "open", "readOnly": true },
    { "name": "summary", "type": "string", "optional": true } ],
  "refs": [], "operations": ["create", "list", "get", "update"], "filters": ["status"], "counters": [] } ] }
```

## Keys

<!-- gen:keys fields -->

## What it generates

- A form control per field, chosen by type, `format`, `values` and the name (`field-types`). Labels are the field name split into words: `policyNumber` reads "Policy number".
- Server-set (`readOnly`) fields are left out of every request body, stored with their default, and shown read-only. A transition's effect or a hook may change them.
- Error messages quote the field's name ("incidentDate is required"), so name fields in words a user would say.

## Pitfalls

- A resource with no required short string is named by its ids. (lint `no_display_field`)
- A long-text or fixed-list field first names the row badly. (lint `display_field_weak`)
- `readOnly` needs a default (or `optional`); it cannot also be `unique` or `immutable`. (errors `readonly_needs_default`, `readonly_unique`, `readonly_immutable`)
- A ref field is added for you: do not also declare it in `fields`. (error `ref_field_in_fields`)
- A field is camelCase and starts with a lower-case letter; `id` is generated. (error `field_id_declared`)

<!-- gen:pitfalls fields -->

## Related

`field-types` · `limits` · `resources` · `layout` · `mistakes`
