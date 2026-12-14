#!/usr/bin/env python3
"""Convert the official card-layout workbook into importer-friendly CSVs."""

import csv
import datetime
import re
import sys
from pathlib import Path

import openpyxl


SHEETS = {
    "Starting Items": "Starting Items.csv",
    "ArmorWeapons": "Armor Weapons.csv",
    "Crafting": "Crafting.csv",
    "Magic": "Magic.csv",
    "Misc. Gear": "Misc Gear.csv",
    "Treasure": "Treasure.csv",
}


def clean(value):
    if value is None:
        return ""
    # Google Sheets exported the tier label "12-16" as December 16. The
    # workbook's displayed meaning is a roll band, never a calendar date.
    if isinstance(value, (datetime.datetime, datetime.date)) and value.month == 12 and value.day == 16:
        return "12-16"
    return re.sub(r"\s+", " ", str(value)).strip()


def key(value):
    return re.sub(r"[^a-z0-9]+", " ", clean(value).lower()).strip()


def extract_sheet(sheet):
    stack_cells = []
    for row in sheet.iter_rows():
        for cell in row:
            if isinstance(cell.value, str) and re.match(r"^Stack\b", cell.value.strip(), re.I):
                candidates = [
                    sheet.cell(cell.row, column)
                    for column in range(max(1, cell.column - 5), cell.column)
                    if clean(sheet.cell(cell.row, column).value)
                ]
                if candidates:
                    stack_cells.append((cell, candidates[-1]))

    start_rows = sorted({stack.row for stack, _ in stack_cells})
    output = []
    seen = set()
    for stack, name_cell in stack_cells:
        name = clean(name_cell.value)
        if not name or key(name) in {"template", "spell name book"}:
            continue
        next_rows = [row for row in start_rows if row > stack.row]
        end_row = (next_rows[0] - 1) if next_rows else sheet.max_row
        values = []
        for row in range(stack.row + 1, end_row + 1):
            # A card ends at its Stack cell. The next card commonly begins in
            # the immediately following column, so reading past Stack silently
            # mixes neighbouring item rules together.
            for column in range(name_cell.column, stack.column + 1):
                value = clean(sheet.cell(row, column).value)
                if value and value not in values:
                    values.append(value)
        raw = "\n".join(values)
        identity = (key(name), clean(stack.value), raw)
        if identity in seen:
            continue
        seen.add(identity)
        output.append({
            "Name": name,
            "Stack Capacity": clean(stack.value),
            "Description": raw,
            "Raw Card": raw,
        })
    return output


def main():
    if len(sys.argv) < 2:
        raise SystemExit("Usage: extract-playtest2-item-cards.py <items-workbook.xlsx> [output-dir]")
    workbook_path = Path(sys.argv[1])
    output_dir = Path(sys.argv[2] if len(sys.argv) > 2 else workbook_path.parent)
    workbook = openpyxl.load_workbook(workbook_path, data_only=True, read_only=False)
    missing = [name for name in SHEETS if name not in workbook.sheetnames]
    if missing:
        raise SystemExit(f"Missing workbook tabs: {', '.join(missing)}")
    output_dir.mkdir(parents=True, exist_ok=True)
    for sheet_name, filename in SHEETS.items():
        rows = extract_sheet(workbook[sheet_name])
        if not rows:
            raise SystemExit(f"No item cards found in {sheet_name}")
        with (output_dir / filename).open("w", newline="", encoding="utf-8") as handle:
            writer = csv.DictWriter(handle, fieldnames=["Name", "Stack Capacity", "Description", "Raw Card"])
            writer.writeheader()
            writer.writerows(rows)
        print(f"{sheet_name}: {len(rows)} unique cards -> {filename}")


if __name__ == "__main__":
    main()
