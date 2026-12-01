#!/usr/bin/env python3
"""Benchmark isolado de extratores de gabaritos oficiais.

Executa somente sobre PDF oficial validado e nunca publica respostas. Os motores
produzem texto, tabelas e evidências; a associação final continua sujeita à
conferência da página oficial e à revisão humana.
"""
from __future__ import annotations

import argparse
import base64
import csv
import hashlib
import html
import ipaddress
import socket
from html.parser import HTMLParser
import json
import os
from pathlib import Path
import re
import shutil
import subprocess
import sys
import time
import traceback
import urllib.parse
import urllib.error
import urllib.request
from datetime import datetime, timezone
from typing import Any

DEFAULT_URL = (
    "https://conhecimento.fgv.br/sites/default/files/concursos/"
    "18.11-gabarito-definitivo_ajustado.pdf"
)
DEFAULT_PAGES = "1-6,10,11,14,17,21"
MAX_PDF_BYTES = 25 * 1024 * 1024
MAX_PAGES = 120
MAX_REDIRECTS = 5
USER_AGENT = "EditalRadar-AnswerKey-Extractor-Benchmark/1.0"
ENGINES = ("tesseract", "camelot", "docling", "paddleocr", "opendataloader", "surya", "lightonocr")


def is_allowed_fgv_url(url: str) -> bool:
    parsed = urllib.parse.urlparse(url)
    host = (parsed.hostname or "").lower()
    return parsed.scheme == "https" and (host == "fgv.br" or host.endswith(".fgv.br"))


def validate_public_fgv_url(url: str) -> list[str]:
    """Validate every download hop and reject non-public DNS destinations."""
    if not is_allowed_fgv_url(url):
        raise ValueError("O benchmark aceita somente URLs HTTPS oficiais *.fgv.br.")
    parsed = urllib.parse.urlparse(url)
    if parsed.username or parsed.password or parsed.port not in (None, 443):
        raise ValueError("URL oficial contém credenciais ou porta não permitida.")
    host = parsed.hostname or ""
    try:
        resolved = sorted({item[4][0] for item in socket.getaddrinfo(host, 443, type=socket.SOCK_STREAM)})
    except OSError as exc:
        raise ValueError("Falha ao resolver o host oficial.") from exc
    if not resolved:
        raise ValueError("Host oficial não possui endereços resolvidos.")
    for address in resolved:
        ip = ipaddress.ip_address(address)
        if not ip.is_global or ip.is_multicast or ip.is_unspecified or ip.is_loopback or ip.is_link_local or ip.is_private or ip.is_reserved:
            raise ValueError("Host oficial resolveu para endereço IP não público.")
    return resolved


