---
id: attachments
order: 62
title: Attachments
read_when: 'the request says "attach", "upload", "photo", "receipt", "scan", "PDF", "picture", "document" on a record'
keys: [accept, maxBytes]
triggers: [attach, attachment, upload, photo, picture, image, receipt, scan, pdf, document, file, thumbnail, download, evidence, proof, invoice copy, contract copy]
related: [field-types, csv, permissions, hooks, backends]
tokens: 1500
---
# Attachments

## What it is

A **file** or **image** field holds one uploaded file on a record: a receipt on an expense, a photo on a work order, a signed contract. The field stores the **id of the upload**; the file itself lives on the server's disk, not in the database.

An upload is its own step: the client sends the file to `POST /files` (multipart form data, the part named `file`), gets back `{ id, name, size, contentType }`, then sends that `id` as the field's value when it creates or edits the row. The generated form does both when a person picks a file.

## When to use

| The request says | Field |
|---|---|
| "attach the receipt (PDF or photo)" | `{ "name": "receipt", "type": "file", "accept": ["application/pdf", "image/*"] }` |
| "a photo of the damage" | `{ "name": "photo", "type": "image" }` (pictures only) |
| "the signed contract, PDF only, up to 5 MB" | `{ "type": "file", "accept": ["application/pdf"], "maxBytes": 5242880 }` |
| "receipt is optional" | `optional: true` |

`accept` defaults to PDF, pictures and plain text for a file, and PNG, JPEG, GIF and WebP for an image. `maxBytes` defaults to 10 MB and is at most 100 MB. A family such as `image/*` takes every picture type the server can recognise.

## Spec example

```spec
{ "resources": [ { "name": "Claim", "path": "claims",
  "fields": [
    { "name": "summary", "type": "string" },
    { "name": "receipt", "type": "file", "accept": ["application/pdf", "image/*"], "maxBytes": 2097152, "optional": true },
    { "name": "photo", "type": "image", "optional": true } ],
  "refs": [], "operations": ["create", "list", "get", "update"], "filters": [], "counters": [] } ] }
```

## Keys

<!-- gen:keys attachments -->

## What it generates

- `POST /files` answers 201 with `{ id, name, size, contentType }`: 400 for a missing part, bytes that are not what the type says, or a type no field takes; 413 over the largest `maxBytes`. The type is **read from the bytes** (PNG, JPEG, GIF, WebP, PDF; text and CSV when there is no binary content), never trusted from the name.
- `GET /files/:id` streams the bytes with the right `Content-Type`, `Content-Disposition` (pictures and PDFs open inline, anything else downloads), `X-Content-Type-Options: nosniff`; `GET /files/:id/info` gives the metadata. Ids are random and unguessable; a download needs no sign-in.
- Creating or editing a row checks each file field: the id must be an upload (else 400 with the field), of a type the field accepts, at most its `maxBytes`. A required file left out is "Choose a <label>".
- With `auth`, an upload needs someone who may create or update a resource that has a file field (`owner` counts as any signed-in user).
- Forms get a file input that uploads at once; a table or detail page shows an image as a thumbnail and any other file as a download link by its name.
- Files are stored in the folder `FILES_DIR` names, else beside the database. The store is one small module (`src/server/files.ts`, `server/files.py`) so another place (S3) replaces it in one spot.
- **Orphans**: a file uploaded and never attached, or left behind when its row is deleted, stays on disk. Nothing sweeps it; the store can list and remove files for a sweep you write.
- Both backends do this; a file field cannot be filtered, sorted or compared.

## Pitfalls

- A "receipt is required when the amount is over 100" rule is a hook, not a key: `book hooks`.
- A file field has no `default`, `unique`, `values`, `format` or length limits. (error `file_key_not_allowed`)
- The path `files` is the upload route; a resource cannot use it. (error `files_path_reserved`)
- `accept` is a list of content types, an image field takes only `image/...`. (error `file_accept_shape`)
- `maxBytes` is a whole number of bytes, up to 104857600. (error `file_max_bytes`)

## Related

`field-types` · `csv` · `permissions` · `hooks` · `backends`
