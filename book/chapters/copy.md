---
id: copy
order: 42
title: Titles, labels, tones and messages
read_when: a record needs a human name in lists and selects, a field needs a different label, a status should show as a coloured badge, or a refusal message reads badly
---

# Titles, labels, tones and messages

The generated screens never show a raw id where a person can read a name. This chapter is how the spec shapes the words.

## Record title

Every resource has a title: the text that heads its detail page, fills the first column of its list (a link to the
record) and names it in parent selects, the delete dialog and the breadcrumb. By default it is inferred from the first
of these required plain text fields: name, title, label, subject, summary, reference, code, email; failing that the first
plain text field. Dates, number-like values, read-only fields and the state field are never chosen. With no text field at
all the title falls back to "Course 3F2A1C" (the first six characters of the id).

Say it yourself when the inference would pick the wrong field, or one field is not enough:

```json
{ "name": "Student", "path": "students", "title": "fullName", "fields": [ ... ] }
{ "name": "Course", "path": "courses", "title": ["code", "title"], "fields": [ ... ] }
```

Up to three plain text fields, no repeats; they are joined with " · " ("ART-310 · Printmaking studio"). Anything
that picks a parent by what it shows (a select) matches that exact text, so a flow that types "ART-310" needs a title of `code`.

## Field label

The label is the field name in sentence case ("fullName" becomes "Full name"). Override it with `"label": "Given name"` on the field.

## Tones

A select field (an enum) can colour its values as badges. Five tones: `success`, `neutral`, `warning`, `danger`, `info`.

```json
{ "name": "priority", "type": "string", "enum": ["low", "high"], "tones": { "low": "neutral", "high": "danger" } }
```

A state machine takes the same map as `tones` and then colours the state field. Unmapped values are chosen by name
(done, paid, approved: success; failed, rejected, cancelled: danger; pending, draft, waiting: warning; and so on),
otherwise neutral. Set tones on the field or on the state machine, not both. Keys must be values of the field.

## Messages

Refusals are plain sentences that name the field and say what to do ("Quantity must be 1 or more", "Title must be at
most 80 characters"), the same in the TypeScript and the Python backend. The body is `{ "error": "...", "field": "quantity" }`
and the form marks that field as well as showing the message. A unique conflict reads "A course with this code
already exists."

## Delete dialog

The dialog is titled with the record ("Delete "ART-310"?"), the button says what it does ("Delete course"), and the text names what goes with it:
"This deletes the project and its 3 tasks. You can't undo this." A child set to `restrict` is named too: "It still has
4 notes, so it can't be deleted until they are deleted or moved." Deleting several at once lists up to three titles.

## Moves and changes

On a detail page, the record's moves (state transitions and custom actions) are one labelled group, Edit and Delete
another, so a click meant to move a record cannot land on Delete.
