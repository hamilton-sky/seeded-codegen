"""
CSV in and out: the text of an export, and the rows of an import. Copied as is into a generated Python app
(server/csvio.py) only when a resource declares ``csv``: the counterpart of the TypeScript app's src/server/csv.ts, with
the same rules and messages. RFC 4180 as spreadsheets write it: commas, double quotes (a quote inside is doubled), values
with line breaks, CRLF or LF, an optional byte order mark.

Imports are all or nothing: ``parse_csv`` and ``csv_rows`` check the whole file (the header, then each cell's type) and the
router then creates the rows in one transaction, so a bad line leaves nothing behind. Lines are counted as an editor
shows them, the header being line 1; a value with a line break counts the lines it spans.
"""

import math
import re
from dataclasses import dataclass, field
from typing import Any, Literal

import sqlalchemy as sa

from server.http import HttpError

CsvType = Literal["string", "number", "integer", "boolean", "date"]


@dataclass(frozen=True)
class CsvRecord:
    """One record of the file, and the line it starts on."""

    line: int
    cells: list[str]


@dataclass(frozen=True)
class CsvColumn:
    """A column of an import: the field it fills, its type, and the other names its header may carry."""

    name: str
    type: CsvType
    required: bool
    aliases: tuple[str, ...] = field(default_factory=tuple)


@dataclass(frozen=True)
class CsvRow:
    """A line of an import: the body to create, with the cells of the ref columns still as written (the router resolves them)."""

    line: int
    body: dict[str, Any]


def decode_csv(raw: bytes) -> str:
    """The text of a CSV request body: UTF-8, a byte order mark dropped; anything else is a 400."""
    try:
        text = raw.decode("utf-8")
    except UnicodeDecodeError:
        raise HttpError(400, "The CSV file is not UTF-8 text") from None
    return text.removeprefix("﻿")


def parse_csv(text: str) -> list[CsvRecord]:
    """The records of a CSV text, blank lines skipped. A quote that is never closed, or one inside an unquoted value, is a 400 naming the line."""
    records: list[CsvRecord] = []
    cells: list[str] = []
    cell: list[str] = []
    quoted = False
    was_quoted = False
    line = 1
    start = 1

    def end_cell() -> None:
        nonlocal was_quoted
        cells.append("".join(cell))
        cell.clear()
        was_quoted = False

    def end_record() -> None:
        end_cell()
        if not (len(cells) == 1 and cells[0] == ""):
            records.append(CsvRecord(start, list(cells)))
        cells.clear()

    i = 0
    n = len(text)
    while i < n:
        c = text[i]
        if quoted:
            if c == '"':
                if i + 1 < n and text[i + 1] == '"':
                    cell.append('"')
                    i += 1
                else:
                    quoted = False
            else:
                if c == "\n":
                    line += 1
                cell.append(c)
            i += 1
            continue
        if c == '"':
            if cell or was_quoted:
                raise HttpError(400, f"Line {line}: a quote in the middle of a value; put the whole value in quotes and double the quotes inside it")
            quoted = True
            was_quoted = True
        elif c == ",":
            end_cell()
        elif c in "\r\n":
            if c == "\r" and i + 1 < n and text[i + 1] == "\n":
                i += 1
            end_record()
            line += 1
            start = line
        else:
            if was_quoted:
                raise HttpError(400, f"Line {line}: text after a closing quote")
            cell.append(c)
        i += 1
    if quoted:
        raise HttpError(400, f"Line {start}: a quoted value is never closed")
    if cell or cells or was_quoted:
        end_record()
    return records


#: A text a spreadsheet would run as a formula starts with one of these: an export puts a quote in front, an import takes it off.
_FORMULA = re.compile(r"[=+\-@\t\r]")


def safe_text(value: str) -> str:
    """An export's text cell, safe to open in a spreadsheet."""
    return f"'{value}" if _FORMULA.match(value) else value


def _unsafe_text(cell: str) -> str:
    return cell[1:] if cell.startswith("'") and _FORMULA.match(cell[1:]) else cell


_BOOLEANS = {"true": True, "false": False, "yes": True, "no": False, "1": True, "0": False}
_NUMBER = re.compile(r"[-+]?([0-9]+\.?[0-9]*|\.[0-9]+)([eE][-+]?[0-9]+)?")


