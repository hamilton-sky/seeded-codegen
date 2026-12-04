---
id: finish-gate
order: 150
title: The finish gate
read_when: you are sent a list of problems found in the finished app (a heading that is an id, text that overflows a page, a failed check) and asked to fix the spec
keys: [title, maxLength, checks]
related: [layout, limits, checks]
tokens: 700
---
# The finish gate

## What it is

After the generator builds your spec, the finished app is started and looked at the way a person would: its own stepper workflows run (the generated smoke test and every one of your `checks`), and every page is opened in the app's own kit and theme, light and dark, on a desktop and on a phone, once with ordinary sample rows and once with very long ones (160-character text, a 90-character word with no spaces, long emails, big numbers). Layout and accessibility probes judge each page.

## What you are sent

Only the problems a change to the spec can fix, grouped by page, each with what to change and the book chapter that says how. Problems that no spec change can fix (a kit that overflows on a field that already has `maxLength`, a missing navigation landmark) are the generator's: they are recorded and never sent to you. Do not try to work around them.

## The problems you can fix

| The problem says | Change |
|---|---|
| `heading-uuid`: the page heading is an id | give the resource a `title` (one to three of its field names), or a required text field called `name` or `title`. See `book layout` |
| `clipped-text`, `box-overflow`, `page-hscroll`, `table-cell`, `heading-lines` on a text field | set `maxLength` on that field to a real limit for the data, or make it a `title` of another field. See `book limits` |
| a check failed at a step | read the step's error; fix the check's `extra`, the expected status or text, or the rule the app enforces. See `book checks` |

## Pitfalls

- **Do not shorten a limit just to pass.** Pick the limit the request implies; a name is rarely over 100 characters, a free-text note may be much longer and is fine unbounded.
- **Do not delete a check to make it pass.** A check that fails shows a rule the app does not enforce yet: fix the spec or the hook, not the check.
- **Change only what a problem names.** The rest of the spec was accepted; everything that works stays.

## Related

`layout` (what names a record), `limits` (`maxLength` and the other bounds), `checks` (your own workflows).
