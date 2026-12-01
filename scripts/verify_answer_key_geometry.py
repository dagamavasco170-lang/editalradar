#!/usr/bin/env python3
"""Independent cell-level verification for native PDF answer-key extraction."""
from __future__ import annotations
import argparse
import hashlib
import json
import math
from datetime import datetime, timezone
from pathlib import Path
from typing import Any
import fitz  # PyMuPDF

ALLOWED = {"A", "B", "C", "D", "E", "F", "X", "*", "ANULADA"}

def sha256_file(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as source:
        for chunk in iter(lambda: source.read(1024 * 1024), b""):
            digest.update(chunk)
    return digest.hexdigest()

def normalized(value: Any) -> str:
    return " ".join(str(value or "").split())

def bbox_values(bbox: Any) -> tuple[float, float, float, float] | None:
    if not isinstance(bbox, dict):
        return None
    try:
        values = tuple(float(bbox[key]) for key in ("x0", "y0", "x1", "y1"))
    except (KeyError, TypeError, ValueError):
        return None
    if not all(math.isfinite(value) for value in values) or values[2] <= values[0] or values[3] <= values[1]:
        return None
    return values

def bbox_inside(table_bbox: Any, cell_bbox: Any, tolerance: float = 2.0) -> bool:
    table = bbox_values(table_bbox)
    cell = bbox_values(cell_bbox)
    if table is None or cell is None:
        return False
    return (
        cell[0] >= table[0] - tolerance and cell[1] >= table[1] - tolerance
        and cell[2] <= table[2] + tolerance and cell[3] <= table[3] + tolerance
    )

def tokens_in_cell(page: Any, bbox: Any) -> list[str]:
    if not isinstance(bbox, dict):
        return []
    try:
        x0, y0, x1, y1 = (float(bbox[k]) for k in ("x0", "y0", "x1", "y1"))
    except (KeyError, TypeError, ValueError):
        return []
    if not all(math.isfinite(v) for v in (x0, y0, x1, y1)) or x1 <= x0 or y1 <= y0:
        return []
    rect = fitz.Rect(x0, page.rect.height - y1, x1, page.rect.height - y0)
    found = []
    for word in page.get_text("words"):
        word_rect = fitz.Rect(word[:4])
        center = fitz.Point((word_rect.x0 + word_rect.x1) / 2, (word_rect.y0 + word_rect.y1) / 2)
        if rect.contains(center):
            found.append(str(word[4]))
    return found

def verify_section(document: Any, section: dict[str, Any], expected: int) -> dict[str, Any]:
    issues = []
    heading = normalized(section.get("heading"))
    pages = section.get("pageNumbers") or []
    mappings = section.get("mappings") or []
    q_matches = a_matches = pair_matches = stars = 0
    numbers = []
    mapped_pages = set()
    if not heading:
        issues.append({"type": "missing_heading"})
    if len(pages) != 1:
        issues.append({"type": "section_must_map_to_one_page"})
    valid_pages = [int(p) for p in pages if str(p).isdigit() and 1 <= int(p) <= len(document)]
    if len(valid_pages) != 1:
        issues.append({"type": "invalid_section_page", "pages": pages})
    if len(mappings) != expected:
        issues.append({"type": "wrong_mapping_count", "expected": expected, "actual": len(mappings)})
    if section.get("eligibleForParsing") is not True:
        issues.append({"type": "section_not_eligible"})
    if section.get("duplicateNumbers"):
        issues.append({"type": "duplicate_numbers", "numbers": section["duplicateNumbers"]})
    if section.get("conflictingNumbers"):
        issues.append({"type": "conflicting_answers", "numbers": section["conflictingNumbers"]})
    if section.get("ambiguityReasons"):
        issues.append({"type": "ambiguous_section", "reasons": section["ambiguityReasons"]})
    for mapping in mappings:
        try:
            number = int(mapping.get("questionNumber"))
            page_number = int(mapping.get("page"))
        except (TypeError, ValueError):
            issues.append({"type": "invalid_mapping_identity"})
            continue
        numbers.append(number)
        mapped_pages.add(page_number)
        if not 1 <= page_number <= len(document):
            issues.append({"type": "mapping_page_out_of_range", "question": number})
            continue
        page = document[page_number - 1]
        question_bbox = mapping.get("questionCellBBox")
        answer_bbox = mapping.get("answerCellBBox")
        table_bbox = mapping.get("tableBBoxPdfPoints")
        question_values = bbox_values(question_bbox)
        answer_values = bbox_values(answer_bbox)
        table_values = bbox_values(table_bbox)
        if question_values is None:
            issues.append({"type": "invalid_question_cell_bbox", "question": number})
        if answer_values is None:
            issues.append({"type": "invalid_answer_cell_bbox", "question": number})
        if table_values is None:
            issues.append({"type": "invalid_table_bbox", "question": number})
        if question_values is not None and table_values is not None and not bbox_inside(table_bbox, question_bbox):
            issues.append({"type": "question_cell_outside_table_bbox", "question": number})
        if answer_values is not None and table_values is not None and not bbox_inside(table_bbox, answer_bbox):
            issues.append({"type": "answer_cell_outside_table_bbox", "question": number})
        number_tokens = tokens_in_cell(page, question_bbox)
        if number_tokens == [str(number)]:
            q_matches += 1
        else:
            issues.append({"type": "question_cell_mismatch", "page": page_number,
                           "question": number, "found": number_tokens})
        raw = str(mapping.get("rawAnswerToken") or "").strip().upper()
        norm = str(mapping.get("normalizedAnswer") or "").strip().upper()
        expected_norm = "ANULADA" if raw in {"*", "X", "ANULADA"} else raw
        if raw not in ALLOWED:
            issues.append({"type": "invalid_answer_token", "page": page_number, "question": number, "token": raw})
        if norm != expected_norm:
            issues.append({"type": "answer_normalization_mismatch", "question": number,
                           "raw": raw, "normalized": norm})
        answer_tokens = tokens_in_cell(page, answer_bbox)
        if answer_tokens == [raw]:
            a_matches += 1
        else:
            issues.append({"type": "answer_cell_mismatch", "page": page_number,
                           "question": number, "expected": raw, "found": answer_tokens})
        try:
            number_row = int(mapping.get("numberRowIndex"))
            answer_row = int(mapping.get("answerRowIndex"))
            number_column = int(mapping.get("columnIndex"))
            answer_column = int(mapping.get("answerColumnIndex"))
        except (TypeError, ValueError):
            issues.append({"type": "mapping_layout_metadata_missing", "question": number})
        else:
            layout_ok = False
            if question_values is not None and answer_values is not None:
                if number_row != answer_row:
                    # Horizontal layout: question and answer cells share a column,
                    # and the question-number row is immediately above the answer row.
                    layout_ok = (
                        number_row < answer_row
                        and number_column == answer_column
                        and abs(question_values[0] - answer_values[0]) <= 2.0
                        and abs(question_values[2] - answer_values[2]) <= 2.0
                        and abs(question_values[1] - answer_values[3]) <= 2.0
                    )
                    if not layout_ok:
                        issues.append({"type": "horizontal_pair_geometry_mismatch", "question": number})
                else:
                    # Vertical layout: answer is the next populated cell to the right,
                    # on the same visual row as the question-number cell.
                    overlap_y = max(0.0, min(question_values[3], answer_values[3]) - max(question_values[1], answer_values[1]))
                    min_height = min(question_values[3] - question_values[1], answer_values[3] - answer_values[1])
                    layout_ok = (
                        answer_column == number_column + 1
                        and question_values[2] <= answer_values[0] + 2.0
                        and answer_values[0] - question_values[2] <= 2.0
                        and min_height > 0
                        and overlap_y / min_height >= 0.5
                    )
                    if not layout_ok:
                        issues.append({"type": "vertical_pair_geometry_mismatch", "question": number})
            if layout_ok:
                pair_matches += 1
        stars += int(raw == "*")
    if numbers != list(range(1, expected + 1)):
        issues.append({"type": "question_sequence_mismatch"})
    if len(mapped_pages) != 1 or (valid_pages and mapped_pages != {valid_pages[0]}):
        issues.append({"type": "mapping_page_mismatch", "section_pages": valid_pages,
                       "mapping_pages": sorted(mapped_pages)})
    if valid_pages and heading and heading not in normalized(document[valid_pages[0] - 1].get_text("text")):
        issues.append({"type": "heading_not_in_native_pdf_text", "heading": heading})
    return {"heading": heading, "pageNumbers": valid_pages, "mappingCount": len(mappings),
            "questionCellMatches": q_matches, "answerCellMatches": a_matches,
            "pairingMatches": pair_matches, "asteriskCount": stars, "passed": not issues, "issues": issues}

def verify(pdf_path: Path, report_path: Path, engine: str, questions: int, sections_expected: int) -> dict[str, Any]:
    report = json.loads(report_path.read_text(encoding="utf-8"))
    actual_sha = sha256_file(pdf_path)
    source = report.get("source") or {}
    issues = []
    if actual_sha != source.get("sha256"):
        issues.append({"type": "source_sha256_mismatch", "expected": source.get("sha256"), "actual": actual_sha})
    engine_report = (report.get("engines") or {}).get(engine) or {}
    sections = engine_report.get("sections") or []
    if engine_report.get("status") != "success":
        issues.append({"type": "engine_not_successful", "status": engine_report.get("status")})
    if engine_report.get("requiresHumanReview") is not True:
        issues.append({"type": "human_review_flag_missing"})
    if report.get("publication", {}).get("allowed") is not False:
        issues.append({"type": "publication_gate_not_closed"})
    if len(sections) != sections_expected:
        issues.append({"type": "wrong_section_count", "expected": sections_expected, "actual": len(sections)})
    with fitz.open(pdf_path) as document:
        results = [verify_section(document, item, questions) for item in sections]
        pages = len(document)
    for result in results:
        issues.extend({"section": result["heading"], **item} for item in result["issues"])
    mappings = sum(item["mappingCount"] for item in results)
    q_matches = sum(item["questionCellMatches"] for item in results)
    a_matches = sum(item["answerCellMatches"] for item in results)
    passed = not issues and all(item["passed"] for item in results)
    return {
        "schemaVersion": 1, "verifiedAt": datetime.now(timezone.utc).isoformat(),
        "source": {"url": source.get("url"), "sha256": actual_sha, "pageCount": pages},
        "engine": engine, "verificationMethod": "pymupdf-native-word-centers-and-question-answer-cell-pair-geometry",
        "expectedQuestionsPerSection": questions, "expectedSections": sections_expected,
        "sectionCount": len(results), "passedSections": sum(int(x["passed"]) for x in results),
        "totalMappings": mappings, "questionCellMatches": q_matches,
        "answerCellMatches": a_matches, "pairingMatches": sum(item["pairingMatches"] for item in results),
        "cellChecksPassed": q_matches + a_matches + sum(item["pairingMatches"] for item in results),
        "totalCellChecks": 3 * mappings,
        "asteriskCount": sum(x["asteriskCount"] for x in results), "mismatchCount": len(issues),
        "status": "passed" if passed else "failed", "requiresHumanReview": True,
        "publication": {"allowed": False, "reason": "geometry_check_is_not_human_attestation"},
        "visualReviewRequired": True, "sections": results, "issues": issues
    }

def markdown(result: dict[str, Any]) -> str:
    lines = [
        "# Verificação geométrica do gabarito oficial", "",
        f"- Status: **{result['status']}**",
        f"- PDF SHA-256: `{result['source']['sha256']}`",
        f"- Páginas: {result['source']['pageCount']}",
        f"- Seções completas: {result['passedSections']}/{result['sectionCount']}",
        f"- Pares número→resposta: {result['totalMappings']}",
        f"- Caixas de número conferidas: {result['questionCellMatches']}/{result['totalMappings']}",
        f"- Caixas de resposta conferidas: {result['answerCellMatches']}/{result['totalMappings']}",
        f"- Associações geométricas válidas: {result['pairingMatches']}/{result['totalMappings']}",
        f"- Verificações aprovadas: {result['cellChecksPassed']}/{result['totalCellChecks']}",
        f"- Asteriscos literais: {result['asteriskCount']}",
        f"- Divergências: {result['mismatchCount']}", "",
        "A verificação confirma o número e o token literal nas caixas nativas, sua posição relativa e o alinhamento entre células de número e resposta. Ela não substitui a revisão visual humana e não autoriza publicação automática.", "",
        "| Seção | Página | Pares | Números | Respostas | Associação | Asteriscos | Status |",
        "|---|---:|---:|---:|---:|---:|---:|---|"
    ]
    for item in result["sections"]:
        lines.append(f"| {item['heading']} | {','.join(map(str, item['pageNumbers']))} | {item['mappingCount']} | "
                     f"{item['questionCellMatches']} | {item['answerCellMatches']} | {item['pairingMatches']} | {item['asteriskCount']} | "
                     f"{'OK' if item['passed'] else 'ERRO'} |")
    if result["issues"]:
        lines.extend(["", "## Divergências"])
        lines.extend(f"- `{json.dumps(x, ensure_ascii=False)}`" for x in result["issues"][:100])
    return "\n".join(lines) + "\n"

def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--pdf", required=True, type=Path)
    parser.add_argument("--report", required=True, type=Path)
    parser.add_argument("--engine", default="camelot")
    parser.add_argument("--expected-questions", default=70, type=int)
    parser.add_argument("--expected-sections", default=41, type=int)
    parser.add_argument("--output", required=True, type=Path)
    args = parser.parse_args()
    result = verify(args.pdf, args.report, args.engine, args.expected_questions, args.expected_sections)
    args.output.parent.mkdir(parents=True, exist_ok=True)
    args.output.write_text(json.dumps(result, ensure_ascii=False, indent=2), encoding="utf-8")
    args.output.with_suffix(".md").write_text(markdown(result), encoding="utf-8")
    print(markdown(result))
    return 0 if result["status"] == "passed" else 1

if __name__ == "__main__":
    raise SystemExit(main())
