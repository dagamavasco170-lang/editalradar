#!/usr/bin/env python3
"""Benchmark offline de Docling e PaddleOCR PP-StructureV3 em provas oficiais.

Os PDFs são baixados somente de HTTPS *.fgv.br, validados por assinatura/tamanho
e processados localmente. Nenhum conteúdo é enviado a APIs externas.
"""
from __future__ import annotations

import argparse
import hashlib
import importlib.metadata
import json
import platform
import re
import ssl
import sys
import time
import urllib.parse
import urllib.request
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

MAX_PDF_BYTES = 80 * 1024 * 1024
DOWNLOAD_TIMEOUT_SECONDS = 120
USER_AGENT = "EditalRadar-OpenSource-PDF-Benchmark/1.0"


def package_version(name: str) -> str | None:
    try:
        return importlib.metadata.version(name)
    except importlib.metadata.PackageNotFoundError:
        return None


def is_allowed_fgv_url(url: str) -> bool:
    parsed = urllib.parse.urlparse(url)
    host = (parsed.hostname or "").lower()
    return parsed.scheme == "https" and (host == "fgv.br" or host.endswith(".fgv.br"))


def download_pdf(url: str, destination: Path) -> dict[str, Any]:
    if not is_allowed_fgv_url(url):
        raise ValueError(f"URL fora da allowlist oficial FGV: {url}")

    request = urllib.request.Request(
        url,
        headers={"User-Agent": USER_AGENT, "Accept": "application/pdf,*/*;q=0.8"},
    )
    context = ssl.create_default_context()
    digest = hashlib.sha256()
    chunks: list[bytes] = []
    total = 0

    with urllib.request.urlopen(request, timeout=DOWNLOAD_TIMEOUT_SECONDS, context=context) as response:
        final_url = response.geturl()
        if not is_allowed_fgv_url(final_url):
            raise ValueError(f"Redirecionamento para host não autorizado: {final_url}")
        while True:
            chunk = response.read(1024 * 1024)
            if not chunk:
                break
            total += len(chunk)
            if total > MAX_PDF_BYTES:
                raise ValueError(f"PDF excede o limite de {MAX_PDF_BYTES} bytes")
            chunks.append(chunk)
            digest.update(chunk)

    body = b"".join(chunks)
    if len(body) < 8 or not body.startswith(b"%PDF-"):
        raise ValueError("A origem oficial não retornou um PDF válido")

    destination.parent.mkdir(parents=True, exist_ok=True)
    temporary = destination.with_suffix(destination.suffix + ".tmp")
    temporary.write_bytes(body)
    temporary.replace(destination)
    return {"finalUrl": final_url, "bytes": len(body), "sha256": digest.hexdigest()}


def create_docling_converter():
    from docling.datamodel.base_models import InputFormat
    from docling.datamodel.pipeline_options import PdfPipelineOptions
    from docling.document_converter import DocumentConverter, PdfFormatOption

    options = PdfPipelineOptions()
    # Estes PDFs são nativos/textuais. Mantemos layout e leitura estruturada,
    # mas desativamos OCR para comparar apenas a reconstrução do documento.
    options.do_ocr = False
    return DocumentConverter(
        format_options={InputFormat.PDF: PdfFormatOption(pipeline_options=options)}
    )


def extract_docling(pdf_path: Path, converter: Any) -> tuple[list[dict[str, Any]], dict[str, Any]]:
    started = time.perf_counter()
    conversion = converter.convert(str(pdf_path))
    document = conversion.document
    page_numbers = sorted(int(page_no) for page_no in document.pages.keys())
    pages = []
    for page_no in page_numbers:
        # export_to_markdown() não aceita page_no. A API de texto simples
        # aceita o filtro e preserva a ordem de leitura página a página.
        text = document.export_to_text(page_no=page_no, page_break_placeholder=None)
        pages.append({"page": page_no, "text": str(text or "").strip()})

    return pages, {
        "elapsedSeconds": round(time.perf_counter() - started, 3),
        "pageCount": len(pages),
        "conversionStatus": str(getattr(conversion, "status", "unknown")),
    }


def markdown_text(value: Any) -> str:
    if isinstance(value, str):
        return value
    if isinstance(value, list):
        return "\n".join(part for part in (markdown_text(item) for item in value) if part)
    if isinstance(value, dict):
        for key in ("text", "markdown_text", "markdown_texts"):
            if key in value:
                result = markdown_text(value[key])
                if result:
                    return result
    return ""


