"""CSV import of readings: every row goes in, or none does."""

import csv
import io
import re

from sqlalchemy import select
from sqlalchemy.orm import Session

from server.common import checked, new_id, parse_instant
from server.errors import ApiError
from server.service import ReadingIn, check_reading, new_reading_row
from server.tables import VanRow

COLUMNS = ("plate", "readAt", "odometerKm", "litres", "cost", "driver")
HEADER = ",".join(COLUMNS)


def csv_number(text: str) -> object:
    """Whole numbers and decimals become numbers; anything else is left for validation to refuse."""
    if re.fullmatch(r"\d+", text):
        return int(text)
    if re.fullmatch(r"\d+\.\d+", text):
        return float(text)
    return text


def import_csv(session: Session, text: str) -> int:
    reader = csv.reader(io.StringIO(text))
    try:
        header = [cell.strip() for cell in next(reader)]
    except StopIteration:
        raise ApiError(400, "line 1: the file is empty, the header line is missing") from None
    if sorted(header) != sorted(COLUMNS):
        raise ApiError(400, f"line 1: the header must be {HEADER}")
    position = {name: header.index(name) for name in COLUMNS}

    imported = 0
    for cells in reader:
        line = reader.line_num
        if not any(cell.strip() for cell in cells):
            continue
        try:
            if len(cells) != len(COLUMNS):
                raise ApiError(400, f"expected {len(COLUMNS)} columns but found {len(cells)}")
            value = {name: cells[position[name]].strip() for name in COLUMNS}
            van = session.scalar(select(VanRow).where(VanRow.plate == value["plate"]))
            if van is None:
                raise ApiError(400, f"no van has the plate {value['plate']}")
            data = checked(
                ReadingIn,
                {
                    "vanId": van.id,
                    "readAt": value["readAt"],
                    "odometerKm": csv_number(value["odometerKm"]),
                    "litres": csv_number(value["litres"]) if value["litres"] else None,
                    "cost": csv_number(value["cost"]) if value["cost"] else None,
                    "driver": cells[position["driver"]],
                },
            )
            parse_instant(data.readAt)
            values = check_reading(session, data, None)
            session.add(new_reading_row(new_id(), values))
            session.flush()
        except ApiError as exc:
            raise ApiError(400, f"line {line}: {exc.message}") from None
        imported += 1
    return imported
