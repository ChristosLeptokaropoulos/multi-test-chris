from __future__ import annotations

import json
import re
import zipfile
from pathlib import Path
from xml.etree import ElementTree as ET


ROOT = Path(__file__).resolve().parents[1]
WORKBOOK = ROOT / "Certificate_PRAKTORAS_July_2024.xlsx"
OUTPUT = ROOT / "data" / "questions.js"
NS = {"a": "http://schemas.openxmlformats.org/spreadsheetml/2006/main"}
VALID_KEYS = {chr(0x03B1), chr(0x03B2), chr(0x03B3), chr(0x03B4)}


def local_text(node: ET.Element) -> str:
    return "".join(text_node.text or "" for text_node in node.iter(f"{{{NS['a']}}}t"))


def load_shared_strings(archive: zipfile.ZipFile) -> list[str]:
    root = ET.fromstring(archive.read("xl/sharedStrings.xml"))
    return [local_text(item) for item in root.findall("a:si", NS)]


def load_style_font_colors(archive: zipfile.ZipFile) -> list[dict[str, str]]:
    styles = ET.fromstring(archive.read("xl/styles.xml"))
    fonts = styles.find("a:fonts", NS)
    cell_xfs = styles.find("a:cellXfs", NS)
    if fonts is None or cell_xfs is None:
      return []

    font_colors: list[dict[str, str]] = []
    for font in fonts.findall("a:font", NS):
        color = font.find("a:color", NS)
        font_colors.append(dict(color.attrib) if color is not None else {})

    style_colors: list[dict[str, str]] = []
    for xf in cell_xfs.findall("a:xf", NS):
        font_id = int(xf.attrib.get("fontId", "0"))
        style_colors.append(font_colors[font_id] if font_id < len(font_colors) else {})
    return style_colors


def is_red_color(color: dict[str, str]) -> bool:
    rgb = color.get("rgb")
    if rgb:
        rgb = rgb[-6:]
        red = int(rgb[0:2], 16)
        green = int(rgb[2:4], 16)
        blue = int(rgb[4:6], 16)
        return red >= 120 and red > green * 1.4 and red > blue * 1.4

    # Excel indexed 16 is the red/dark-red formatting used by this workbook.
    return color.get("indexed") in {"10", "16", "53"}


def cell_value(cell: ET.Element, shared_strings: list[str]) -> str:
    value = cell.find("a:v", NS)
    text = "" if value is None or value.text is None else value.text
    if cell.attrib.get("t") == "s" and text:
        text = shared_strings[int(text)]
    return text.strip()


def parse_rows(archive: zipfile.ZipFile) -> list[dict[str, dict[str, object]]]:
    shared_strings = load_shared_strings(archive)
    style_colors = load_style_font_colors(archive)
    sheet = ET.fromstring(archive.read("xl/worksheets/sheet1.xml"))
    rows: list[dict[str, dict[str, object]]] = []

    for row in sheet.findall(".//a:sheetData/a:row", NS):
        row_data: dict[str, dict[str, object]] = {}
        for cell in row.findall("a:c", NS):
            ref = cell.attrib.get("r", "")
            col = re.sub(r"\d+", "", ref)
            style_id = int(cell.attrib.get("s", "0"))
            color = style_colors[style_id] if style_id < len(style_colors) else {}
            row_data[col] = {
                "text": cell_value(cell, shared_strings),
                "red": is_red_color(color),
            }
        if any(str(cell.get("text", "")) for cell in row_data.values()):
            rows.append(row_data)
    return rows


def option_from_row(row: dict[str, dict[str, object]]) -> dict[str, object]:
    return {
        "key": str(row.get("C", {}).get("text", "")).strip(),
        "text": str(row.get("D", {}).get("text", "")).strip(),
        "red": bool(row.get("C", {}).get("red")) or bool(row.get("D", {}).get("red")),
    }


def extract_questions(rows: list[dict[str, dict[str, object]]]) -> tuple[list[dict[str, object]], list[str]]:
    questions: list[dict[str, object]] = []
    warnings: list[str] = []
    index = 0

    while index < len(rows):
        row = rows[index]
        number_text = str(row.get("A", {}).get("text", "")).strip()
        if not number_text.isdigit():
            index += 1
            continue

        number = int(number_text)
        column_answer = str(row.get("B", {}).get("text", "")).strip()
        question_text = str(row.get("D", {}).get("text", "")).strip()
        options = [option_from_row(rows[index + offset]) for offset in range(1, 5)]
        red_options = [option for option in options if option["red"]]
        red_answer = str(red_options[0]["key"]) if len(red_options) == 1 else ""
        correct = red_answer or column_answer

        if len(red_options) != 1:
            warnings.append(f"Question {number}: expected 1 red answer, found {len(red_options)}; used column B.")
        if red_answer and column_answer and red_answer != column_answer:
            warnings.append(f"Question {number}: red answer {red_answer} differs from column B {column_answer}.")
        if column_answer not in VALID_KEYS:
            warnings.append(f"Question {number}: invalid column B answer {column_answer!r}.")
        if correct not in VALID_KEYS:
            warnings.append(f"Question {number}: invalid final answer {correct!r}.")
        if [option["key"] for option in options] != [chr(0x03B1), chr(0x03B2), chr(0x03B3), chr(0x03B4)]:
            warnings.append(f"Question {number}: option keys are not alpha through delta.")
        if not question_text or any(not option["text"] for option in options):
            warnings.append(f"Question {number}: missing question or option text.")

        questions.append(
            {
                "id": number,
                "question": question_text,
                "correct": correct,
                "options": [{"key": option["key"], "text": option["text"]} for option in options],
            }
        )
        index += 5

    return questions, warnings


def main() -> None:
    with zipfile.ZipFile(WORKBOOK) as archive:
        rows = parse_rows(archive)

    questions, warnings = extract_questions(rows)
    numbers = {question["id"] for question in questions}
    missing = [number for number in range(1, 601) if number not in numbers]

    if len(questions) != 600:
        warnings.append(f"Expected 600 questions, found {len(questions)}.")
    if missing:
        warnings.append(f"Missing question numbers: {missing}.")

    OUTPUT.parent.mkdir(parents=True, exist_ok=True)
    payload = json.dumps(questions, ensure_ascii=False, indent=2)
    OUTPUT.write_text(f"window.QUESTIONS = {payload};\n", encoding="utf-8")

    print(f"Wrote {len(questions)} questions to {OUTPUT.relative_to(ROOT)}")
    if warnings:
        print("Warnings:")
        for warning in warnings:
            print(f"- {warning}")
    else:
        print("No answer mismatches found.")


if __name__ == "__main__":
    main()