class _NoRedirectHandler(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None


def download_official_pdf(url: str, destination: Path) -> dict[str, Any]:
    current_url = url
    opener = urllib.request.build_opener(_NoRedirectHandler())
    for redirect_count in range(MAX_REDIRECTS + 1):
        validate_public_fgv_url(current_url)
        request = urllib.request.Request(
            current_url,
            headers={"User-Agent": USER_AGENT, "Accept": "application/pdf,*/*;q=0.8"},
        )
        try:
            response = opener.open(request, timeout=120)
        except urllib.error.HTTPError as exc:
            if exc.code in (301, 302, 303, 307, 308):
                location = exc.headers.get("Location")
                exc.close()
                if not location:
                    raise ValueError("Redirecionamento sem destino.") from exc
                if redirect_count >= MAX_REDIRECTS:
                    raise ValueError("Limite de redirecionamentos excedido.") from exc
                current_url = urllib.parse.urljoin(current_url, location)
                continue
            raise
        with response:
            final_url = response.geturl()
            if final_url != current_url:
                raise ValueError("O downloader não pode seguir redirecionamentos automaticamente.")
            digest = hashlib.sha256()
            chunks: list[bytes] = []
            total = 0
            while True:
                chunk = response.read(1024 * 1024)
                if not chunk:
                    break
                total += len(chunk)
                if total > MAX_PDF_BYTES:
                    raise ValueError("PDF oficial excede o limite de 25 MiB.")
                digest.update(chunk)
                chunks.append(chunk)
        body = b"".join(chunks)
        if len(body) < 8 or not body.startswith(b"%PDF-"):
            raise ValueError("A URL oficial não retornou um PDF válido.")
        destination.parent.mkdir(parents=True, exist_ok=True)
        temporary = destination.with_suffix(destination.suffix + ".tmp")
        temporary.write_bytes(body)
        temporary.replace(destination)
        return {"url": current_url, "bytes": len(body), "sha256": digest.hexdigest()}
    raise ValueError("Não foi possível resolver os redirecionamentos do PDF oficial.")


def sha256_file(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as source:
        for chunk in iter(lambda: source.read(1024 * 1024), b""):
            digest.update(chunk)
    return digest.hexdigest()


def pdf_page_count(path: Path) -> int:
    if not shutil.which("pdfinfo"):
        raise RuntimeError("Poppler pdfinfo não está instalado.")
    result = subprocess.run(
        ["pdfinfo", str(path)], check=True, capture_output=True, text=True, timeout=30
    )
    match = re.search(r"^Pages:\s+(\d+)\s*$", result.stdout, re.MULTILINE)
    if not match:
        raise ValueError("Não foi possível determinar o número de páginas do PDF.")
    count = int(match.group(1))
    if count < 1 or count > MAX_PAGES:
        raise ValueError(f"Quantidade de páginas fora do limite permitido: {count}.")
    return count


def parse_page_selection(value: str, page_count: int) -> list[int]:
    pages: set[int] = set()
    for part in str(value or "").split(","):
        token = part.strip()
        if not token:
            continue
        if "-" in token:
            pieces = token.split("-", 1)
            if not pieces[0].isdigit() or not pieces[1].isdigit():
                raise ValueError(f"Intervalo de página inválido: {token}")
            start, end = int(pieces[0]), int(pieces[1])
        else:
            if not token.isdigit():
                raise ValueError(f"Número de página inválido: {token}")
            start = end = int(token)
        if start < 1 or end < start or end > page_count:
            raise ValueError(f"Página fora do PDF: {token} (total: {page_count}).")
        pages.update(range(start, end + 1))
    if not pages:
        raise ValueError("Informe pelo menos uma página para o benchmark.")
    return sorted(pages)


def page_range_for_surya(pages: list[int]) -> str:
    """Surya usa índices de página iniciados em zero."""
    values = sorted(page - 1 for page in pages)
    groups: list[str] = []
    start = previous = values[0]
    for value in values[1:]:
        if value == previous + 1:
            previous = value
            continue
        groups.append(str(start) if start == previous else f"{start}-{previous}")
        start = previous = value
    groups.append(str(start) if start == previous else f"{start}-{previous}")
    return ",".join(groups)


class _HtmlTables(HTMLParser):
    def __init__(self) -> None:
        super().__init__(convert_charrefs=True)
        self.tables: list[list[list[str]]] = []
        self.table: list[list[str]] | None = None
        self.row: list[str] | None = None
        self.cell: list[str] | None = None
        self.text_parts: list[str] = []

    def handle_starttag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        tag = tag.lower()
        if tag == "table" and self.table is None:
            self.table = []
        elif tag == "tr" and self.table is not None:
            self.row = []
        elif tag in {"td", "th"} and self.row is not None:
            self.cell = []

    def handle_data(self, data: str) -> None:
        if self.cell is not None:
            self.cell.append(data)
        self.text_parts.append(data)

    def handle_endtag(self, tag: str) -> None:
        tag = tag.lower()
        if tag in {"td", "th"} and self.cell is not None and self.row is not None:
            self.row.append(" ".join("".join(self.cell).split()))
            self.cell = None
        elif tag == "tr" and self.row is not None and self.table is not None:
            if self.row:
                self.table.append(self.row)
            self.row = None
        elif tag == "table" and self.table is not None:
            if self.table:
                self.tables.append(self.table)
            self.table = None


def parse_html_tables(value: str) -> list[list[list[str]]]:
    parser = _HtmlTables()
    parser.feed(str(value or ""))
    parser.close()
    return parser.tables


def strip_html(value: str) -> str:
    parser = _HtmlTables()
    parser.feed(str(value or ""))
    parser.close()
    return " ".join("".join(parser.text_parts).split())


def _recursive_text(node: Any) -> str:
    if isinstance(node, str):
        return node.strip()
    if isinstance(node, list):
        return " ".join(part for part in (_recursive_text(item) for item in node) if part)
    if isinstance(node, dict):
        own = str(node.get("content") or "").strip()
        nested = _recursive_text(node.get("kids") or [])
        return " ".join(part for part in (own, nested) if part)
    return ""


def _empty_pages(selected_pages: list[int]) -> dict[int, dict[str, Any]]:
    return {
        number: {"page": number, "text": "", "blocks": [], "tables": [], "tableBboxes": [], "tableCellBboxes": [], "tableHeadings": []}
        for number in selected_pages
    }


def normalize_bbox(value: Any) -> Any:
    """Return a JSON-safe bounding box without discarding coordinate provenance."""
    if value is None:
        return None
    for method_name in ("model_dump", "to_dict"):
        method = getattr(value, method_name, None)
        if callable(method):
            try:
                return normalize_bbox(method())
            except Exception:
                pass
    if hasattr(value, "tolist") and callable(value.tolist):
        try:
            return normalize_bbox(value.tolist())
        except Exception:
            pass
    if isinstance(value, dict):
        safe = {}
        for key, item in value.items():
            if isinstance(item, (str, int, float, bool)) or item is None:
                safe[str(key)] = item
            elif isinstance(item, (list, tuple, dict)):
                safe[str(key)] = normalize_bbox(item)
        return safe or None
    if isinstance(value, (list, tuple)):
        try:
            return [float(item) for item in value]
        except (TypeError, ValueError):
            return [normalize_bbox(item) for item in value]
    coordinate_names = ("l", "t", "r", "b")
    if all(hasattr(value, name) for name in coordinate_names):
        result = {name: float(getattr(value, name)) for name in coordinate_names}
        origin = getattr(value, "coord_origin", None)
        if origin is not None:
            result["coord_origin"] = str(origin)
        return result
    return None


def _add_block(
    pages: dict[int, dict[str, Any]],
    page_number: int,
    label: str,
    content: str,
    bbox: Any = None,
    tables: list[list[list[str]]] | None = None,
    table_cell_bboxes: list[list[list[Any]]] | None = None,
    table_heading: dict[str, str] | None = None,
) -> None:
    if page_number not in pages:
        return
    clean = strip_html(content) if "<" in content and ">" in content else str(content or "").strip()
    if clean:
        pages[page_number]["text"] = (pages[page_number]["text"] + "\n" + clean).strip()
    bbox = normalize_bbox(bbox)
    pages[page_number]["blocks"].append({
        "label": label,
        "content": content,
        "bbox": bbox,
    })
    for table_index, matrix in enumerate(tables or []):
        if matrix:
            pages[page_number]["tables"].append(matrix)
            pages[page_number]["tableBboxes"].append(bbox)
            cell_boxes = (
                table_cell_bboxes[table_index]
                if table_cell_bboxes and table_index < len(table_cell_bboxes)
                else []
            )
            pages[page_number]["tableCellBboxes"].append(cell_boxes)
            pages[page_number]["tableHeadings"].append(table_heading)


def parse_opendataloader_section_heading(value: str) -> dict[str, str] | None:
    line = " ".join(str(value or "").split())
    match = re.fullmatch(
        r"(?P<role>.+?)\s*[-–—]\s*(?:TIPO\s*)?(?P<booklet>\d{1,2})",
        line,
        re.IGNORECASE,
    )
    if not match:
        return None
    role = match.group("role").strip(" -–—")
    if len(role) < 3:
        return None
    return {
        "heading": line,
        "role": role,
        "bookletNumber": str(int(match.group("booklet"))),
        "shift": "",
    }


def split_opendataloader_answer_cell(value: str) -> tuple[str, str] | None:
    """Split one tagged PDF cell such as '12\nB' without guessing."""
    match = re.fullmatch(
        r"\s*(?P<number>\d{1,3})\s*[\r\n]+\s*(?P<answer>ANULADA|[A-F]|X|\*)\s*",
        str(value or ""),
        re.IGNORECASE,
    )
    if not match:
        return None
    number = str(int(match.group("number")))
    if not 1 <= int(number) <= 300:
        return None
    return number, match.group("answer").upper()


def normalize_opendataloader(payload: dict[str, Any], selected_pages: list[int]) -> list[dict[str, Any]]:
    pages = _empty_pages(selected_pages)
    current_heading: dict[int, dict[str, str] | None] = {}
    for element in payload.get("kids", []) or []:
        if not isinstance(element, dict):
            continue
        try:
            page_number = int(element.get("page number") or selected_pages[0])
        except (TypeError, ValueError):
            page_number = selected_pages[0]
        if page_number not in pages:
            continue
        kind = str(element.get("type") or "element")
        bbox = element.get("bounding box")
        if kind.casefold() == "heading":
            heading_text = str(element.get("content") or _recursive_text(element))
            parsed_heading = parse_opendataloader_section_heading(heading_text)
            if parsed_heading:
                current_heading[page_number] = parsed_heading
            _add_block(pages, page_number, kind, heading_text, bbox)
        elif kind.casefold() == "table":
            matrix: list[list[str]] = []
            cell_bbox_matrix: list[list[Any]] = []
            paired_rows: list[list[str]] = []
            paired_cell_boxes: list[list[Any]] = []
            all_cells_are_answer_pairs = True
            for row in element.get("rows", []) or []:
                if not isinstance(row, dict):
                    continue
                raw_cells = []
                row_cell_boxes = []
                paired_row = []
                paired_boxes = []
                row_pair_valid = True
                for cell in row.get("cells", []) or []:
                    raw_text = _recursive_text(cell.get("kids") or [])
                    raw_cells.append(raw_text)
                    cell_bbox = normalize_bbox(cell.get("bounding box"))
                    row_cell_boxes.append(cell_bbox)
                    if not raw_text.strip():
                        continue
                    split_value = split_opendataloader_answer_cell(raw_text)
                    if split_value is None:
                        row_pair_valid = False
                    else:
                        paired_row.extend(split_value)
                        paired_boxes.append(cell_bbox)
                if raw_cells:
                    matrix.append(raw_cells)
                    cell_bbox_matrix.append(row_cell_boxes)
                    if row_pair_valid and len(paired_row) >= 10 and len(paired_row) % 2 == 0:
                        paired_rows.append(paired_row)
                        paired_cell_boxes.append(paired_boxes)
                    else:
                        all_cells_are_answer_pairs = False

            # In this official FGV PDF, each tagged cell stores the question
            # number and answer on separate text lines. Preserve the native
            # cell box while reshaping each row into alternating number/token.
            if all_cells_are_answer_pairs and paired_rows and len(paired_rows) == len(matrix):
                matrix = paired_rows
                cell_bbox_matrix = paired_cell_boxes
            _add_block(
                pages,
                page_number,
                kind,
                json.dumps(matrix, ensure_ascii=False),
                bbox,
                [matrix] if matrix else [],
                [cell_bbox_matrix] if matrix else [],
                current_heading.get(page_number),
            )
        else:
            content = str(element.get("content") or _recursive_text(element))
            _add_block(pages, page_number, kind, content, bbox)
    return [pages[number] for number in selected_pages]

def normalize_surya(payload: dict[str, Any], input_stem: str, selected_pages: list[int]) -> list[dict[str, Any]]:
    document = payload.get(input_stem)
    if document is None and payload:
        document = next(iter(payload.values()))
    if not isinstance(document, list):
        raise ValueError("O Surya não retornou a lista de páginas esperada.")
    pages = _empty_pages(selected_pages)
    for index, page in enumerate(document):
        if not isinstance(page, dict):
            continue
        # Surya's documented result schema keeps pages in source order. Use
        # an explicit 1-based page_number only when supplied; otherwise map
        # back to the requested page list (which may be non-contiguous).
        reported = page.get("page_number")
        try:
            page_number = int(reported) if reported is not None else selected_pages[min(index, len(selected_pages) - 1)]
        except (TypeError, ValueError):
            page_number = selected_pages[min(index, len(selected_pages) - 1)]
        for block in page.get("blocks", []) or []:
            if not isinstance(block, dict):
                continue
            label = str(block.get("label") or block.get("raw_label") or "Text")
            content = str(block.get("html") or block.get("text") or "")
            table_html = parse_html_tables(content)
            _add_block(pages, page_number, label, content, block.get("bbox"), table_html)
    return [pages[number] for number in selected_pages]


def parse_lighton_grounding(value: str) -> list[dict[str, Any]]:
    pattern = re.compile(
        r"!\[(?P<label>[^\]]+)\]\((?P<coords>\d+\s*,\s*\d+\s*,\s*\d+\s*,\s*\d+)\)\s*(?P<text>.*?)(?=\n!\[|\Z)",
        re.DOTALL,
    )
    blocks = []
    for match in pattern.finditer(str(value or "")):
        coords = [int(part.strip()) for part in match.group("coords").split(",")]
        content = match.group("text").strip()
        blocks.append({
            "label": match.group("label").strip(),
            "bboxNormalized1000": coords,
            "content": content,
            "tables": parse_html_tables(content),
        })
    return blocks


def render_selected_pages(
    pdf_path: Path,
    selected_pages: list[int],
    destination: Path,
    dpi: int = 160,
    grayscale: bool = False,
) -> dict[int, Path]:
    if not shutil.which("pdftoppm"):
        raise RuntimeError("Poppler pdftoppm não está instalado.")
    destination.mkdir(parents=True, exist_ok=True)
    rendered = {}
    for page_number in selected_pages:
        prefix = destination / f"page-{page_number:04d}"
        command = [
            "pdftoppm", "-f", str(page_number), "-l", str(page_number), "-singlefile",
            "-png", "-r", str(dpi),
        ]
        if grayscale:
            command.append("-gray")
        command.extend([str(pdf_path), str(prefix)])
        subprocess.run(command, check=True, capture_output=True, timeout=180)
        image_path = prefix.with_suffix(".png")
        if not image_path.is_file() or image_path.stat().st_size < 100:
            raise RuntimeError(f"Não foi possível renderizar a página {page_number}.")
        rendered[page_number] = image_path
    return rendered


def parse_tesseract_tsv(tsv: str) -> dict[str, Any]:
    lines: dict[tuple[str, str, str, str], list[str]] = {}
    confidences: list[float] = []
    reader = csv.DictReader(str(tsv or "").splitlines(), delimiter="\t")
    for row in reader:
        if row.get("level") != "5":
            continue
        raw_confidence = row.get("conf", "")
        try:
            confidence = float(raw_confidence)
        except (TypeError, ValueError):
            continue
        word = str(row.get("text") or "").strip()
        if not word or confidence < 0:
            continue
        key = tuple(str(row.get(name) or "") for name in (
            "page_num", "block_num", "par_num", "line_num"
        ))
        lines.setdefault(key, []).append(word)
        confidences.append(confidence)
    text_value = "\n".join(" ".join(words) for words in lines.values()).strip()
    return {
        "text": text_value,
        "meanConfidence": round(sum(confidences) / len(confidences), 2) if confidences else 0.0,
        "wordCount": len(confidences),
    }


def extract_aligned_text_tables(text_value: str) -> list[list[list[str]]]:
    """Rebuild only explicitly tokenized question/answer rows from OCR line order."""
    lines = [line.strip() for line in str(text_value or "").splitlines() if line.strip()]
    matrices: list[list[list[str]]] = []
    strip_chars = ".,;:_-–—()|[]{}"
    allowed_answers = {"A", "B", "C", "D", "E", "F", "X", "*"}
    for index, line in enumerate(lines):
        number_tokens = [token.strip(strip_chars) for token in line.replace("|", " ").split()]
        if len(number_tokens) >= 5 and all(
            token.isdigit() and 1 <= int(token) <= 300 for token in number_tokens
        ):
            if index + 1 < len(lines):
                answer_tokens = [
                    token.strip(strip_chars).upper()
                    for token in lines[index + 1].replace("|", " ").split()
                ]
                if len(answer_tokens) == len(number_tokens) and all(
                    token in allowed_answers for token in answer_tokens
                ):
                    matrices.append([number_tokens, answer_tokens])
                    continue

        tokens = [token.strip(strip_chars) for token in line.replace("|", " ").split()]
        if len(tokens) < 10 or len(tokens) % 2:
            continue
        pairs: list[list[str]] = []
        valid = True
        for offset in range(0, len(tokens), 2):
            number = tokens[offset]
            answer = tokens[offset + 1].upper()
            if not number.isdigit() or not (1 <= int(number) <= 300) or answer not in allowed_answers:
                valid = False
                break
            pairs.append([number, answer])
        if valid and len(pairs) >= 5:
            matrices.append(pairs)
    return matrices


def score_tesseract_candidate(
    text_value: str,
    psm: int,
    word_count: int,
    mean_confidence: float,
) -> dict[str, Any]:
    """Score OCR variants by complete number/answer pairs before confidence."""
    import sys
    sys.path.insert(0, str(Path(__file__).resolve().parent))
    from structured_answer_key_extractor import extract_table_mappings

    matrices = extract_aligned_text_tables(text_value)
    mappings = [
        mapping
        for matrix in matrices
        for mapping in extract_table_mappings(matrix)
    ]
    return {
        "text": text_value,
        "psm": psm,
        "wordCount": int(word_count),
        "meanConfidence": float(mean_confidence),
        "tables": matrices,
        "candidateMappingCount": len(mappings),
    }


def run_tesseract_baseline(
    pdf_path: Path,
    selected_pages: list[int],
    work_dir: Path,
) -> list[dict[str, Any]]:
    executable = shutil.which("tesseract")
    if not executable:
        raise RuntimeError("Tesseract OCR não está instalado.")
    images = render_selected_pages(
        pdf_path, selected_pages, work_dir / "tesseract-360-gray", dpi=360, grayscale=True
    )
    pages = _empty_pages(selected_pages)
    for page_number, image_path in images.items():
        candidates = []
        for psm in (3, 6, 11):
            result = subprocess.run(
                [executable, str(image_path), "stdout", "-l", "por+eng", "--psm", str(psm), "tsv"],
                check=True, capture_output=True, text=True, timeout=300,
            )
            parsed = parse_tesseract_tsv(result.stdout)
            candidates.append(score_tesseract_candidate(
                parsed["text"], psm, parsed["wordCount"], parsed["meanConfidence"]
            ))
        best = max(
            candidates,
            key=lambda item: (
                item["candidateMappingCount"],
                item["wordCount"],
                item["meanConfidence"],
            ),
        )
        pages[page_number]["ocrConfidence"] = best["meanConfidence"]
        pages[page_number]["ocrWordCount"] = best["wordCount"]
        pages[page_number]["ocrPsm"] = best["psm"]
        pages[page_number]["ocrCandidateMappingCount"] = best["candidateMappingCount"]
        pages[page_number]["ocrVariantDiagnostics"] = [
            {
                "psm": item["psm"],
                "wordCount": item["wordCount"],
                "meanConfidence": item["meanConfidence"],
                "candidateMappingCount": item["candidateMappingCount"],
            }
            for item in candidates
        ]
        aligned_matrices = best["tables"]
        pages[page_number]["tables"].extend(aligned_matrices)
        pages[page_number]["tableBboxes"].extend([None] * len(aligned_matrices))
        _add_block(
            pages, page_number, "Tesseract OCR 360 DPI grayscale",
            best["text"], {"dpi": 360, "psm": best["psm"]},
        )
    return [pages[number] for number in selected_pages]


def run_camelot(pdf_path: Path, selected_pages: list[int]) -> dict[str, Any]:
    import sys
    sys.path.insert(0, str(Path(__file__).resolve().parent))
    from structured_answer_key_extractor import extract_pdf

    result = extract_pdf(pdf_path)
    output_pages = _empty_pages(selected_pages)
    for page in result.get("pages", []):
        number = int(page.get("page") or page.get("pageNumber") or 0)
        if number in output_pages:
            _add_block(output_pages, number, "native-text", str(page.get("nativeText") or ""))
    for table in result.get("tables", []):
        number = int(table.get("page") or 0)
        if number in output_pages:
            mappings = table.get("mappings") or []
            matrix = [
                [str(item.get("questionNumber", "")), str(item.get("rawAnswerToken", ""))]
                for item in mappings
            ]
            if matrix:
                output_pages[number]["tables"].append(matrix)
                output_pages[number]["tableBboxes"].append(table.get("bboxPdfPoints"))
            output_pages[number]["blocks"].append({
                "label": "Camelot " + str(table.get("flavor") or ""),
                "bbox": table.get("bboxPdfPoints"),
                "content": json.dumps(mappings, ensure_ascii=False),
            })
    return {
        "pages": [output_pages[number] for number in selected_pages],
        "sections": result.get("sections", []),
        "diagnostics": result.get("diagnostics", {}),
        "source": result.get("source", {}),
    }


def run_docling(pdf_path: Path, selected_pages: list[int]) -> list[dict[str, Any]]:
    from docling.datamodel.base_models import InputFormat
    from docling.datamodel.pipeline_options import PdfPipelineOptions
    from docling.document_converter import DocumentConverter, PdfFormatOption

    options = PdfPipelineOptions()
    options.do_ocr = False
    converter = DocumentConverter(
        format_options={InputFormat.PDF: PdfFormatOption(pipeline_options=options)}
    )
    conversion = converter.convert(str(pdf_path))
    document = conversion.document
    pages = _empty_pages(selected_pages)
    for page_number in selected_pages:
        text = document.export_to_text(page_no=page_number, page_break_placeholder=None)
        _add_block(pages, page_number, "document-text", str(text or ""))
    for item, _level in document.iterate_items():
        label = str(getattr(item, "label", "") or "")
        provenance = getattr(item, "prov", []) or []
        if not provenance:
            continue
        page_number = int(getattr(provenance[0], "page_no", 0))
        if page_number not in pages or "table" not in label.casefold():
            continue
        matrix = []
        try:
            frame = item.export_to_dataframe(doc=document)
            matrix = [[str(value or "").strip() for value in row] for row in frame.fillna("").values.tolist()]
        except Exception:
            try:
                matrix = parse_html_tables(item.export_to_html(doc=document))[0]
            except Exception:
                matrix = []
        _add_block(pages, page_number, label or "Table", json.dumps(matrix, ensure_ascii=False),
                   getattr(provenance[0], "bbox", None), [matrix] if matrix else [])
    native_headings = extract_native_section_headings(pdf_path, selected_pages)
    # Heading helpers consume page records, not the integer-keyed page dictionary.
    page_records = [pages[number] for number in selected_pages]
    apply_native_section_headings(page_records, native_headings)
    return page_records


def extract_paddle_table_heading(matrix: list[list[Any]]) -> dict[str, str] | None:
    """Read a title cell emitted by PP-Structure; native text must corroborate it."""
    for row in (matrix or [])[:3]:
        populated = [str(value or "").strip() for value in row if str(value or "").strip()]
        if len(populated) != 1:
            continue
        parsed = parse_opendataloader_section_heading(populated[0])
        if parsed:
            parsed["source"] = "paddleocr-table-header-unverified"
            return parsed
    return None


def crosscheck_detected_section_headings(
    pages: list[dict[str, Any]],
    headings_by_page: dict[int, list[dict[str, str]]],
) -> list[dict[str, Any]]:
    """Keep OCR/table headings only when they exactly match the same PDF's native text."""
    for page in pages:
        page_number = int(page.get("page") or 0)
        native = {
            str(item.get("heading") or "")
            for item in (headings_by_page.get(page_number) or [])
        }
        headings = page.get("tableHeadings") or []
        checked = []
        for heading in headings:
            if heading and heading.get("heading") in native:
                value = dict(heading)
                value["source"] = "paddleocr+native-pdf-exact-match"
                checked.append(value)
            else:
                checked.append(None)
        page["tableHeadings"] = checked
    return pages


def apply_paddle_image_headings(
    pages: list[dict[str, Any]],
    headings_by_page: dict[int, list[dict[str, str]]],
) -> list[dict[str, Any]]:
    """Attach OCR table headings only on exact prefix matches to native PDF text."""
    for page in pages:
        page_number = int(page.get("page") or 0)
        tables = page.get("tables") or []
        headings = headings_by_page.get(page_number) or []
        image_blocks = [
            block for block in (page.get("blocks") or [])
            if str(block.get("label") or "").casefold() == "image"
        ]
        if not tables or len(tables) != len(headings) or len(image_blocks) != len(tables):
            continue

        matched: list[dict[str, str]] = []
        valid = True
        seen: set[str] = set()
        for block, heading in zip(image_blocks, headings):
            content = str(block.get("content") or "").strip()
            title = str(heading.get("heading") or "").strip()
            if not title or title in seen or not content.startswith(title):
                valid = False
                break
            seen.add(title)
            value = dict(heading)
            value["source"] = "paddleocr-image-prefix+native-pdf-exact-match"
            matched.append(value)

        if valid:
            page["tableHeadings"] = matched
    return pages


def run_paddleocr(pdf_path: Path, selected_pages: list[int], rendered: dict[int, Path]) -> list[dict[str, Any]]:
    from paddleocr import PPStructureV3

    pipeline = PPStructureV3(
        lang="pt",
        device="cpu",
        engine="paddle",
        cpu_threads=4,
        use_doc_orientation_classify=False,
        use_doc_unwarping=False,
        use_textline_orientation=False,
        use_formula_recognition=False,
        use_table_recognition=True,
    )
    pages = _empty_pages(selected_pages)
    for page_number in selected_pages:
        predictions = pipeline.predict(input=str(rendered[page_number]))
        for prediction in predictions:
            payload = getattr(prediction, "json", {})
            if callable(payload):
                payload = payload()
            if not isinstance(payload, dict):
                continue
            if isinstance(payload.get("res"), dict):
                payload = payload["res"]
            for block in payload.get("parsing_res_list", []) or []:
                if not isinstance(block, dict):
                    continue
                label = str(block.get("block_label") or "Text")
                content = str(block.get("block_content") or "")
                matrices = parse_html_tables(content) if "table" in label.casefold() or "<table" in content.casefold() else []
                bbox = block.get("block_bbox") or block.get("bbox") or block.get("coordinate")
                if hasattr(bbox, "tolist"):
                    bbox = bbox.tolist()
                if matrices:
                    for matrix in matrices:
                        heading = extract_paddle_table_heading(matrix)
                        _add_block(
                            pages,
                            page_number,
                            label,
                            content,
                            bbox,
                            [matrix],
                            table_heading=heading,
                        )
                else:
                    _add_block(pages, page_number, label, content, bbox)

    native_headings = extract_native_section_headings(pdf_path, selected_pages)
    # The heading validators consume page records, not dict keys (page numbers).
    page_records = [pages[number] for number in selected_pages]
    crosscheck_detected_section_headings(page_records, native_headings)
    apply_paddle_image_headings(page_records, native_headings)
    return page_records


def extract_native_section_headings(
    pdf_path: Path,
    selected_pages: list[int],
) -> dict[int, list[dict[str, str]]]:
    """Read only native PDF text headings; never OCR or infer labels."""
    executable = shutil.which("pdftotext")
    if not executable:
        return {}
    result: dict[int, list[dict[str, str]]] = {}
    for page_number in selected_pages:
        process = subprocess.run(
            [executable, "-f", str(page_number), "-l", str(page_number),
             "-layout", str(pdf_path), "-"],
            check=True,
            capture_output=True,
            text=True,
            timeout=45,
        )
        headings = []
        for line in process.stdout.splitlines():
            parsed = parse_opendataloader_section_heading(line)
            if parsed:
                headings.append(parsed)
        result[page_number] = headings
    return result


def apply_native_section_headings(
    pages: list[dict[str, Any]],
    headings_by_page: dict[int, list[dict[str, str]]],
) -> list[dict[str, Any]]:
    """Use native headings only when count/order matches every table on a page."""
    for page in pages:
        page_number = int(page.get("page") or 0)
        tables = page.get("tables") or []
        headings = headings_by_page.get(page_number) or []
        existing = page.get("tableHeadings") or []
        if not tables or len(headings) != len(tables):
            continue
        if len(existing) != len(tables):
            continue
        mismatch = any(
            current and current.get("heading") != candidate.get("heading")
            for current, candidate in zip(existing, headings)
        )
        if mismatch:
            continue
        resolved = []
        for current, candidate in zip(existing, headings):
            value = dict(candidate)
            value["source"] = (
                "opendataloader+native-pdf-text"
                if current else "native-pdf-text-order-validated"
            )
            resolved.append(value)
        page["tableHeadings"] = resolved
    return pages


def run_opendataloader(pdf_path: Path, selected_pages: list[int], output_dir: Path) -> tuple[list[dict[str, Any]], str]:
    import opendataloader_pdf

    output_dir.mkdir(parents=True, exist_ok=True)
    hybrid_url = os.environ.get("OPEN_DATA_LOADER_HYBRID_URL", "").strip()
    options: dict[str, Any] = {
        "input_path": str(pdf_path),
        "output_dir": str(output_dir),
        "format": "json",
        "pages": ",".join(str(page) for page in selected_pages),
        "keep_line_breaks": True,
        "table_method": "cluster",
        "reading_order": "xycut",
        "quiet": True,
    }
    if hybrid_url:
        options.update({"hybrid": "docling-fast", "hybrid_url": hybrid_url, "hybrid_mode": "auto"})
    opendataloader_pdf.convert(**options)
    candidates = sorted(output_dir.glob("*.json"))
    if not candidates:
        raise RuntimeError("OpenDataLoader não gerou arquivo JSON.")
    payload = json.loads(candidates[0].read_text(encoding="utf-8"))
    pages = normalize_opendataloader(payload, selected_pages)
    native_headings = extract_native_section_headings(pdf_path, selected_pages)
    apply_native_section_headings(pages, native_headings)
    return pages, ("hybrid:" + hybrid_url if hybrid_url else "java-local+native-heading-fallback")


def run_surya(pdf_path: Path, selected_pages: list[int], output_dir: Path) -> list[dict[str, Any]]:
    executable = shutil.which("surya_ocr")
    if not executable:
        raise RuntimeError("CLI surya_ocr não instalado.")
    output = subprocess.run(
        [executable, str(pdf_path), "--stdout", "--page_range", page_range_for_surya(selected_pages)],
        check=True, capture_output=True, text=True, timeout=7200,
        env={**os.environ, "PYTHONDONTWRITEBYTECODE": "1"},
    )
    try:
        payload = json.loads(output.stdout)
    except json.JSONDecodeError as error:
        raise RuntimeError("O Surya não retornou JSON válido em --stdout: " + str(error)) from error
    return normalize_surya(payload, pdf_path.stem, selected_pages)


def _lighton_request(image_path: Path, base_url: str, model: str, api_key: str) -> str:
    image = base64.b64encode(image_path.read_bytes()).decode("ascii")
    payload = {
        "model": model,
        "messages": [{"role": "user", "content": [
            {"type": "image_url", "image_url": {"url": "data:image/png;base64," + image}},
            {"type": "text", "text": "grounding"},
        ]}],
        "temperature": 0.1,
        "max_tokens": 8192,
        "chat_template_kwargs": {"enable_thinking": False},
    }
    endpoint = base_url.rstrip("/") + "/chat/completions"
    headers = {"Content-Type": "application/json"}
    if api_key:
        headers["Authorization"] = "Bearer " + api_key
    request = urllib.request.Request(
        endpoint,
        data=json.dumps(payload).encode("utf-8"),
        headers=headers,
        method="POST",
    )
    with urllib.request.urlopen(request, timeout=240) as response:
        result = json.loads(response.read().decode("utf-8"))
    return str(result["choices"][0]["message"]["content"])


def run_lightonocr(rendered: dict[int, Path]) -> list[dict[str, Any]]:
    base_url = os.environ.get("LIGHTONOCR_BASE_URL", "").strip()
    if not base_url:
        raise RuntimeError("LIGHTONOCR_BASE_URL não configurada; requer servidor vLLM LightOnOCR-3 acessível.")
    model = os.environ.get("LIGHTONOCR_MODEL", "lightonai/LightOnOCR-3-1B").strip()
    api_key = os.environ.get("LIGHTONOCR_API_KEY", "").strip()
    pages = _empty_pages(list(rendered))
    for page_number, image_path in rendered.items():
        content = _lighton_request(image_path, base_url, model, api_key)
        blocks = parse_lighton_grounding(content)
        for block in blocks:
            _add_block(pages, page_number, block["label"], block["content"],
                       block["bboxNormalized1000"], block.get("tables"))
        if not blocks:
            _add_block(pages, page_number, "plain-output", content)
    return [pages[number] for number in rendered]


def collect_candidate_mappings(pages: list[dict[str, Any]]) -> dict[str, Any]:
    """Extract only structurally unambiguous number/answer pairs from engine tables."""
    import sys
    sys.path.insert(0, str(Path(__file__).resolve().parent))
    from structured_answer_key_extractor import extract_table_mappings

    candidates: list[dict[str, Any]] = []
    rejected_tables = 0
    duplicate_numbers: set[int] = set()
    for page in pages:
        page_number = int(page.get("page") or 0)
        tables = page.get("tables") or []
        boxes = page.get("tableBboxes") or []
        cell_boxes = page.get("tableCellBboxes") or []
        headings = page.get("tableHeadings") or []
        for table_index, matrix in enumerate(tables):
            duplicates: list[int] = []
            mappings = extract_table_mappings(matrix, duplicate_numbers=duplicates)
            duplicate_numbers.update(duplicates)
            if not mappings:
                rejected_tables += 1
                continue
            bbox = boxes[table_index] if table_index < len(boxes) else None
            table_cells = cell_boxes[table_index] if table_index < len(cell_boxes) else []
            heading = headings[table_index] if table_index < len(headings) else None
            table_duplicates = sorted(set(duplicates))
            for mapping in mappings:
                row_index = int(mapping.get("numberRowIndex", -1))
                source_column = int(mapping.get("columnIndex", -1))
                source_cell_index = source_column // 2
                source_cell_bbox = None
                if (
                    0 <= row_index < len(table_cells)
                    and 0 <= source_cell_index < len(table_cells[row_index])
                ):
                    source_cell_bbox = table_cells[row_index][source_cell_index]
                candidates.append({
                    **mapping,
                    "page": page_number,
                    "tableIndex": table_index,
                    "tableBBox": bbox,
                    "sourceCellBBox": source_cell_bbox,
                    "sectionHeading": heading.get("heading") if isinstance(heading, dict) else None,
                    "role": heading.get("role") if isinstance(heading, dict) else None,
                    "bookletNumber": heading.get("bookletNumber") if isinstance(heading, dict) else None,
                    "headingSource": heading.get("source") if isinstance(heading, dict) else None,
                    "tableDuplicateNumbers": table_duplicates,
                    "requiresHumanReview": True,
                })

    return {
        "candidateMappings": candidates,
        "candidateMappingCount": len(candidates),
        "tablesWithCandidateMappings": len({(item["page"], item["tableIndex"]) for item in candidates}),
        "tablesWithoutCandidateMappings": rejected_tables,
        "duplicateQuestionNumbersInsideTables": sorted(duplicate_numbers),
        "requiresHumanReview": True,
    }


def anchor_engine_table_mappings(
    mappings: list[dict[str, Any]],
    expected_questions_per_section: int = 70,
) -> dict[str, Any]:
    """Anchor non-Camelot table output to a heading and a complete 1..N sequence."""
    grouped: dict[tuple[int, int, str], list[dict[str, Any]]] = {}
    for mapping in mappings or []:
        heading = str(mapping.get("sectionHeading") or "").strip()
        if not heading:
            continue
        key = (
            int(mapping.get("page") or 0),
            int(mapping.get("tableIndex") or 0),
            heading,
        )
        grouped.setdefault(key, []).append(mapping)

    anchored: list[dict[str, Any]] = []
    rejected_incomplete = 0
    rejected_duplicates = 0
    rejected_conflicts = 0
    section_records = []
    expected = list(range(1, expected_questions_per_section + 1))
    for (page_number, table_index, heading), rows in grouped.items():
        table_duplicates = sorted({
            int(number)
            for item in rows
            for number in (item.get("tableDuplicateNumbers") or [])
        })
        if table_duplicates:
            rejected_duplicates += 1
            continue
        numbers = [
            int(item["questionNumber"])
            for item in rows
            if str(item.get("questionNumber", "")).isdigit()
        ]
        duplicates = sorted(
            number for number in set(numbers) if numbers.count(number) > 1
        )
        answers_by_number: dict[int, set[str]] = {}
        for item in rows:
            number = int(item["questionNumber"])
            answers_by_number.setdefault(number, set()).add(str(item.get("rawAnswerToken") or ""))
        conflicts = sorted(number for number, answers in answers_by_number.items() if len(answers) > 1)
        if duplicates:
            rejected_duplicates += 1
            continue
        if conflicts:
            rejected_conflicts += 1
            continue
        if sorted(numbers) != expected:
            rejected_incomplete += 1
            continue
        section_records.append({
            "page": page_number,
            "tableIndex": table_index,
            "heading": heading,
            "headingSource": rows[0].get("headingSource"),
            "mappingCount": len(rows),
        })
        anchored.extend({**item, "sectionAnchored": True} for item in rows)

    return {
        "sectionCount": len(section_records),
        "sectionAnchoredMappingCount": len(anchored),
        "anchoredCandidateMappings": anchored,
        "anchoredSections": section_records,
        "sectionsWithWrongQuestionCoverage": rejected_incomplete,
        "sectionsWithDuplicates": rejected_duplicates,
        "sectionsWithConflicts": rejected_conflicts,
        "expectedQuestionsPerSection": expected_questions_per_section,
    }


def apply_engine_section_anchors(result: dict[str, Any]) -> dict[str, Any]:
    """Add comparable heading+complete-sequence metrics without replacing raw candidates."""
    metrics = anchor_engine_table_mappings(result.get("candidateMappings") or [])
    result.update(metrics)
    return result


def summarize_engine(name: str, pages: list[dict[str, Any]], elapsed: float, **extra: Any) -> dict[str, Any]:
    candidates = collect_candidate_mappings(pages)
    return {
        "engine": name,
        "status": "success",
        "elapsedSeconds": round(elapsed, 3),
        "pageCount": len(pages),
        "textCharacters": sum(len(page.get("text") or "") for page in pages),
        "blockCount": sum(len(page.get("blocks") or []) for page in pages),
        "tableCount": sum(len(page.get("tables") or []) for page in pages),
        "recognizedWordCount": sum(int(page.get("ocrWordCount") or 0) for page in pages),
        "meanOcrConfidence": (
            round(
                sum(
                    float(page.get("ocrConfidence") or 0) * int(page.get("ocrWordCount") or 0)
                    for page in pages
                ) / sum(int(page.get("ocrWordCount") or 0) for page in pages),
                2,
            )
            if sum(int(page.get("ocrWordCount") or 0) for page in pages) else None
        ),
        "pagesBelow92Percent": (
            sum(1 for page in pages if float(page.get("ocrConfidence") or 0) < 92)
            if any("ocrConfidence" in page for page in pages) else None
        ),
        "ocrCandidateMappingCount": sum(
            int(page.get("ocrCandidateMappingCount") or 0) for page in pages
        ),
        **candidates,
        "rawCandidateMappings": candidates["candidateMappings"],
        "rawCandidateMappingCount": candidates["candidateMappingCount"],
        "sectionCount": None,
        "sectionAnchoredMappingCount": None,
        "pages": pages,
        "requiresHumanReview": True,
        **extra,
    }


def anchor_camelot_section_mappings(
    sections: list[dict[str, Any]],
    selected_pages: list[int],
    expected_questions_per_section: int = 70,
) -> dict[str, Any]:
    """Keep only mappings attached to an explicit official cargo/booklet heading."""
    selected = {int(number) for number in selected_pages}
    anchored: list[dict[str, Any]] = []
    accepted_sections: list[dict[str, Any]] = []
    partial_sections: list[dict[str, Any]] = []
    ineligible_sections: list[dict[str, Any]] = []
    incomplete_sections: list[dict[str, Any]] = []
    duplicate_sections = 0
    conflicting_sections = 0
    for section in sections or []:
        section_pages = sorted({int(number) for number in section.get("pageNumbers", [])})
        if not section_pages or not set(section_pages).issubset(selected):
            if set(section_pages) & selected:
                partial_sections.append(section)
            continue

        if section.get("duplicateNumbers"):
            duplicate_sections += 1
        if section.get("conflictingNumbers"):
            conflicting_sections += 1
        if (
            section.get("eligibleForParsing") is False
            or section.get("duplicateNumbers")
            or section.get("conflictingNumbers")
        ):
            ineligible_sections.append(section)
            continue

        mappings = section.get("mappings", []) or []
        question_numbers = sorted(
            int(mapping.get("questionNumber", -1))
            for mapping in mappings
            if str(mapping.get("questionNumber", "")).isdigit()
        )
        expected_numbers = list(range(1, expected_questions_per_section + 1))
        if question_numbers != expected_numbers:
            incomplete_sections.append(section)
            continue

        accepted_sections.append(section)
        for mapping in mappings:
            anchored.append({
                **mapping,
                "sectionHeading": section.get("heading"),
                "role": section.get("role"),
                "bookletNumber": section.get("bookletNumber"),
                "shift": section.get("shift"),
                "sectionPages": section_pages,
                "requiresHumanReview": True,
            })

    return {
        "candidateMappings": anchored,
        "candidateMappingCount": len(anchored),
        "sectionCount": len(accepted_sections),
        "sectionAnchoredMappingCount": len(anchored),
        "sectionsWithDuplicates": duplicate_sections,
        "sectionsWithConflicts": conflicting_sections,
        "ineligibleSectionsExcluded": len(ineligible_sections),
        "sectionsWithWrongQuestionCoverage": len(incomplete_sections),
        "partialSectionsExcluded": len(partial_sections),
        "expectedQuestionsPerSection": expected_questions_per_section,
        "sectionMappings": accepted_sections,
        "anchorSource": "official-cargo-booklet-heading-and-native-cell-geometry",
    }


def failed_engine_names(report: dict[str, Any]) -> list[str]:
    """Return engines without a successful result so CI cannot hide adapter failures."""
    engines = report.get("engines")
    if not isinstance(engines, dict):
        return ["<invalid-report>"]
    return sorted(
        name for name, result in engines.items()
        if not isinstance(result, dict) or result.get("status") != "success"
    )


def render_markdown(report: dict[str, Any]) -> str:
    lines = [
        "# Benchmark de extratores de gabarito — EditalRadar",
        "",
        f"PDF oficial: {report['source']['url']}",
        f"SHA-256: `{report['source']['sha256']}`",
        f"Páginas selecionadas: {', '.join(str(page) for page in report['selectedPages'])}",
        "",
        "| Motor | Estado | Páginas | Tabelas | Seções cargo/caderno | Pares ancorados | Pares brutos | Pares OCR | Palavras OCR | Confiança média¹ | Páginas OCR<92%² | Tempo (s) |",
        "|---|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|",
    ]
    for name, result in report["engines"].items():
        lines.append(
            f"| {name} | {result.get('status')} | {result.get('pageCount', 0)} | "
            f"{result.get('tableCount', 0)} | "
            f"{result.get('sectionCount') if result.get('sectionCount') is not None else '—'} | "
            f"{result.get('sectionAnchoredMappingCount') if result.get('sectionAnchoredMappingCount') is not None else '—'} | "
            f"{result.get('rawCandidateMappingCount', result.get('candidateMappingCount', 0))} | "
            f"{result.get('ocrCandidateMappingCount', 0)} | "
            f"{result.get('recognizedWordCount', 0)} | "
            f"{result.get('meanOcrConfidence') if result.get('meanOcrConfidence') is not None else '—'} | "
            f"{result.get('pagesBelow92Percent') if result.get('pagesBelow92Percent') is not None else '—'} | "
            f"{result.get('elapsedSeconds', '—')} |"
        )
        if result.get("error"):
            lines.append(f"\n**{name}:** {result['error']}\n")
    lines.extend([
        "",
        "## Regra de interpretação",
        "",
        "Este relatório mede extração e estrutura, não acerto de gabarito. Nenhuma resposta é publicada, inferida ou promovida automaticamente. Cada célula deve ser comparada visualmente com o PDF oficial; divergências permanecem bloqueadas para revisão humana.",
        "",
        "¹ Média da confiança apenas entre palavras reconhecidas; não penaliza texto/células ausentes e não representa cobertura nem acurácia. ² Média por página apenas entre palavras reconhecidas; não equivale ao gate de OCR de produção. Pares OCR completos são a métrica estrutural relevante.",
        "",
    ])
    return "\n".join(lines)


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--engine", choices=("all",) + ENGINES, default="all")
    parser.add_argument("--url", default=DEFAULT_URL)
    parser.add_argument("--pdf", type=Path)
    parser.add_argument("--pages", default=DEFAULT_PAGES)
    parser.add_argument("--expected-questions-per-section", type=int, default=70)
    parser.add_argument("--output", type=Path, default=Path(".cache/answer-key-benchmark/report.json"))
    parser.add_argument("--work-dir", type=Path, default=Path(".cache/answer-key-benchmark/work"))
    args = parser.parse_args()

    args.work_dir.mkdir(parents=True, exist_ok=True)
    pdf_path = args.pdf or (args.work_dir / "official-answer-key.pdf")
    if args.pdf:
        if not pdf_path.is_file() or not pdf_path.read_bytes()[:8].startswith(b"%PDF-"):
            raise ValueError("Arquivo local não é um PDF válido.")
        source = {"url": "local:" + pdf_path.name, "bytes": pdf_path.stat().st_size, "sha256": sha256_file(pdf_path)}
    else:
        source = download_official_pdf(args.url, pdf_path)
    total_pages = pdf_page_count(pdf_path)
    selected_pages = parse_page_selection(args.pages, total_pages)
    rendered = render_selected_pages(pdf_path, selected_pages, args.work_dir / "rendered")
    engines = ENGINES if args.engine == "all" else (args.engine,)
    report: dict[str, Any] = {
        "schemaVersion": 1,
        "startedAt": datetime.now(timezone.utc).isoformat(),
        "source": {**source, "pageCount": total_pages},
        "selectedPages": selected_pages,
        "engines": {},
        "publication": {"allowed": False, "reason": "benchmark_only_requires_visual_human_review"},
    }

    for engine in engines:
        started = time.perf_counter()
        try:
            if engine == "tesseract":
                pages = run_tesseract_baseline(pdf_path, selected_pages, args.work_dir)
                result = summarize_engine(engine, pages, time.perf_counter() - started,
                                          dpi=360, language="por+eng", psmCandidates=[3, 6, 11])
            elif engine == "camelot":
                raw = run_camelot(pdf_path, selected_pages)
                pages = raw["pages"]
                result = summarize_engine(engine, pages, time.perf_counter() - started,
                                          sections=raw["sections"], diagnostics=raw["diagnostics"],
                                          source=raw["source"])
                section_metrics = anchor_camelot_section_mappings(
                    raw["sections"], selected_pages, args.expected_questions_per_section
                )
                raw_candidate_count = result["rawCandidateMappingCount"]
                result.update(section_metrics)
                result["rawCandidateMappingCount"] = raw_candidate_count
                result["rawTableMappingCount"] = raw_candidate_count
                result["unanchoredRawTableMappingCount"] = max(0, raw_candidate_count - section_metrics["sectionAnchoredMappingCount"])
                result["rawCandidateMappings"] = result["rawCandidateMappings"][:1000]
            elif engine == "docling":
                pages = run_docling(pdf_path, selected_pages)
                result = summarize_engine(engine, pages, time.perf_counter() - started)
                apply_engine_section_anchors(result)
            elif engine == "paddleocr":
                pages = run_paddleocr(pdf_path, selected_pages, rendered)
                result = summarize_engine(engine, pages, time.perf_counter() - started,
                                          modelFamily="PP-StructureV3 / PP-OCR")
                apply_engine_section_anchors(result)
            elif engine == "opendataloader":
                pages, mode = run_opendataloader(pdf_path, selected_pages, args.work_dir / "opendataloader")
                result = summarize_engine(engine, pages, time.perf_counter() - started, mode=mode)
                apply_engine_section_anchors(result)
            elif engine == "surya":
                pages = run_surya(pdf_path, selected_pages, args.work_dir / "surya")
                result = summarize_engine(engine, pages, time.perf_counter() - started, modelFamily="Surya 2.5")
            elif engine == "lightonocr":
                pages = run_lightonocr(rendered)
                result = summarize_engine(engine, pages, time.perf_counter() - started,
                                          model=os.environ.get("LIGHTONOCR_MODEL", "lightonai/LightOnOCR-3-1B"))
            else:
                raise ValueError("Motor não suportado.")
        except Exception as error:
            error_traceback = traceback.format_exc(limit=30)
            result = {
                "engine": engine,
                "status": "error",
                "error": f"{type(error).__name__}: {error}",
                "errorTraceback": error_traceback[-16000:],
                "elapsedSeconds": round(time.perf_counter() - started, 3),
                "pageCount": 0,
                "blockCount": 0,
                "tableCount": 0,
                "requiresHumanReview": True,
            }
            print(f"\\nFalha no motor {engine}:\\n{error_traceback}", file=sys.stderr)
        report["engines"][engine] = result

    report["finishedAt"] = datetime.now(timezone.utc).isoformat()
    args.output.parent.mkdir(parents=True, exist_ok=True)
    args.output.write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding="utf-8")
    markdown_path = args.output.with_suffix(".md")
    markdown_path.write_text(render_markdown(report), encoding="utf-8")
    print(render_markdown(report))
    # O artefato é preservado, mas CI falha quando qualquer adaptador falha.
    failed = failed_engine_names(report)
    if failed:
        print("Motores sem execução válida: " + ", ".join(failed), file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
