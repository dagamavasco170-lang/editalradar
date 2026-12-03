#!/usr/bin/env python3
"""Extrai evidências estruturais de gabaritos oficiais sem executar OCR.

A saída é apenas candidata: não publica respostas e sempre exige conferência visual.
O texto das células vem da camada textual do PDF; Camelot identifica a geometria.
"""
from __future__ import annotations

import argparse
import hashlib
import json
import math
import re
import sys
import unicodedata
from collections import defaultdict
from pathlib import Path
from typing import Any

MAX_PDF_BYTES = 25 * 1024 * 1024
MAX_PAGES = 120
SCHEMA_VERSION = 1
FLAVORS = ("lattice", "network", "stream")
HEADING_RE = re.compile(
    r"^(?P<role>.+?)\s*[-–—]\s*"
    r"(?:(?P<number>\d{1,2})\s*-\s*TURNO\s+(?P<shift>[\wÀ-ÿ]+)"
    r"|(?:TIPO\s*)?(?P<booklet>\d{1,2}))\s*$",
    re.IGNORECASE,
)
SEPARATORS_RE = re.compile(r"[\s|.,;:_\-–—(){}\[\]]+")
NUMBER_RE = re.compile(r"(?<![A-Z0-9])\d{1,3}(?!\d)", re.IGNORECASE)
ANSWER_RE = re.compile(r"ANULADA|[A-F]|X|\*", re.IGNORECASE)