def extract_paddleocr(pdf_paths: list[Path]) -> dict[str, tuple[list[dict[str, Any]], dict[str, Any]]]:
    from paddleocr import PPStructureV3

    # PP-OCRv5 oferece português; PP-StructureV3 reconstrói explicitamente
    # a ordem de leitura. O modo CPU mantém o benchmark reproduzível.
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

    results = {}
    for pdf_path in pdf_paths:
        started = time.perf_counter()
        output = pipeline.predict(input=str(pdf_path))
        pages = []
        for index, result in enumerate(output):
            payload = getattr(result, "json", {})
            if callable(payload):
                payload = payload()
            if not isinstance(payload, dict):
                payload = {}
            if isinstance(payload.get("res"), dict):
                payload = payload["res"]

            blocks = payload.get("parsing_res_list") or []
            block_texts = []
            normalized_blocks = []
            for block in blocks:
                if not isinstance(block, dict):
                    continue
                content = str(block.get("block_content") or "").strip()
                if content:
                    block_texts.append(content)
                raw_bbox = block.get("block_bbox") or block.get("bbox") or block.get("coordinate")
                if hasattr(raw_bbox, "tolist"):
                    raw_bbox = raw_bbox.tolist()
                try:
                    bbox = [round(float(value), 3) for value in raw_bbox] if isinstance(raw_bbox, (list, tuple)) else None
                    if not bbox or len(bbox) not in (4, 8):
                        bbox = None
                except (TypeError, ValueError):
                    bbox = None
                label = str(block.get("block_label") or "")
                normalized_blocks.append({
                    "label": label,
                    "order": block.get("block_order"),
                    "content": content,
                    "bbox": bbox,
                    "tableHtml": content if "table" in label.casefold() and "<table" in content.casefold() else None,
                })

            markdown = getattr(result, "markdown", {})
            if callable(markdown):
                markdown = markdown()
            page_text = "\n".join(block_texts).strip() or markdown_text(markdown).strip()
            page_index = payload.get("page_index")
            page_number = int(page_index) + 1 if isinstance(page_index, int) else index + 1
            pages.append({
                "page": page_number,
                "text": page_text,
                "blocks": normalized_blocks,
                "tableBlockCount": sum(1 for block in normalized_blocks if "table" in str(block.get("label") or "").casefold()),
            })

        pages.sort(key=lambda item: item["page"])
        results[pdf_path.stem] = (
            pages,
            {
                "elapsedSeconds": round(time.perf_counter() - started, 3),
                "pageCount": len(pages),
                "readingOrderSource": "parsing_res_list; markdown fallback",
            },
        )
    return results


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--engine", choices=("docling", "paddleocr"), required=True)
    parser.add_argument("--manifest", type=Path, default=Path("scripts/pdf-extractor-benchmark-sources.json"))
    parser.add_argument("--pdf-dir", type=Path, default=Path(".cache/pdf-extractor-benchmark/pdfs"))
    parser.add_argument("--output", type=Path, default=Path(".cache/pdf-extractor-benchmark/engine-output.json"))
    args = parser.parse_args()

    manifest = json.loads(args.manifest.read_text(encoding="utf-8"))
    documents = manifest.get("documents")
    if not isinstance(documents, list) or not documents:
        raise ValueError("Manifesto sem documentos de benchmark")

    args.pdf_dir.mkdir(parents=True, exist_ok=True)
    output: dict[str, Any] = {
        "schemaVersion": 1,
        "engine": args.engine,
        "startedAt": datetime.now(timezone.utc).isoformat(),
        "environment": {
            "python": platform.python_version(),
            "platform": platform.platform(),
            "packages": {
                "docling": package_version("docling"),
                "paddleocr": package_version("paddleocr"),
                "paddlepaddle": package_version("paddlepaddle"),
            },
        },
        "documents": [],
    }

    pdfs = []
    for document in documents:
        identifier = str(document.get("id") or "")
        if not re.fullmatch(r"[a-z0-9][a-z0-9-]{1,80}", identifier):
            raise ValueError(f"Identificador de documento inválido: {identifier!r}")
        pdf_path = args.pdf_dir / f"{identifier}.pdf"
        download = download_pdf(str(document["url"]), pdf_path)
        pdfs.append((document, pdf_path, download))

    paddle_results = extract_paddleocr([pdf_path for _, pdf_path, _ in pdfs]) if args.engine == "paddleocr" else None
    docling_converter = create_docling_converter() if args.engine == "docling" else None
    failures = 0
    for document, pdf_path, download in pdfs:
        try:
            if paddle_results is not None:
                pages, details = paddle_results[pdf_path.stem]
            else:
                pages, details = extract_docling(pdf_path, docling_converter)
            record = {
                "id": document["id"],
                "name": document["name"],
                "expectedQuestions": document["expectedQuestions"],
                "sourceUrl": document["url"],
                "pdf": download,
                "status": "success",
                "pages": pages,
                **details,
            }
        except Exception as exc:
            failures += 1
            record = {
                "id": document["id"],
                "name": document["name"],
                "expectedQuestions": document["expectedQuestions"],
                "sourceUrl": document["url"],
                "pdf": download,
                "status": "error",
                "error": f"{type(exc).__name__}: {exc}",
            }
        output["documents"].append(record)

    output["finishedAt"] = datetime.now(timezone.utc).isoformat()
    output["failureCount"] = failures
    args.output.parent.mkdir(parents=True, exist_ok=True)
    args.output.write_text(json.dumps(output, ensure_ascii=False, indent=2), encoding="utf-8")
    print(json.dumps({
        "engine": args.engine,
        "documents": len(output["documents"]),
        "failures": failures,
        "output": str(args.output),
    }, ensure_ascii=False))
    return 1 if failures else 0


if __name__ == "__main__":
    raise SystemExit(main())
