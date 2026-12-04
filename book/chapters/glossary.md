---
id: glossary
order: 200
title: Glossary
read_when: a word in a message or chapter is unclear (display value, server-set, guard, owner)
keys: []
triggers: [what is, what does, meaning, glossary, define]
related: [fields, state-machines, permissions]
tokens: 900
---
# Glossary

## What it is

The words the book and the generator's messages use, in the order you will meet them.

## When to use

Read it when a message or chapter uses a word you are not sure of.

## Terms

| word | means |
|---|---|
| **spec** | the one JSON object you write; the whole app is generated from it |
| **resource** | one kind of thing the app keeps (a table, its routes and pages) |
| **ref** | "this belongs to that": the child's field holding the parent's id |
| **display value** | the first required short string of a record: it names the row in headings, links and dropdowns |
| **long text** | a string named exactly `body`, `content`, `description`, `notes`, `summary` or `text`: a text area, no list column |
| **server-set** | a field no client writes: `readOnly`, the status of a state machine, an `owner`, a computed field |
| **state machine** | a status field and the moves allowed between its states |
| **transition** | one move: a route, a button and a webhook event |
| **guard** | a condition on a row's children that must hold for a transition |
| **effect** | a transition that also runs a custom function in the same transaction |
| **computed** | a number worked out from the row's own numbers |
| **aggregate** | a number worked out from the row's children |
| **owner** | the user who created a row; rules say `owner` to mean them |
| **role** | a staff role named in `auth.roles`; customers are plain `user`s |
| **rule** | a list of `anyone`, `user`, `owner` and roles |
| **hook** | code in a `*.custom.ts` file the router calls before or after a write |
| **action** | a custom button and route handled by the custom file |
| **job** | work the server does on a timer |
| **webhook** | a POST to another system when an event happens |
| **event** | `<Resource>.created`, `.updated`, `.deleted` or `.<transition name>` |
| **check** | a stepper workflow you write to prove a rule |
| **stub** | the custom file the build writes for you to fill in |
| **gate** | the build's last step: type check, migrations, UI bundle and every generated test |
| **kit, theme, motion** | the component library, the colours and density, the animation level |

## Pitfalls

- "State" in a message is a status value; "status field" is the field that holds it.

## Related

`fields` · `state-machines` · `permissions`