def csv_rows(records: list[CsvRecord], columns: list[CsvColumn], ignored: list[str]) -> list[CsvRow]:
    """
    The bodies of an import. The header (line 1) must name every required column once and no unknown one; ``ignored``
    lists the columns an export holds that an import does not read (id, createdAt, server-set fields). A cell is read as
    its column's type; an empty cell leaves the field out (so it is the field's own default, or its "required" message).
    """
    if not records:
        raise HttpError(400, "Line 1: the file is empty; the first line names the columns")
    header = records[0]
    target = {name: col for col in columns for name in (col.name, *col.aliases)}
    used: set[str] = set()
    at: list[CsvColumn | None] = []
    for raw in header.cells:
        name = raw.strip()
        if name in ignored:
            at.append(None)
            continue
        col = target.get(name)
        if col is None:
            known = ", ".join(c.name for c in columns)
            raise HttpError(400, f"Line 1: there is no column called {_quoted(name)}; the columns are {known}")
        if col.name in used:
            raise HttpError(400, f"Line 1: the column {col.name} is listed twice")
        used.add(col.name)
        at.append(col)
    for col in columns:
        if col.required and col.name not in used:
            raise HttpError(400, f"Line 1: the file has no {col.name} column")
    rows: list[CsvRow] = []
    for record in records[1:]:
        if len(record.cells) != len(header.cells):
            raise HttpError(400, f"Line {record.line}: {len(record.cells)} values, but the header has {len(header.cells)} columns")
        body: dict[str, Any] = {}
        for raw, col in zip(record.cells, at, strict=True):
            if col is None:
                continue
            cell = _unsafe_text(raw) if col.type == "string" else raw.strip()
            if cell == "":
                continue
            if col.type in ("string", "date"):
                body[col.name] = cell
            elif col.type == "boolean":
                flag = _BOOLEANS.get(cell.lower())
                if flag is None:
                    raise HttpError(400, f"Line {record.line}, {col.name}: {_quoted(cell)} is not yes or no (true, false, yes, no, 1 or 0)", col.name)
                body[col.name] = flag
            else:
                if _NUMBER.fullmatch(cell) is None or not math.isfinite(float(cell)):
                    raise HttpError(400, f"Line {record.line}, {col.name}: {_quoted(cell)} is not a number", col.name)
                number = float(cell)
                body[col.name] = int(number) if number.is_integer() and abs(number) <= 9007199254740991 else number
        rows.append(CsvRow(record.line, body))
    return rows


def _quoted(text: str) -> str:
    """A text in double quotes, as JavaScript's JSON.stringify writes it."""
    return '"' + text.replace("\\", "\\\\").replace('"', '\\"') + '"'


def csv_cell(value: object, kind: CsvType) -> str:
    """One export cell: None as empty, a text made safe for a spreadsheet, a number or yes/no as itself."""
    if value is None:
        return ""
    if isinstance(value, bool):
        text = "true" if value else "false"
    elif isinstance(value, float) and value.is_integer() and abs(value) < 1e21:
        text = str(int(value))
    else:
        text = str(value)
    return safe_text(text) if kind == "string" else text


def format_csv(rows: list[list[str]]) -> str:
    """The CSV text of ``rows`` (lists of cells), CRLF after every line as RFC 4180 says, a value quoted when it needs to be."""

    def quote(cell: str) -> str:
        return '"' + cell.replace('"', '""') + '"' if re.search(r'[",\r\n]|^\s|\s$', cell) else cell

    return "".join(",".join(quote(cell) for cell in row) + "\r\n" for row in rows)


def at_line(line: int, error: Exception, describe: tuple[str, str | None] | None) -> HttpError | None:
    """The 400 that names the line of an import that broke a rule (``describe``: the message and field the error carries); None when the error is no fault of the file's."""
    if isinstance(error, HttpError) and re.match(r"Line \d+", error.message):
        return error
    if describe is None:
        return None
    message, named = describe
    where = f"Line {line}, {named}" if named else f"Line {line}"
    return HttpError(400, f"{where}: {message}", named)


def resolve_ref(conn: sa.Connection, table: sa.Table, title: str | None, what: str, cell: str, field: str, workspace: str | None = None) -> str:
    """The id of the parent row a ref cell names: the cell is an id, or the parent's title (``title``, the column of its single title field; exactly one row has it); else a 400 naming the field. With ``workspace``, only that workspace's rows are looked at."""
    ident = table.c["id"]
    here = [] if workspace is None else [table.c["workspace_id"] == workspace]
    if conn.execute(sa.select(ident).where(ident == cell, *here).limit(1)).first() is not None:
        return cell
    if title is not None:
        found = conn.execute(sa.select(ident).where(table.c[title] == cell, *here).limit(2)).all()
        if len(found) == 1:
            return str(found[0][0])
        if len(found) > 1:
            raise HttpError(400, f"More than one {what} is called {_quoted(cell)}; use its id", field)
        raise HttpError(400, f"There is no {what} called {_quoted(cell)}", field)
    raise HttpError(400, f"There is no {what} with that id", field)