def sha256_file(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as source:
        for chunk in iter(lambda: source.read(1024 * 1024), b""):
            digest.update(chunk)
    return digest.hexdigest()


def normalized_heading(value: str) -> str:
    return " ".join(
        unicodedata.normalize("NFKC", str(value or ""))
        .replace("\u00a0", " ")
        .replace("\u200b", "")
        .replace("\ufeff", "")
        .replace("–", "-")
        .replace("—", "-")
        .casefold()
        .split()
    )


def parse_heading(value: str) -> dict[str, str] | None:
    line = " ".join(unicodedata.normalize("NFC", str(value or "")).split())
    match = HEADING_RE.fullmatch(line)
    if not match:
        return None
    role = (match.group("role") or "").strip(" -–—")
    if len(role) < 3:
        return None
    number = match.group("number") or match.group("booklet")
    return {
        "heading": line,
        "role": role,
        "bookletNumber": str(int(number)),
        "shift": (match.group("shift") or "").strip(),
    }


def _cell_bbox(cell: Any) -> dict[str, float] | None:
    if cell is None:
        return None
    try:
        values = {
            "x0": float(cell.x1),
            "y0": float(cell.y1),
            "x1": float(cell.x2),
            "y1": float(cell.y2),
        }
        if not all(math.isfinite(value) for value in values.values()):
            return None
        return values
    except (AttributeError, TypeError, ValueError):
        return None


def _one_token(value: Any, pattern: re.Pattern[str], allowed: set[str]) -> str | None:
    raw = unicodedata.normalize("NFKC", str(value or "")).upper().strip()
    if not raw:
        return None
    tokens = pattern.findall(raw)
    residue = pattern.sub("", raw)
    if len(tokens) != 1 or SEPARATORS_RE.sub("", residue):
        return None
    token = tokens[0].upper()
    return token if token in allowed else None


def parse_number_row(
    row: list[Any],
    cell_rows: list[Any] | None = None,
) -> list[dict[str, Any]] | None:
    result: list[dict[str, Any]] = []
    for column_index, value in enumerate(row):
        raw = str(value or "").strip()
        if not raw:
            continue
        token = _one_token(raw, NUMBER_RE, {str(number) for number in range(1, 301)})
        if token is None:
            return None
        bbox = None
        if cell_rows and column_index < len(cell_rows):
            bbox = _cell_bbox(cell_rows[column_index])
        result.append({
            "questionNumber": int(token),
            "columnIndex": column_index,
            "cellBBox": bbox,
        })
    numbers = [item["questionNumber"] for item in result]
    if len(numbers) < 5 or any(right != left + 1 for left, right in zip(numbers, numbers[1:])):
        return None
    return result


def parse_answer_row(
    row: list[Any],
    cell_rows: list[Any] | None = None,
    question_format: str = "multiple_choice",
) -> list[dict[str, Any]] | None:
    allowed = {"C", "E", "X", "*", "ANULADA"} if question_format == "true_false" else {
        "A", "B", "C", "D", "E", "F", "X", "*", "ANULADA"
    }
    result: list[dict[str, Any]] = []
    for column_index, value in enumerate(row):
        raw = str(value or "").strip()
        if not raw:
            continue
        token = _one_token(raw, ANSWER_RE, allowed)
        if token is None:
            return None
        bbox = None
        if cell_rows and column_index < len(cell_rows):
            bbox = _cell_bbox(cell_rows[column_index])
        result.append({
            "rawAnswerToken": token,
            "normalizedAnswer": "ANULADA" if token in {"*", "X", "ANULADA"} else token,
            "columnIndex": column_index,
            "cellBBox": bbox,
        })
    return result if len(result) >= 5 else None


def extract_vertical_table_mappings(
    matrix: list[list[Any]],
    cells: list[list[Any]] | None,
    question_format: str,
    duplicate_numbers: list[int] | None,
) -> list[dict[str, Any]]:
    allowed_numbers = {str(number) for number in range(1, 301)}
    allowed_answers = {"C", "E", "X", "*", "ANULADA"} if question_format == "true_false" else {
        "A", "B", "C", "D", "E", "F", "X", "*", "ANULADA"
    }
    mappings: list[dict[str, Any]] = []
    seen: set[int] = set()
    for row_index, row in enumerate(matrix):
        populated = [
            (column_index, value)
            for column_index, value in enumerate(row)
            if str(value or "").strip()
        ]
        if len(populated) < 2 or len(populated) % 2:
            continue
        row_mappings: list[dict[str, Any]] = []
        valid_row = True
        for pair_index in range(0, len(populated), 2):
            number_column, number_value = populated[pair_index]
            answer_column, answer_value = populated[pair_index + 1]
            number = _one_token(number_value, NUMBER_RE, allowed_numbers)
            answer = _one_token(answer_value, ANSWER_RE, allowed_answers)
            if number is None or answer is None:
                valid_row = False
                break
            cell_row = cells[row_index] if cells and row_index < len(cells) else None
            number_cell = _cell_bbox(cell_row[number_column]) if cell_row and number_column < len(cell_row) else None
            answer_cell = _cell_bbox(cell_row[answer_column]) if cell_row and answer_column < len(cell_row) else None
            row_mappings.append({
                "questionNumber": int(number),
                "rawAnswerToken": answer,
                "normalizedAnswer": "ANULADA" if answer in {"*", "X", "ANULADA"} else answer,
                "numberRowIndex": row_index,
                "answerRowIndex": row_index,
                "columnIndex": number_column,
                "answerColumnIndex": answer_column,
                "questionCellBBox": number_cell,
                "answerCellBBox": answer_cell,
            })
        if not valid_row:
            continue
        for mapping in row_mappings:
            number = mapping["questionNumber"]
            if number in seen:
                if duplicate_numbers is not None and number not in duplicate_numbers:
                    duplicate_numbers.append(number)
                continue
            seen.add(number)
            mappings.append(mapping)
    return mappings if len(mappings) >= 5 else []


def extract_table_mappings(
    matrix: list[list[Any]],
    cells: list[list[Any]] | None = None,
    question_format: str = "multiple_choice",
    duplicate_numbers: list[int] | None = None,
) -> list[dict[str, Any]]:
    """Reconstrói pares linha de números / linha de respostas sem adivinhar células."""
    mappings: list[dict[str, Any]] = []
    seen: set[int] = set()
    for row_index, row in enumerate(matrix):
        cell_row = cells[row_index] if cells and row_index < len(cells) else None
        numbers = parse_number_row(row, cell_row)
        if not numbers:
            continue
        answer_candidates: list[tuple[int, list[dict[str, Any]]]] = []
        for answer_row_index in range(row_index + 1, min(len(matrix), row_index + 3)):
            answer_cells = cells[answer_row_index] if cells and answer_row_index < len(cells) else None
            answers = parse_answer_row(matrix[answer_row_index], answer_cells, question_format)
            if answers and len(answers) == len(numbers):
                answer_candidates.append((answer_row_index, answers))
        if len(answer_candidates) != 1:
            continue
        answer_row_index, answers = answer_candidates[0]
        if [item["columnIndex"] for item in numbers] != [item["columnIndex"] for item in answers]:
            continue
        for number, answer in zip(numbers, answers):
            question_number = number["questionNumber"]
            if question_number in seen:
                if duplicate_numbers is not None and question_number not in duplicate_numbers:
                    duplicate_numbers.append(question_number)
                continue
            seen.add(question_number)
            mappings.append({
                "questionNumber": question_number,
                "rawAnswerToken": answer["rawAnswerToken"],
                "normalizedAnswer": answer["normalizedAnswer"],
                "numberRowIndex": row_index,
                "answerRowIndex": answer_row_index,
                "columnIndex": number["columnIndex"],
                "answerColumnIndex": answer["columnIndex"],
                "questionCellBBox": number["cellBBox"],
                "answerCellBBox": answer["cellBBox"],
            })
    if not mappings:
        return extract_vertical_table_mappings(matrix, cells, question_format, duplicate_numbers)
    return mappings


def _word_lines(words: list[dict[str, Any]]) -> list[dict[str, Any]]:
    lines: list[dict[str, Any]] = []
    for word in sorted(words, key=lambda item: (float(item.get("top", 0)), float(item.get("x0", 0)))):
        text = str(word.get("text") or "").strip()
        if not text:
            continue
        top = float(word.get("top", 0))
        if not lines or abs(top - lines[-1]["top"]) > 3.0:
            lines.append({"top": top, "bottom": float(word.get("bottom", top)), "words": [word]})
        else:
            lines[-1]["words"].append(word)
            lines[-1]["bottom"] = max(lines[-1]["bottom"], float(word.get("bottom", top)))
            lines[-1]["top"] = min(lines[-1]["top"], top)
    for line in lines:
        line["words"].sort(key=lambda item: float(item.get("x0", 0)))
        line["text"] = " ".join(str(item.get("text") or "").strip() for item in line["words"]).strip()
    return lines


def _table_bbox(table: Any) -> tuple[float, float, float, float] | None:
    value = getattr(table, "_bbox", None)
    if value is None:
        value = getattr(table, "bbox", None)
    try:
        bbox = tuple(float(item) for item in value)
        if len(bbox) == 4 and all(math.isfinite(item) for item in bbox):
            return bbox  # x0, y0, x1, y1 in PDF coordinates
    except (TypeError, ValueError):
        pass
    return None


def _bbox_payload(bbox: tuple[float, float, float, float] | None) -> dict[str, float] | None:
    if bbox is None:
        return None
    return {"x0": bbox[0], "y0": bbox[1], "x1": bbox[2], "y1": bbox[3]}


def find_heading(
    lines: list[dict[str, Any]],
    table_top: float,
    previous_table_bottom: float,
) -> dict[str, Any] | None:
    candidates = [
        line for line in lines
        if float(line["bottom"]) <= table_top + 4.0
        and float(line["top"]) >= previous_table_bottom - 2.0
    ]
    texts = [line["text"] for line in candidates]
    for index in range(len(texts) - 1, -1, -1):
        options = [texts[index]]
        if index + 1 < len(texts):
            options.append(texts[index] + " " + texts[index + 1])
        for candidate in options:
            parsed = parse_heading(candidate)
            if parsed:
                return {
                    **parsed,
                    "bbox": {
                        "x0": min(float(word["x0"]) for word in candidates[index]["words"]),
                        "top": candidates[index]["top"],
                        "x1": max(float(word["x1"]) for word in candidates[index]["words"]),
                        "bottom": candidates[index]["bottom"],
                    },
                }
    return None


def _table_quality(table: Any) -> dict[str, float | None]:
    report = getattr(table, "parsing_report", {}) or {}
    result: dict[str, float | None] = {}
    for key in ("accuracy", "whitespace"):
        value = report.get(key, getattr(table, key, None))
        try:
            number = float(value)
            result[key] = number if math.isfinite(number) else None
        except (TypeError, ValueError):
            result[key] = None
    return result


def _matrix_from_table(table: Any) -> list[list[str]]:
    frame = getattr(table, "df", None)
    if frame is None:
        return []
    try:
        return [[str(value or "").strip() for value in row] for row in frame.fillna("").values.tolist()]
    except AttributeError:
        return [[str(value or "").strip() for value in row] for row in frame]


def _cell_matrix_from_table(table: Any) -> list[list[Any]] | None:
    cells = getattr(table, "cells", None)
    if not cells:
        return None
    try:
        return [list(row) for row in cells]
    except TypeError:
        return None


def _overlap_ratio(
    left: tuple[float, float, float, float] | None,
    right: tuple[float, float, float, float] | None,
) -> float:
    if left is None or right is None:
        return 0.0
    x0 = max(left[0], right[0])
    y0 = max(left[1], right[1])
    x1 = min(left[2], right[2])
    y1 = min(left[3], right[3])
    intersection = max(0.0, x1 - x0) * max(0.0, y1 - y0)
    area_left = max(0.0, left[2] - left[0]) * max(0.0, left[3] - left[1])
    area_right = max(0.0, right[2] - right[0]) * max(0.0, right[3] - right[1])
    union = area_left + area_right - intersection
    return intersection / union if union else 0.0


def _deduplicate_tables(tables: list[dict[str, Any]]) -> list[dict[str, Any]]:
    priority = {"lattice": 0, "network": 1, "stream": 2}
    tables.sort(key=lambda item: (item["page"], priority.get(item["flavor"], 9), tuple((item["bboxPdfPoints"] or {}).get(key, 0.0) for key in ("y1", "x0", "y0", "x1"))))
    kept: list[dict[str, Any]] = []
    for candidate in tables:
        candidate_bbox = candidate.pop("_bboxTuple", None)
        duplicate_index = None
        candidate_signature = [
            (item["questionNumber"], item["rawAnswerToken"]) for item in candidate["mappings"]
        ]
        for index, existing in enumerate(kept):
            existing_signature = [
                (item["questionNumber"], item["rawAnswerToken"]) for item in existing["mappings"]
            ]
            if candidate["page"] == existing["page"] and candidate_signature == existing_signature:
                existing_bbox = existing.get("_bboxTuple")
                if _overlap_ratio(candidate_bbox, existing_bbox) >= 0.75:
                    duplicate_index = index
                    break
        if duplicate_index is None:
            candidate["_bboxTuple"] = candidate_bbox
            kept.append(candidate)
        else:
            existing = kept[duplicate_index]
            existing["alsoDetectedBy"] = sorted(set(existing.get("alsoDetectedBy", [])) | {candidate["flavor"]})
            existing["duplicateNumbers"] = sorted(set(existing.get("duplicateNumbers", [])) | set(candidate.get("duplicateNumbers", [])))
    for table in kept:
        table.pop("_bboxTuple", None)
    return kept


def build_sections(tables: list[dict[str, Any]]) -> list[dict[str, Any]]:
    grouped: dict[str, dict[str, Any]] = {}
    for table in tables:
        heading = table.get("heading")
        if not heading:
            continue
        key = normalized_heading(heading["heading"])
        group = grouped.setdefault(key, {
            "heading": heading["heading"],
            "role": heading["role"],
            "bookletNumber": heading["bookletNumber"],
            "shift": heading["shift"],
            "tableIds": [],
            "pageNumbers": [],
            "mappingsByQuestion": {},
            "duplicateNumbers": [],
            "conflictingNumbers": [],
        })
        group["tableIds"].append(table["id"])
        group["pageNumbers"].append(table["page"])
        group["duplicateNumbers"].extend(table.get("duplicateNumbers", []))
        for mapping in table["mappings"]:
            number = int(mapping["questionNumber"])
            previous = group["mappingsByQuestion"].get(number)
            if previous is not None:
                group["duplicateNumbers"].append(number)
                if previous["rawAnswerToken"] != mapping["rawAnswerToken"]:
                    group["conflictingNumbers"].append(number)
                continue
            group["mappingsByQuestion"][number] = mapping

    result: list[dict[str, Any]] = []
    for group in grouped.values():
        mappings = [
            group["mappingsByQuestion"][number]
            for number in sorted(group["mappingsByQuestion"])
        ]
        duplicate_numbers = sorted(set(group["duplicateNumbers"]))
        conflicting_numbers = sorted(set(group["conflictingNumbers"]))
        ambiguity_reasons = []
        if duplicate_numbers:
            ambiguity_reasons.append("duplicate_question_numbers_across_tables")
        if conflicting_numbers:
            ambiguity_reasons.append("conflicting_answers_across_tables")
        lines = [group["heading"]]
        for mapping in mappings:
            if mapping["questionNumber"] in duplicate_numbers:
                continue
            lines.extend([str(mapping["questionNumber"]), mapping["rawAnswerToken"]])
        result.append({
            "heading": group["heading"],
            "role": group["role"],
            "bookletNumber": group["bookletNumber"],
            "shift": group["shift"],
            "tableIds": sorted(set(group["tableIds"])),
            "pageNumbers": sorted(set(group["pageNumbers"])),
            "mappings": mappings,
            "mappingCount": len(mappings),
            "duplicateNumbers": duplicate_numbers,
            "conflictingNumbers": conflicting_numbers,
            "ambiguityReasons": ambiguity_reasons,
            "eligibleForParsing": bool(mappings) and not ambiguity_reasons,
            "parserText": "\n".join(lines) if not ambiguity_reasons else "",
        })
    return sorted(result, key=lambda item: (item["role"].casefold(), int(item["bookletNumber"])))


def extract_pdf(pdf_path: Path, question_format: str = "multiple_choice") -> dict[str, Any]:
    import camelot
    import pdfplumber

    if not pdf_path.is_file():
        raise ValueError("O caminho do PDF não aponta para um arquivo.")
    file_size = pdf_path.stat().st_size
    if file_size < 8 or file_size > MAX_PDF_BYTES:
        raise ValueError(f"PDF fora do limite de tamanho: {file_size} bytes.")
    with pdf_path.open("rb") as stream:
        if stream.read(5) != b"%PDF-":
            raise ValueError("Assinatura PDF inválida.")

    digest = sha256_file(pdf_path)
    table_candidates: list[dict[str, Any]] = []
    page_payloads: list[dict[str, Any]] = []
    extraction_errors: list[dict[str, Any]] = []

    with pdfplumber.open(str(pdf_path)) as pdf:
        page_count = len(pdf.pages)
        if page_count < 1 or page_count > MAX_PAGES:
            raise ValueError(f"PDF deve conter entre 1 e {MAX_PAGES} páginas.")

        for page_number, page in enumerate(pdf.pages, start=1):
            text = page.extract_text(layout=True) or page.extract_text() or ""
            words = page.extract_words(
                x_tolerance=2,
                y_tolerance=3,
                keep_blank_chars=False,
                use_text_flow=False,
            ) or []
            page_payloads.append({
                "page": page_number,
                "nativeText": text,
                "nativeTextCharacters": len(text.strip()),
                "nativeTextWordCount": len(words),
                "width": float(page.width),
                "height": float(page.height),
            })

            line_groups = _word_lines(words)
            raw_tables: list[dict[str, Any]] = []
            for flavor in FLAVORS:
                try:
                    found = camelot.read_pdf(
                        str(pdf_path),
                        pages=str(page_number),
                        flavor=flavor,
                    )
                except Exception as error:  # parser failure is diagnostic, not data
                    extraction_errors.append({
                        "page": page_number,
                        "flavor": flavor,
                        "error": f"{type(error).__name__}: {error}"[:500],
                    })
                    continue

                for table_index, table in enumerate(found):
                    matrix = _matrix_from_table(table)
                    cells = _cell_matrix_from_table(table)
                    table_duplicates: list[int] = []
                    mappings = extract_table_mappings(matrix, cells, question_format, table_duplicates)
                    if not mappings:
                        continue
                    bbox = _table_bbox(table)
                    table_top = float(page.height) - bbox[3] if bbox else 0.0
                    table_bottom = float(page.height) - bbox[1] if bbox else 0.0
                    previous_bottom = max(
                        (
                            item["tableBottom"]
                            for item in raw_tables
                            if item["tableBottom"] < table_top - 4.0
                        ),
                        default=0.0,
                    )
                    heading = find_heading(line_groups, table_top, previous_bottom)
                    quality = _table_quality(table)
                    page_value = int(getattr(table, "page", page_number) or page_number)
                    for mapping in mappings:
                        mapping["page"] = page_value
                        mapping["flavor"] = flavor
                        mapping["tableBBoxPdfPoints"] = _bbox_payload(bbox)
                    signature = json.dumps(
                        [(item["questionNumber"], item["rawAnswerToken"]) for item in mappings],
                        separators=(",", ":"),
                    )
                    table_id = hashlib.sha256(
                        f"{page_value}:{flavor}:{bbox}:{signature}".encode("utf-8")
                    ).hexdigest()[:20]
                    for mapping in mappings:
                        mapping["tableId"] = table_id
                    raw_tables.append({
                        "page": page_value,
                        "flavor": flavor,
                        "id": table_id,
                        "bboxPdfPoints": _bbox_payload(bbox),
                        "_bboxTuple": bbox,
                        "bboxTuple": bbox,
                        "tableTop": table_top,
                        "tableBottom": table_bottom,
                        "rowCount": len(matrix),
                        "columnCount": max((len(row) for row in matrix), default=0),
                        "accuracy": quality["accuracy"],
                        "whitespace": quality["whitespace"],
                        "heading": heading,
                        "mappings": mappings,
                        "duplicateNumbers": table_duplicates,
                    })

            for item in raw_tables:
                item.pop("tableTop", None)
                item.pop("tableBottom", None)
                item.pop("bboxTuple", None)
                table_candidates.append(item)

    deduplicated = _deduplicate_tables(table_candidates)
    sections = build_sections(deduplicated)
    parser_text = "\n\n".join(
        section["parserText"] for section in sections if section["eligibleForParsing"]
    )
    native_text = "\n".join(page["nativeText"] for page in page_payloads)

    return {
        "schemaVersion": SCHEMA_VERSION,
        "extractor": "pdfplumber-camelot-native-table-v1",
        "source": {
            "sha256": digest,
            "bytes": file_size,
            "pageCount": len(page_payloads),
        },
        "pages": page_payloads,
        "tables": deduplicated,
        "sections": sections,
        "parserText": parser_text,
        "diagnostics": {
            "nativeTextPages": sum(1 for page in page_payloads if page["nativeTextCharacters"] > 0),
            "pagesWithTables": len({table["page"] for table in deduplicated}),
            "tablesFound": len(deduplicated),
            "sectionsFound": len(sections),
            "mappableAnswers": sum(section["mappingCount"] for section in sections),
            "ambiguousSections": sum(1 for section in sections if section["ambiguityReasons"]),
            "flavorsUsed": sorted({table["flavor"] for table in deduplicated}),
            "errors": extraction_errors[:80],
        },
        "nativeText": native_text,
        "requiresHumanReview": True,
    }


def main() -> int:
    parser = argparse.ArgumentParser(description="Extrai tabelas de gabaritos PDF sem OCR.")
    parser.add_argument("--pdf", type=Path, required=True)
    parser.add_argument("--output", type=Path, required=True)
    parser.add_argument("--question-format", choices=("multiple_choice", "true_false"), default="multiple_choice")
    args = parser.parse_args()

    result = extract_pdf(args.pdf, args.question_format)
    args.output.parent.mkdir(parents=True, exist_ok=True)
    temporary = args.output.with_suffix(args.output.suffix + ".tmp")
    temporary.write_text(json.dumps(result, ensure_ascii=False, indent=2), encoding="utf-8")
    temporary.replace(args.output)
    print(json.dumps({
        "extractor": result["extractor"],
        "sha256": result["source"]["sha256"],
        "pages": result["source"]["pageCount"],
        "nativeTextPages": result["diagnostics"]["nativeTextPages"],
        "tables": result["diagnostics"]["tablesFound"],
        "sections": result["diagnostics"]["sectionsFound"],
        "mappableAnswers": result["diagnostics"]["mappableAnswers"],
        "requiresHumanReview": True,
    }, ensure_ascii=False))
    return 0


if __name__ == "__main__":
    try:
        raise SystemExit(main())
    except Exception as error:
        print(f"{type(error).__name__}: {error}", file=sys.stderr)
        raise SystemExit(1)
